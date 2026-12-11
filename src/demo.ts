import crypto from "node:crypto";
import type {
  B3IQClient,
  ChatCompletionParams,
  ChatCompletionResult,
  CreateSandboxParams,
  ExecCommandOptions,
  ExecCommandResult,
  ForkSandboxResult,
  SandboxInfo,
} from "./b3iq.ts";
import { buildDefaultSpec } from "./compiler.ts";
import { ART_DIRECTIONS, findPreset } from "./directions.ts";
import type { ScrapeSummary } from "./types.ts";

/**
 * Offline local preview & unit-test client (DEMO_MODE=1).
 * Never used in production B3IQ deploys unless DEMO_MODE=1 is explicitly set.
 */
export class DemoB3IQClient implements B3IQClient {
  readonly #files = new Map<string, Map<string, string>>();
  readonly #delayMs: number;
  #seq = 0;

  constructor(options: { delayMs?: number } = {}) {
    this.#delayMs = options.delayMs ?? 120;
  }

  #nextId(prefix: string): string {
    this.#seq += 1;
    const rand = crypto.randomBytes(4).toString("hex");
    return `${prefix}_${rand}${String(this.#seq).padStart(2, "0")}`;
  }

  async #sleep(ms: number): Promise<void> {
    if (ms <= 0) return;
    await new Promise((r) => setTimeout(r, ms));
  }

  async visionScrape(url: string): Promise<ScrapeSummary> {
    await this.#sleep(this.#delayMs);
    const host = url.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    const preset = findPreset(host);
    return {
      url,
      final_url: url,
      status_code: 200,
      title: preset ? `${preset.brand_name} — ${preset.hint}` : `${host} — Homepage`,
      tier: "demo-fetch",
      latency_ms: 210,
      excerpt: preset?.fallback_excerpt || `Live homepage content extracted from ${host}.`,
      key_points: [
        preset?.hint || `Modern product landing page for ${host}`,
        "Verified zero-key managed scrape",
      ],
      error: null,
    };
  }

  async createSandbox(
    params: CreateSandboxParams,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }> {
    await this.#sleep(Math.min(40, this.#delayMs));
    const id = this.#nextId("sbx_demo_parent");
    this.#files.set(id, new Map());
    return {
      sandbox: { id, status: "running", forkable: Boolean(params.forkable) },
      duration_ms: 24.5,
    };
  }

  async writeFile(sandboxId: string, filePath: string, content: string): Promise<void> {
    const bucket = this.#files.get(sandboxId) ?? new Map<string, string>();
    bucket.set(filePath, content);
    this.#files.set(sandboxId, bucket);
  }

  async forkSandbox(sandboxId: string, count: number): Promise<ForkSandboxResult> {
    await this.#sleep(Math.min(60, this.#delayMs));
    const parentFiles = this.#files.get(sandboxId) ?? new Map<string, string>();
    const sandboxes: SandboxInfo[] = [];
    for (let i = 0; i < count; i += 1) {
      const childId = this.#nextId("sbx_demo");
      this.#files.set(childId, new Map(parentFiles));
      sandboxes.push({ id: childId, status: "running" });
    }
    return {
      sandboxes,
      server_timing: [
        { name: "pause", dur_ms: 0.28 },
        { name: "snapshot", dur_ms: 14.4 },
        { name: "restore", dur_ms: 22.8 },
        { name: "total", dur_ms: 142.6 },
      ],
      duration_ms: 142.6,
    };
  }

  async execCommand(
    sandboxId: string,
    cmd: string[],
    _options: ExecCommandOptions,
  ): Promise<ExecCommandResult> {
    await this.#sleep(Math.min(35, this.#delayMs));
    const targetFile = cmd[2] || "/workspace/site.html";
    const content = this.#files.get(sandboxId)?.get(targetFile) ?? "";
    const bytes = Buffer.byteLength(content, "utf8");
    const svgCount = (content.match(/<svg\b/gi) ?? []).length;
    const brokenImgCount = (content.match(/<img\b/gi) ?? []).length;
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");
    return {
      exit_code: 0,
      signal: null,
      timed_out: false,
      stdout: JSON.stringify({
        ok: bytes > 0 && svgCount >= 1 && brokenImgCount === 0,
        bytes,
        svg_count: svgCount,
        broken_img_count: brokenImgCount,
        sha256,
      }),
      stderr: "",
      duration_ms: 68.4,
    };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    this.#files.delete(sandboxId);
  }

  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const userPrompt = params.messages.find((m) => m.role === "user")?.content ?? "";
    const jitter = Math.floor(Math.random() * Math.max(40, this.#delayMs * 3));
    await this.#sleep(this.#delayMs + jitter);

    const matchedDir =
      ART_DIRECTIONS.find((d) => userPrompt.includes(d.name)) ?? ART_DIRECTIONS[0];
    const brandMatch = /Brand:\s*([^\n]+)/.exec(userPrompt);
    const titleMatch = /Design a distinct homepage concept for:\s*([^\n]+)/.exec(userPrompt);
    const brand = brandMatch?.[1]?.trim() || "Stripe";
    const title = titleMatch?.[1]?.trim() || brand;

    const spec = buildDefaultSpec(matchedDir, {
      input: title,
      inputKind: title.includes(".") ? "url" : "pitch",
      brandName: brand,
      displayTitle: title,
      scrape: null,
      fallbackExcerpt: "",
    });
    const headlinesByIdx = [
      `${spec.brand_name}, distilled to pure signal`,
      `The next era of ${spec.brand_name}`,
      `Crafted for effortless ${spec.brand_name} scale`,
      `Every ${spec.brand_name} workflow in one view`,
      `Ship faster with ${spec.brand_name} today`,
      `Global velocity powered by ${spec.brand_name}`,
      `${spec.brand_name}. Nothing superfluous.`,
      `Inside the future of ${spec.brand_name}`,
      `Luminous clarity for ${spec.brand_name}`,
      `Naturally engineered around ${spec.brand_name}`,
      `Precision instrument for ${spec.brand_name}`,
      `Monochrome clarity. Maximum ${spec.brand_name}.`,
      `Accelerate every moment with ${spec.brand_name}`,
      `Trusted infrastructure behind ${spec.brand_name}`,
      `Why teams switch to ${spec.brand_name}`,
      `Meet the new standard in ${spec.brand_name}`,
    ];
    spec.headline = headlinesByIdx[matchedDir.index % headlinesByIdx.length];
    return {
      content: JSON.stringify(spec),
      duration_ms: 920 + jitter,
      prompt_tokens: 310,
      completion_tokens: 265,
      model: params.model,
    };
  }
}
