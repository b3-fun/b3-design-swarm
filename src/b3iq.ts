import { categories } from "./editorial.ts";
import { capturePictures, readPictures, type Capture } from "./sitePhotos.ts";
import type { AppConfig } from "./config.ts";
import type { ScrapeSummary, ServerTimingPhase } from "./types.ts";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class B3IQError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;

  constructor(status: number, code: string, detail: string) {
    super(`${code} (HTTP ${status}): ${detail}`);
    this.name = "B3IQError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export interface SandboxInfo {
  id: string;
  status: string;
  forkable?: boolean;
  metadata?: Record<string, string> | null;
  timing?: Record<string, number>;
}

export interface CreateSandboxParams {
  template: string;
  vcpu: number;
  memory_mib: number;
  timeout_s: number;
  forkable?: boolean;
  egress: { mode: "deny" | "public" | "allowlist"; allow?: string[] };
  metadata?: Record<string, string>;
}

export interface ForkSandboxResult {
  sandboxes: SandboxInfo[];
  server_timing: ServerTimingPhase[];
  duration_ms: number;
}

export interface ExecCommandOptions {
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ExecCommandResult {
  exit_code: number | null;
  signal: string | null;
  timed_out: boolean;
  stdout: string;
  stderr: string;
  duration_ms: number;
}

export interface ChatCompletionParams {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  max_tokens?: number;
  signal?: AbortSignal;
}

// Save only public model identifiers, never a raw response or gateway metadata.
function modelId(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._/:+-]{0,127}$/.test(value)
    && !/^(?:b3os|b3iq)\/default$/.test(value) ? value : undefined;
}

export interface ChatCompletionResult {
  served_model?: string;
  content: string;
  finish_reason?: string;
  duration_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  model: string;
}

