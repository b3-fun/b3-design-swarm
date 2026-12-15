import { B3IQ, B3IQError, type ClientOptions, parseServerTiming as parseTimingHeader, type ServerTiming } from "@b3iq/sdk";
import { categories } from "./editorial.ts";
import { capturePictures, readPictures, type Capture } from "./sitePhotos.ts";
import type { AppConfig } from "./config.ts";
import type { ScrapeSummary, ServerTimingPhase } from "./types.ts";

export { B3IQError };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface SandboxInfo {
  id: string;
  status: string;
  forkable?: boolean;
  metadata?: Record<string, string> | null;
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

/** What the studio needs from B3IQ. `DemoB3IQClient` implements it offline; `HttpB3IQClient` with `@b3iq/sdk`. */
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

/** Server-Timing phases in header order, `total` included, as the fork telemetry shows them. */
export function parseServerTiming(header: string | null): ServerTimingPhase[] {
  return timingPhases(parseTimingHeader(header));
}

function timingPhases(timing: ServerTiming): ServerTimingPhase[] {
  return timing.entries
    .filter((entry) => entry.name === "total" || entry.name in timing.phases)
    .map((entry) => ({ name: entry.name, dur_ms: roundMs(entry.dur) }));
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

/**
 * One time limit for a whole call, retries included, joined with the caller's signal. As `timeoutMs` it also
 * replaces the SDK's own limit on a single attempt, which is shorter for some calls.
 */
function within(timeoutMs: number, signal?: AbortSignal): { signal: AbortSignal; timeoutMs: number } {
  const timeout = AbortSignal.timeout(timeoutMs);
  return { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, timeoutMs };
}

export class HttpB3IQClient implements B3IQClient {
  readonly #b3iq: B3IQ;
  readonly #inferTimeoutMs: number;
  readonly #scrapeTimeoutMs: number;

  /**
   * With no options the SDK finds its own way: the node's in-sandbox API when this runs as a deployed service
   * (no key; the service's `uses:` grant decides what it may call), else https://api.b3iq.org with `B3IQ_API_KEY`.
   */
  constructor(config: Pick<AppConfig, "inferTimeoutMs" | "scrapeTimeoutMs">, options: ClientOptions = {}) {
    this.#b3iq = new B3IQ(options);
    this.#inferTimeoutMs = config.inferTimeoutMs;
    this.#scrapeTimeoutMs = config.scrapeTimeoutMs;
  }

  async visionScrape(url: string, signal?: AbortSignal): Promise<ScrapeSummary & { captures?: Capture[] }> {
    const started = performance.now();
    const limit = within(this.#scrapeTimeoutMs + 2000, signal);
    const scrape = (pictures: boolean) =>
      this.#b3iq.vision.scrape(
        {
          url,
          formats: ["markdown", "text"],
          only_main_content: true,
          ...(pictures && {
            actions: [{ kind: "evaluate", expression: capturePictures }],
            block_resources: ["font", "media"],
          }),
          timeout_ms: Math.min(this.#scrapeTimeoutMs, pictures ? 6500 : 8000),
        },
        // The scrape for pictures is sent once, so a busy browser gets the scrape for text at once.
        pictures ? { ...limit, maxRetries: 0 } : limit,
      );

    // An older or temporarily unavailable browser can still supply a text
    // brief. Keep both attempts inside one deadline. Never retry policy,
    // authorization or rate limit refusals.
    let page: Awaited<ReturnType<typeof scrape>>;
    try {
      page = await scrape(true);
    } catch (err) {
      if (!(err instanceof B3IQError) || err.status === null || [401,403,429].includes(err.status) ||
          !["invalid_request","content_type_unsupported","navigation_failed","capacity_unavailable","timeout"].includes(err.code)) throw err;
      page = await scrape(false);
    }

    const action = page.actions?.[0];
    const captures = page.status_code >= 200 && page.status_code < 300 && !page.content_withheld &&
      !["blocked","captcha"].includes(page.page_state?.state ?? "") &&
      action?.kind === "evaluate" && action.status === "ok"
      ? readPictures(action.value, page.final_url) : [];
    const elapsedMs = roundMs(performance.now() - started);
    const rawText = (page.markdown || page.text || "").trim();
    const description = page.metadata?.description?.trim() || "";
    const excerpt = [description, rawText].filter(Boolean).join("\n").slice(0, 1400);

    const summary: ScrapeSummary = {
      url: page.url,
      final_url: page.final_url,
      status_code: page.status_code,
      title: page.metadata?.title?.trim() || null,
      tier: page.tier,
      latency_ms: page.timing.total_ms >= 10 ? roundMs(page.timing.total_ms) : elapsedMs,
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
    const sandbox = await this.#b3iq.sandboxes.createSandbox({ ...params, on_idle: "stop" }, within(45_000, signal));
    return { sandbox, duration_ms: roundMs(performance.now() - started) };
  }

  async writeFile(sandboxId: string, filePath: string, content: string, signal?: AbortSignal): Promise<void> {
    await this.#b3iq.sandboxes.writeFile(sandboxId, { path: filePath, mkdir: true }, content, within(20_000, signal));
  }

  async forkSandbox(
    sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ForkSandboxResult> {
    const started = performance.now();
    const { data: forks, response } = await this.#b3iq.sandboxes
      .forkSandbox(sandboxId, { count, metadata }, within(30_000, signal))
      .withResponse();
    if (forks.data.length !== count) {
      throw new B3IQError({
        status: 502,
        code: "invalid_fork_response",
        detail: `Expected ${count} forked sandboxes, received ${forks.data.length}`,
      });
    }
    return {
      sandboxes: forks.data,
      server_timing: timingPhases(response.timing),
      duration_ms: roundMs(performance.now() - started),
    };
  }

  async execCommand(sandboxId: string, cmd: string[], options: ExecCommandOptions): Promise<ExecCommandResult> {
    const result = await this.#b3iq.sandboxes.exec(
      sandboxId,
      { cmd, cwd: options.cwd, timeout_ms: options.timeoutMs },
      within(options.timeoutMs + 10_000, options.signal),
    );
    return { ...result, duration_ms: roundMs(result.duration_ms) };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    try {
      await this.#b3iq.sandboxes.deleteSandbox(sandboxId, within(15_000));
    } catch (err) {
      if (!(err instanceof B3IQError && err.status === 404)) throw err;
    }
  }

  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const started = performance.now();
    const { data, response } = await this.#b3iq.infer
      .createChatCompletion(
        {
          model: params.model,
          messages: params.messages,
          temperature: params.temperature,
          max_tokens: params.max_tokens ?? 520,
          response_format: { type: "json_object" },
        },
        within(this.#inferTimeoutMs, params.signal),
      )
      .withResponse();

    const choice = data.choices[0];
    const content = choice?.message.content ?? "";
    if (!content.trim()) {
      throw new B3IQError({
        status: 502,
        code: "empty_completion",
        detail: "Inference endpoint returned empty message content",
      });
    }

    const servedModel = modelId(response.headers.get("x-b3os-model")) || modelId(data.model);
    return {
      content,
      finish_reason: choice?.finish_reason,
      duration_ms: roundMs(performance.now() - started),
      prompt_tokens: data.usage?.prompt_tokens ?? 0,
      completion_tokens: data.usage?.completion_tokens ?? 0,
      model: servedModel || params.model,
      served_model: servedModel,
    };
  }
}
