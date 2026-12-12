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
import { buildConcept } from "./concepts.ts";
import { ART_DIRECTIONS, findPreset } from "./directions.ts";
import type { ScrapeSummary } from "./types.ts";

export class DemoB3IQClient implements B3IQClient {
  readonly #files = new Map<string, Map<string, string>>();
  readonly #delayMs: number;
  #seq = 0;

  constructor(options: { delayMs?: number } = {}) {
    this.#delayMs = options.delayMs ?? 45;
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
      latency_ms: 42,
      excerpt: preset?.fallback_excerpt || `Sample brief for ${host}.`,
      key_points: [preset?.hint || `Modern landing page for ${host}`],
      error: null,
    };
  }

  async createSandbox(
    params: CreateSandboxParams,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }> {
    await this.#sleep(Math.min(20, this.#delayMs));
    const id = this.#nextId("sbx_demo_parent");
    this.#files.set(id, new Map());
    return {
      sandbox: { id, status: "running", forkable: Boolean(params.forkable) },
      duration_ms: 19.4,
    };
  }

  async writeFile(sandboxId: string, filePath: string, content: string): Promise<void> {
    const bucket = this.#files.get(sandboxId) ?? new Map<string, string>();
    bucket.set(filePath, content);
    this.#files.set(sandboxId, bucket);
  }

  async forkSandbox(sandboxId: string, count: number): Promise<ForkSandboxResult> {
    await this.#sleep(Math.min(35, this.#delayMs));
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
        { name: "pause", dur_ms: 0.2 },
        { name: "copy", dur_ms: 92.4 },
        { name: "start", dur_ms: 54.1 },
        { name: "total", dur_ms: 147.2 },
      ],
      duration_ms: 147.2,
    };
  }

  async execCommand(
    sandboxId: string,
    cmd: string[],
    _options: ExecCommandOptions,
  ): Promise<ExecCommandResult> {
    await this.#sleep(Math.min(20, this.#delayMs));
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
      duration_ms: 48.2,
    };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    this.#files.delete(sandboxId);
  }

  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const userPrompt = params.messages.find((m) => m.role === "user")?.content ?? "";
    const jitter = Math.floor(Math.random() * Math.max(15, this.#delayMs * 2));
    await this.#sleep(this.#delayMs + jitter);

    // The first line is authored by creativeBrief. Retain multi-word brands,
    // free-form pitches and the parent identity when the user forks a design.
    const project = JSON.parse(userPrompt.split("\n", 1)[0]);
    const direction = ART_DIRECTIONS[project.style] ?? ART_DIRECTIONS[0];
    const spec = buildConcept(direction, project.brand, project.input, project.kind === "pitch",
      null, project.variation);
    // Keep every fork distinct without duplicating the following recipe's headline.
    if (project.selected) {
      spec.headline = project.original;
      spec.cta_primary = project.priorCTA;
    } else if (project.original === spec.headline) {
      spec.headline = `${spec.brand_name} / ${spec.nav_links[0]}`;
    }
    const compact = {
      brand: spec.brand_name,
      eyebrow: spec.eyebrow,
      headline: spec.headline,
      subheadline: spec.subheadline,
      cta1: spec.cta_primary,
      cta2: spec.cta_secondary,
      stats: spec.stats.map((st) => [st.value, st.label]),
      features: spec.feature_cards.map((c) => [c.tag, c.title, c.body]),
      motif: [spec.visual_motif.title, spec.visual_motif.metric_value, spec.visual_motif.delta],
    };
    return {
      content: JSON.stringify(compact),
      duration_ms: 820 + jitter,
      prompt_tokens: 240,
      completion_tokens: 175,
      model: params.model,
    };
  }
}