export interface B3IQClient {
  visionScrape(url: string, signal?: AbortSignal): Promise<ScrapeSummary & { captures?: Capture[] }>;
  createSandbox(
    params: CreateSandboxParams,
    signal?: AbortSignal,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }>;
  writeFile(sandboxId: string, filePath: string, content: string, signal?: AbortSignal): Promise<void>;
  forkSandbox(
    sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ForkSandboxResult>;
  execCommand(sandboxId: string, cmd: string[], options: ExecCommandOptions): Promise<ExecCommandResult>;
  deleteSandbox(sandboxId: string): Promise<void>;
  chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult>;
}

export function parseServerTiming(header: string | null): ServerTimingPhase[] {
  if (!header) return [];
  const phases: ServerTimingPhase[] = [];
  for (const rawPart of header.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const segments = part.split(";").map((s) => s.trim());
    const name = segments[0];
    if (!name) continue;
    let dur: number | null = null;
    for (const seg of segments.slice(1)) {
      const match = /^dur\s*=\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(seg);
      if (match) {
        dur = Number.parseFloat(match[1]);
        break;
      }
    }
    if (dur !== null && Number.isFinite(dur)) {
      phases.push({ name, dur_ms: roundMs(dur) });
    }
  }
  return phases;
}

/**
 * Estimates real metered USD cost on B3IQ:
 * - Co-located inference (`b3os/default`, Qwen 3.5 9B FP8): $0.10 / 1M input, $0.30 / 1M output
 * - Firecracker microVM compute (1 vCPU / 512 MiB): ~$0.000015 / active VM-second
 * - Vision scrape (optional): ~$0.0005 per page
 */
export function estimateRunCostUsd(params: {
  promptTokens: number;
  completionTokens: number;
  vmSeconds: number;
  usedVisionScrape?: boolean;
}): number {
  const inputCost = (Math.max(0, params.promptTokens) / 1_000_000) * 0.1;
  const outputCost = (Math.max(0, params.completionTokens) / 1_000_000) * 0.3;
  const computeCost = Math.max(0, params.vmSeconds) * 0.000015;
  const scrapeCost = params.usedVisionScrape ? 0.0005 : 0;
  return Math.round((inputCost + outputCost + computeCost + scrapeCost) * 1_000_000) / 1_000_000;
}

export function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function extractKeyPoints(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#>*\-\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 18 && line.length <= 160 && !line.startsWith("http"));
  const unique: string[] = [];
  for (const line of lines) {
    if (!unique.includes(line)) unique.push(line);
    if (unique.length >= 5) break;
  }
  return unique;
}

// Enforce the response budget while reading, including compressed replies.
// Never buffer an unbounded value from a third-party page.
async function readScrapeResponse(response: Response): Promise<unknown> {
  if (!response.body) throw Error("Missing page");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 2 * 1024 * 1024) throw Error("Page exceeded the 2 MiB limit");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export class HttpB3IQClient implements B3IQClient {
  readonly baseUrl: string;
  readonly apiKey: string | null;
  readonly inferTimeoutMs: number;
  readonly scrapeTimeoutMs: number;

  constructor(
    config: Pick<AppConfig, "b3iqApiUrl" | "b3iqApiKey" | "inferTimeoutMs" | "scrapeTimeoutMs">,
  ) {
    this.baseUrl = config.b3iqApiUrl.replace(/\/+$/, "");
    this.apiKey = config.b3iqApiKey;
    this.inferTimeoutMs = config.inferTimeoutMs;
    this.scrapeTimeoutMs = config.scrapeTimeoutMs;
  }

  #headers(extra: Record<string, string> = {}, includeInSandboxBearer = false): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    } else if (includeInSandboxBearer) {
      headers.authorization = "Bearer in-sandbox";
    }
    return headers;
  }

  #combineSignals(timeoutMs: number, signal?: AbortSignal): AbortSignal {
    const timeout = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  }

  async #parseError(res: Response): Promise<B3IQError> {
    const text = await res.text().catch(() => "");
    let code = `http_${res.status}`;
    let detail = res.statusText || "request failed";
    try {
      const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      const errObj =
        parsed.error && typeof parsed.error === "object"
          ? (parsed.error as Record<string, unknown>)
          : parsed;
      if (typeof errObj.code === "string" && errObj.code) code = errObj.code;
      else if (typeof errObj.type === "string" && errObj.type) code = errObj.type;
      if (typeof errObj.detail === "string" && errObj.detail) detail = errObj.detail;
      else if (typeof errObj.message === "string" && errObj.message) detail = errObj.message;
    } catch {
      if (text.trim()) detail = text.trim().slice(0, 300);
    }
    return new B3IQError(res.status, code, detail);
  }

  async visionScrape(url: string, signal?: AbortSignal): Promise<ScrapeSummary & { captures?: Capture[] }> {
    const started = performance.now();
    const deadline = this.#combineSignals(this.scrapeTimeoutMs + 2000, signal);
    const scrape = (pictures: boolean) => fetch(`${this.baseUrl}/v1/vision/scrape`, {
      method: "POST",
      headers: this.#headers({ "content-type": "application/json", accept: "application/json" }),
      body: JSON.stringify({
        url,
        formats: ["markdown", "text"],
        only_main_content: true,
        ...(pictures && {
          actions: [{ kind: "evaluate", expression: capturePictures }],
          block_resources: ["font", "media"],
        }),
        timeout_ms: Math.min(this.scrapeTimeoutMs, pictures ? 6500 : 8000),
      }),
      signal: deadline,
    });

    // An older or temporarily unavailable browser can still supply a text
    // brief. Keep both attempts inside one deadline. Never retry policy,
    // authorization or rate limit refusals.
    let res = await scrape(true);
    if (!res.ok) {
      const error = await this.#parseError(res);
      if (!["invalid_request","content_type_unsupported","navigation_failed","capacity_unavailable","timeout"].includes(error.code) ||
          [401,403,429].includes(error.status)) throw error;
      res = await scrape(false);
      if (!res.ok) throw await this.#parseError(res);
    }

    const data = await readScrapeResponse(res) as {
      actions?: { kind: string; status: string; value?: unknown }[];
      page_state?: { state?: string };
      content_withheld?: boolean;
      url?: string;
      final_url?: string;
      status_code?: number;
      tier?: string;
      markdown?: string;
      text?: string;
      metadata?: { title?: string; description?: string };
      timing?: { total_ms?: number };
    };

    const action = data.actions?.[0], status = data.status_code ?? 200;
    const captures = status >= 200 && status < 300 && !data.content_withheld &&
      !["blocked","captcha"].includes(data.page_state?.state ?? "") &&
      action?.kind === "evaluate" && action.status === "ok"
      ? readPictures(action.value, data.final_url || url) : [];
    const elapsedMs = roundMs(performance.now() - started);
    const rawText = (data.markdown || data.text || "").trim();
    const description = data.metadata?.description?.trim() || "";
    const excerpt = [description, rawText].filter(Boolean).join("\n").slice(0, 1400);

    const summary: ScrapeSummary = {
      url: data.url || url,
      final_url: data.final_url || url,
      status_code: typeof data.status_code === "number" ? data.status_code : 200,
      title: data.metadata?.title?.trim() || null,
      tier: data.tier || "fetch",
      latency_ms:
        typeof data.timing?.total_ms === "number" && data.timing.total_ms >= 10
          ? roundMs(data.timing.total_ms)
          : elapsedMs,
      excerpt,
      key_points: extractKeyPoints(excerpt),
      error: null,
    };
    // A short excerpt alone often ends midway through the first menu. Keep
    // just the validated same-site labels, never the full document.
    const catalog = categories({...summary, excerpt: rawText.slice(0,96*1024), photos: captures.map(c=>c.photo)});
    return { ...summary, ...(catalog.length ? { categories: catalog } : {}), ...(captures.length ? { captures } : {}) };
  }

  async createSandbox(
    params: CreateSandboxParams,
    signal?: AbortSignal,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }> {
    const started = performance.now();
    const res = await fetch(`${this.baseUrl}/v1/sandboxes`, {
      method: "POST",
      headers: this.#headers({ "content-type": "application/json" }),
      body: JSON.stringify({
        template: params.template,
        vcpu: params.vcpu,
        memory_mib: params.memory_mib,
        timeout_s: params.timeout_s,
        on_idle: "stop",
        egress: params.egress,
        ...(params.forkable !== undefined ? { forkable: params.forkable } : {}),
        ...(params.metadata ? { metadata: params.metadata } : {}),
      }),
      signal: this.#combineSignals(45_000, signal),
    });

    if (!res.ok) {
      throw await this.#parseError(res);
    }
    const sandbox = (await res.json()) as SandboxInfo;
    return { sandbox, duration_ms: roundMs(performance.now() - started) };
  }

  async writeFile(
    sandboxId: string,
    filePath: string,
    content: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const qs = new URLSearchParams({ path: filePath, mkdir: "1" });
    const res = await fetch(
      `${this.baseUrl}/v1/sandboxes/${encodeURIComponent(sandboxId)}/files?${qs}`,
      {
        method: "PUT",
        headers: this.#headers({ "content-type": "application/octet-stream" }),
        body: content,
        signal: this.#combineSignals(20_000, signal),
      },
    );

    if (!res.ok) {
      throw await this.#parseError(res);
    }
    await res.text().catch(() => "");
  }

  async forkSandbox(
    sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ForkSandboxResult> {
    const started = performance.now();
    const res = await fetch(
      `${this.baseUrl}/v1/sandboxes/${encodeURIComponent(sandboxId)}/fork`,
      {
        method: "POST",
        headers: this.#headers({ "content-type": "application/json" }),
        body: JSON.stringify({
          count,
          ...(metadata ? { metadata } : {}),
        }),
        signal: this.#combineSignals(30_000, signal),
      },
    );

    if (!res.ok) {
      throw await this.#parseError(res);
    }

    const serverTiming = parseServerTiming(res.headers.get("server-timing"));
    const body = (await res.json()) as
      | { data?: SandboxInfo[]; sandboxes?: SandboxInfo[] }
      | SandboxInfo[];
    const duration_ms = roundMs(performance.now() - started);

    const sandboxes = Array.isArray(body)
      ? body
      : Array.isArray(body.data)
        ? body.data
        : Array.isArray(body.sandboxes)
          ? body.sandboxes
          : [];

    if (sandboxes.length !== count) {
      throw new B3IQError(
        502,
        "invalid_fork_response",
        `Expected ${count} forked sandboxes, received ${sandboxes.length}`,
      );
    }

    return {
      sandboxes,
      server_timing: serverTiming,
      duration_ms,
    };
  }

  async execCommand(
    sandboxId: string,
    cmd: string[],
    options: ExecCommandOptions,
  ): Promise<ExecCommandResult> {
    const started = performance.now();
    const res = await fetch(
      `${this.baseUrl}/v1/sandboxes/${encodeURIComponent(sandboxId)}/exec`,
      {
        method: "POST",
        headers: this.#headers({
          "content-type": "application/json",
          accept: "application/json",
        }),
        body: JSON.stringify({
          cmd,
          cwd: options.cwd,
          timeout_ms: options.timeoutMs,
        }),
        signal: this.#combineSignals(options.timeoutMs + 10_000, options.signal),
      },
    );

    if (!res.ok) {
      throw await this.#parseError(res);
    }

    const payload = (await res.json()) as Partial<ExecCommandResult>;
    return {
      exit_code: payload.exit_code ?? 0,
      signal: payload.signal ?? null,
      timed_out: Boolean(payload.timed_out),
      stdout: payload.stdout ?? "",
      stderr: payload.stderr ?? "",
      duration_ms:
        typeof payload.duration_ms === "number"
          ? roundMs(payload.duration_ms)
          : roundMs(performance.now() - started),
    };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/v1/sandboxes/${encodeURIComponent(sandboxId)}`, {
      method: "DELETE",
      headers: this.#headers(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok && res.status !== 404) {
      throw await this.#parseError(res);
    }
    await res.text().catch(() => "");
  }

  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const started = performance.now();
    const res = await fetch(`${this.baseUrl}/v1/infer/chat/completions`, {
      method: "POST",
      headers: this.#headers({ "content-type": "application/json" }, true),
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.max_tokens ?? 520,
        response_format: { type: "json_object" },
      }),
      signal: this.#combineSignals(this.inferTimeoutMs, params.signal),
    });

    if (!res.ok) {
      throw await this.#parseError(res);
    }

    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ finish_reason?: string; message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const duration_ms = roundMs(performance.now() - started);

    const rawContent = data.choices?.[0]?.message?.content;
    let content = "";
    if (typeof rawContent === "string") {
      content = rawContent;
    } else if (Array.isArray(rawContent)) {
      content = rawContent
        .map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("");
    }

    if (!content.trim()) {
      throw new B3IQError(502, "empty_completion", "Inference endpoint returned empty message content");
    }

    const servedModel = modelId(res.headers.get("x-b3os-model")) || modelId(data.model);
    return {
      content,
      finish_reason: data.choices?.[0]?.finish_reason,
      duration_ms,
      prompt_tokens: typeof data.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : 0,
      completion_tokens:
        typeof data.usage?.completion_tokens === "number" ? data.usage.completion_tokens : 0,
      model: servedModel || params.model,
      served_model: servedModel,
    };
  }
}
