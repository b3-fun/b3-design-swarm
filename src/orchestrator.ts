import crypto from "node:crypto";
import { example } from "./gallery.ts";
import { choosePhoto } from "./sitePhotos.ts";
import { categoryIn, copyBrief } from "./editorial.ts";
import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { B3IQError, estimateRunCostUsd, roundMs } from "./b3iq.ts";
import type { B3IQClient, ChatMessage, ForkSandboxResult, SandboxInfo } from "./b3iq.ts";
import {
  VERIFY_SCRIPT_PY,
  buildAgentMessages,
  buildMutationMessages,
  compileDesignHtml,
  parseAndSanitizeSpec,
  scoreCompiledDesign,
  varyHeadline,
} from "./compiler.ts";
import type { BriefContext } from "./compiler.ts";
import type { AppConfig } from "./config.ts";
import type { DesignSwarmDB } from "./db.ts";
import {
  MUTATION_RECIPES,
  classifyInput,
  findArtDirection,
  findPreset,
  selectDirectionsForCount,
} from "./directions.ts";
import type {
  AgentDesignRecord,
  ArtDirection,
  DesignRunRecord,
  DesignSpec,
  ExecutionMode,
  ForkBatchTelemetry,
  MutationRecipe,
  RunEvent,
  RunEventType,
  RunKind,
  ScrapeSummary,
} from "./types.ts";

const COPY_TOKEN_LIMIT = 448;

// Reserve an entire fork batch atomically. Holding a partial reservation
// while waiting for the rest could deadlock two simultaneous swarms.
class AsyncSemaphore {
  #available: number;
  readonly #waiters: Array<{ count: number; grant: () => void }> = [];

  constructor(limit: number) {
    this.#available = Math.max(1, limit);
  }

  async acquire(signal: AbortSignal, count = 1): Promise<void> {
    signal.throwIfAborted();
    if (!this.#waiters.length && this.#available >= count) {
      this.#available -= count;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.#waiters.indexOf(waiter);
        if (idx !== -1) this.#waiters.splice(idx, 1);
        reject(signal.reason);
        this.#drain();
      };
      const waiter = {
        count,
        grant: () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        },
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.#waiters.push(waiter);
    });
  }

  release(count = 1): void {
    this.#available += count;
    this.#drain();
  }

  #drain(): void {
    while (this.#waiters.length && this.#waiters[0].count <= this.#available) {
      const next = this.#waiters.shift()!;
      this.#available -= next.count;
      next.grant();
    }
  }
}

export type SupportedScale = 16 | 36 | 64;

export interface LaunchRunInput {
  input: string;
  preset_id?: string | null;
  count?: number | null;
}

export function normalizeScale(raw: unknown): SupportedScale {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (n === 16) return 16;
  if (n === 64) return 64;
  return 36; // Default 36 Live AI Designers (6x6 Cinema Wall)
}

export function planWaveSizes(targetCount: number): number[] {
  if (targetCount === 36) return [9, 9, 9, 9];
  if (targetCount === 64) return [8, 8, 8, 8, 8, 8, 8, 8];
  if (targetCount === 16) return [8, 8];
  const out: number[] = [];
  let rem = targetCount;
  while (rem > 0) {
    const chunk = Math.min(8, rem);
    out.push(chunk);
    rem -= chunk;
  }
  return out;
}

function legacyBenchmarksFor(count: number): { estS: number; estCostUsd: number } {
  if (count >= 64) return { estS: 380, estCostUsd: 1.65 };
  if (count >= 36) return { estS: 210, estCostUsd: 0.95 };
  return { estS: 95, estCostUsd: 0.45 };
}

export class DesignSwarmOrchestrator {
  readonly #config: AppConfig;
  readonly #db: DesignSwarmDB;
  readonly #b3iq: B3IQClient;
  readonly #bus = new EventEmitter();
  // One service-wide budget, including concurrent requests and winner forks.
  // Keep at most two parents alive so a complete 8/9-child wave always fits.
  readonly #runs = new AsyncSemaphore(2);
  readonly #vms = new AsyncSemaphore(19);
  readonly #inference: AsyncSemaphore;
  readonly #activeSandboxes = new Set<string>();
  readonly #runningControllers = new Map<string, AbortController>();
  readonly #inFlight = new Map<string, Promise<DesignRunRecord>>();

  constructor(config: AppConfig, db: DesignSwarmDB, b3iq: B3IQClient) {
    this.#config = config;
    this.#inference = new AsyncSemaphore(config.inferConcurrency);
    this.#db = db;
    this.#b3iq = b3iq;
    this.#bus.setMaxListeners(400);
  }

  get activeSandboxCount(): number {
    return this.#activeSandboxes.size;
  }

  get runningRunCount(): number {
    return this.#runningControllers.size;
  }

  isRunActive(runId: string): boolean {
    return this.#runningControllers.has(runId);
  }

  subscribe(runId: string, listener: (event: RunEvent) => void): () => void {
    const ch = `run:${runId}`;
    this.#bus.on(ch, listener);
    return () => this.#bus.off(ch, listener);
  }

  #emit(runId: string, type: RunEventType, payload: Record<string, unknown>): void {
    const event: RunEvent = {
      type,
      run_id: runId,
      ts: new Date().toISOString(),
      payload,
    };
    this.#bus.emit(`run:${runId}`, event);
  }

  launchRun(raw: LaunchRunInput): { run: DesignRunRecord; completion: Promise<DesignRunRecord> } {
    const scale = normalizeScale(raw.count);
    const kind: RunKind = scale === 64 ? "swarm64" : scale === 16 ? "swarm16" : "swarm36";
    const runId = `des_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const preset = raw.preset_id ? findPreset(raw.preset_id) : findPreset(raw.input);
    const cleanedInput = (preset?.input ?? raw.input).trim();
    const classified = classifyInput(cleanedInput);
    const selectedDirs = selectDirectionsForCount(scale);
    const legacy = legacyBenchmarksFor(scale);

    const agents: AgentDesignRecord[] = selectedDirs.map((dir) => ({
      id: `agt_${runId.slice(4)}_${String(dir.index).padStart(2, "0")}`,
      run_id: runId,
      agent_index: dir.index,
      direction_id: dir.id,
      direction_name: dir.name,
      direction_category: dir.category,
      direction_tone: dir.tone,
      mutation_label: null,
      sandbox_id: null,
      status: "queued",
      infer_ms: null,
      exec_ms: null,
      total_ms: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      spec: null,
      html: null,
      byte_size: 0,
      svg_count: 0,
      broken_img_count: 0,
      sha256: null,
      score: null,
      rank: null,
      is_top_pick: false,
      error_message: null,
      started_at: null,
      finished_at: null,
    }));

    const run: DesignRunRecord = {
      id: runId,
      kind,
      parent_run_id: null,
      source_agent_index: null,
      source_direction_name: null,
      preset_id: preset?.id ?? null,
      input: cleanedInput,
      input_kind: classified.kind,
      display_title: preset?.label ?? classified.displayTitle,
      normalized_url: classified.normalizedUrl,
      scrape: null,
      mode: this.#config.demoMode ? "demo" : "live",
      execution_mode: "pending",
      fallback_reason: null,
      status: "booting",
      model: this.#config.model,
      target_count: scale,
      parent_sandbox_id: null,
      boot_ms: null,
      seed_ms: null,
      scrape_ms: null,
      fork_ms: null,
      fork_batches: [],
      total_ms: null,
      cleanup_ms: null,
      vms_spawned: 0,
      vms_cleaned: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      cost_usd: 0,
      legacy_est_s: legacy.estS,
      legacy_est_cost_usd: legacy.estCostUsd,
      completed_count: 0,
      top_pick_indices: [],
      error_message: null,
      created_at: now,
      finished_at: null,
      agents,
    };

    this.#db.insertRun(run);
    const controller = new AbortController();
    this.#runningControllers.set(runId, controller);

    const briefCtx: BriefContext = {
      input: cleanedInput,
      inputKind: classified.kind,
      brandName: preset?.brand_name ?? classified.inferredBrand,
      displayTitle: run.display_title,
      scrape: null,
      fallbackExcerpt: preset?.fallback_excerpt ?? cleanedInput,
    };

    const completion = this.#executeSwarm(run, briefCtx, null, controller.signal)
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.#db.updateRun(runId, {
          status: "failed",
          error_message: msg,
          finished_at: new Date().toISOString(),
        });
        this.#emit(runId, "run_error", { error: msg });
        return this.#db.getRun(runId) ?? run;
      })
      .finally(() => {
        this.#runningControllers.delete(runId);
        this.#inFlight.delete(runId);
      });

    this.#inFlight.set(runId, completion);
    return { run, completion };
  }

  launchForkWinner(
    parentRunId: string,
    agentIndex: number,
    revision = "",
  ): { run: DesignRunRecord; completion: Promise<DesignRunRecord> } {
    const sample = parentRunId === example.id ? example.agents[agentIndex] : null;
    const sourceAgent = sample ? { run:example, ...sample } : this.#db.getForkSource(parentRunId, agentIndex);
    if (!sourceAgent) {
      throw new Error(`Parent run ${parentRunId} not found`);
    }
    const parentRun = sourceAgent.run;
    if (!sourceAgent.spec) {
      throw new Error(`Design tile #${agentIndex + 1} is not ready to fork yet`);
    }

    const runId = `frk_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const baseDir = findArtDirection(sourceAgent.direction_id);
    const legacy = legacyBenchmarksFor(16);

    const agents: AgentDesignRecord[] = MUTATION_RECIPES.map((recipe) => {
      const targetDir = recipe.direction_override_id
        ? findArtDirection(recipe.direction_override_id)
        : baseDir;
      return {
        id: `agt_${runId.slice(4)}_${String(recipe.index).padStart(2, "0")}`,
        run_id: runId,
        agent_index: recipe.index,
        direction_id: targetDir.id,
        direction_name: targetDir.name,
        direction_category: targetDir.category,
        direction_tone: targetDir.tone,
        mutation_label: revision && recipe.index === 0 ? "Your edit" : recipe.label,
        sandbox_id: null,
        status: "queued",
        infer_ms: null,
        exec_ms: null,
        total_ms: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        spec: null,
        html: null,
        byte_size: 0,
        svg_count: 0,
        broken_img_count: 0,
        sha256: null,
        score: null,
        rank: null,
        is_top_pick: false,
        error_message: null,
        started_at: null,
        finished_at: null,
      };
    });

    const run: DesignRunRecord = {
      id: runId,
      kind: "fork16",
      parent_run_id: parentRunId,
      source_agent_index: agentIndex,
      source_direction_name: sourceAgent.direction_name,
      preset_id: parentRun.preset_id,
      input: parentRun.input,
      input_kind: parentRun.input_kind,
      display_title: `${sourceAgent.spec.brand_name} · ${sourceAgent.direction_name} · ${revision ? "Revision" : "Variations"}`,
      normalized_url: parentRun.normalized_url,
      scrape: parentRun.scrape,
      mode: this.#config.demoMode ? "demo" : "live",
      execution_mode: "pending",
      fallback_reason: null,
      status: "booting",
      model: this.#config.model,
      target_count: 16,
      parent_sandbox_id: null,
      boot_ms: null,
      seed_ms: null,
      scrape_ms: null,
      fork_ms: null,
      fork_batches: [],
      total_ms: null,
      cleanup_ms: null,
      vms_spawned: 0,
      vms_cleaned: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      cost_usd: 0,
      legacy_est_s: legacy.estS,
      legacy_est_cost_usd: legacy.estCostUsd,
      completed_count: 0,
      top_pick_indices: [],
      error_message: null,
      created_at: now,
      finished_at: null,
      agents,
    };

    this.#db.insertRun(run);
    const controller = new AbortController();
    this.#runningControllers.set(runId, controller);

    const preset = parentRun.preset_id ? findPreset(parentRun.preset_id) : undefined;
    const briefCtx: BriefContext = {
      input: parentRun.input,
      inputKind: parentRun.input_kind,
      brandName: sourceAgent.spec.brand_name,
      revision,
      parent: sourceAgent.spec,
      displayTitle: parentRun.display_title,
      scrape: parentRun.scrape,
      fallbackExcerpt: preset?.fallback_excerpt ?? parentRun.input,
    };

    const completion = this.#executeSwarm(run, briefCtx, sourceAgent.spec, controller.signal)
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.#db.updateRun(runId, {
          status: "failed",
          error_message: msg,
          finished_at: new Date().toISOString(),
        });
        this.#emit(runId, "run_error", { error: msg });
        return this.#db.getRun(runId) ?? run;
      })
      .finally(() => {
        this.#runningControllers.delete(runId);
        this.#inFlight.delete(runId);
      });

    this.#inFlight.set(runId, completion);
    return { run, completion };
  }

  async waitForRun(runId: string): Promise<DesignRunRecord | null> {
    const active = this.#inFlight.get(runId);
    if (active) return await active;
    return this.#db.getRun(runId);
  }

  async shutdown(): Promise<void> {
    for (const c of this.#runningControllers.values()) {
      c.abort(new Error("Service shutting down"));
    }
    if (this.#inFlight.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.#inFlight.values()]),
        delay(4000, undefined, { ref: false }),
      ]);
    }
    const lingering = [...this.#activeSandboxes];
    if (lingering.length > 0) {
      await Promise.allSettled(
        lingering.map(async (id) => {
          try {
            await this.#b3iq.deleteSandbox(id);
          } finally {
            this.#activeSandboxes.delete(id);
          }
        }),
      );
    }
  }

  async #chatWithRetry(
    messages: ChatMessage[],
    temperature: number,
    maxTokens: number,
    signal: AbortSignal,
  ) {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await this.#inference.acquire(signal);
      try {
        signal.throwIfAborted();
        return await this.#b3iq.chatCompletion({
          model: this.#config.model,
          messages,
          temperature,
          max_tokens: maxTokens,
          signal,
        });
      } catch (err) {
        lastErr = err;
        const retryable =
          err instanceof B3IQError && (err.status === 429 || err.status === 502 || err.status === 503);
        if (!retryable || attempt === 1) throw err;
      } finally {
        this.#inference.release();
      }
      // A backing-off call must not occupy a model slot.
      // The first wave can occupy the pool for ~2s. An immediate retry
      // exhausts both attempts while those same requests are still running.
      const busy = lastErr instanceof B3IQError && (lastErr.status === 429 || lastErr.status === 503);
      await delay(busy ? 2100 : 380, undefined, { signal });
    }
    throw lastErr;
  }

  async #forkWaveWithRetry(
    parentId: string,
    count: number,
    metadata: Record<string, string>,
    signal: AbortSignal,
    onCreated: (sandboxes: SandboxInfo[]) => void,
  ): Promise<ForkSandboxResult> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        await delay(900 * attempt, undefined, { signal });
      }
      try {
        signal.throwIfAborted();
        const res = await this.#b3iq.forkSandbox(parentId, count, metadata, signal);
        onCreated(res.sandboxes);
        return res;
      } catch (err) {
        lastErr = err;
        // A failure with no answer from the API (a lost connection, a call that ran out of time) is retried too.
        const retryable =
          err instanceof B3IQError && err.status !== null
            ? err.status === 429 || err.status === 409 || err.status === 502 || err.status === 503
            : true;
        if (!retryable || attempt === 2) throw err;
      }
    }
    throw lastErr;
  }

  async #executeSwarm(
    run: DesignRunRecord,
    briefCtx: BriefContext,
    mutationSourceSpec: DesignSpec | null,
    signal: AbortSignal,
  ): Promise<DesignRunRecord> {
    const startedAt = performance.now();
    await this.#runs.acquire(signal);
    try {
      await this.#vms.acquire(signal);
      try {
        signal.throwIfAborted();
        return await this.#runSwarm(run, briefCtx, mutationSourceSpec, signal, startedAt);
      } finally {
        this.#vms.release();
      }
    } finally {
      this.#runs.release();
    }
  }

  async #runSwarm(
    run: DesignRunRecord,
    briefCtx: BriefContext,
    mutationSourceSpec: DesignSpec | null,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<DesignRunRecord> {
    const createdSandboxIds = new Set<string>();
    const cleanedSandboxIds = new Set<string>();
    const vmStartTime = new Map<string, number>();
    let totalVmSeconds = 0;
    let totalCleanupMs = 0;

    // Drain siblings before the final cleanup. Promise.all by itself returns
    // on the first error, even if a sibling fork is still creating children.
    const cancel = (error: unknown) => this.#runningControllers.get(run.id)?.abort(error);
    async function join<T>(tasks: Promise<T>[]): Promise<void> {
      try {
        await Promise.all(tasks);
      } catch (error) {
        cancel(error);
        await Promise.allSettled(tasks);
        throw error;
      }
    }
    const isFork16 = run.kind === "fork16";

    const metadataBase: Record<string, string> = {
      "swarm.id": run.id,
      "swarm.kind": run.kind,
      "b3os.item": "sandbox/designer",
      ...(this.#config.selfSandboxId ? { head: this.#config.selfSandboxId } : {}),
    };

    const registerCreated = (sandboxes: SandboxInfo[]) => {
      const nowMs = performance.now();
      for (const sbx of sandboxes) {
        if (!createdSandboxIds.has(sbx.id)) {
          createdSandboxIds.add(sbx.id);
          vmStartTime.set(sbx.id, nowMs);
        }
        this.#activeSandboxes.add(sbx.id);
      }
    };

    let deleting = 0;
    let cleanupStart = 0;
    const destroySandboxes = async (ids: string[]): Promise<void> => {
      const pending = ids.filter((id) => !cleanedSandboxIds.has(id));
      if (pending.length === 0) return;
      if (deleting++ === 0) cleanupStart = performance.now();
      await Promise.allSettled(
        pending.map(async (id) => {
          try {
            await this.#b3iq.deleteSandbox(id);
            cleanedSandboxIds.add(id);
          } catch {
            // Keep the VM in the live set (and on the clock) for a retry.
            return;
          }
          const born = vmStartTime.get(id);
          if (born !== undefined) {
            totalVmSeconds += Math.max(0.05, (performance.now() - born) / 1000);
            vmStartTime.delete(id);
          }
          this.#activeSandboxes.delete(id);
        }),
      );
      // Count overlapping deletes once, rather than summing concurrent calls.
      if (--deleting === 0) totalCleanupMs = roundMs(totalCleanupMs + performance.now() - cleanupStart);
    };

    interface InferOutcome {
      servedModel?: string;
      raw: string;
      lengthLimited: boolean;
      inferMs: number;
      promptTokens: number;
      completionTokens: number;
    }

    const inferPromises = new Map<number, Promise<InferOutcome>>();
    const startInference = () => {
      for (const agt of run.agents) {
        const direction: ArtDirection = findArtDirection(agt.direction_id);
        const recipe: MutationRecipe | null = isFork16
          ? (MUTATION_RECIPES[agt.agent_index] ?? null)
          : null;
        const messages =
          isFork16 && mutationSourceSpec && recipe
            ? buildMutationMessages(mutationSourceSpec, direction, recipe, briefCtx)
            : buildAgentMessages(direction, briefCtx);

        const p = (async (): Promise<InferOutcome> => {
          const iStart = performance.now();
          try {
            const infer = await this.#chatWithRetry(
              messages,
              isFork16 ? 0.85 : 0.84,
              COPY_TOKEN_LIMIT,
              signal,
            );
            return {
              raw: infer.content,
              servedModel: infer.served_model,
              lengthLimited: infer.finish_reason === "length" ||
                (!infer.finish_reason && infer.completion_tokens >= COPY_TOKEN_LIMIT),
              inferMs: infer.duration_ms,
              promptTokens: infer.prompt_tokens,
              completionTokens: infer.completion_tokens,
            };
          } catch {
            return {
              raw: "",
              lengthLimited: false,
              inferMs: roundMs(performance.now() - iStart),
              promptTokens: 0,
              completionTokens: 0,
            };
          }
        })();
        inferPromises.set(agt.agent_index, p);
      }
    };

    try {
      // ── Phase 1: Parallel Vision Scrape + Warm Parent MicroVM Boot & Seed ──
      const scrapePromise: Promise<{ scrape: ScrapeSummary | null; ms: number | null }> =
        !isFork16 && run.normalized_url
          ? (async () => {
              const sStart = performance.now();
              try {
                const { captures, ...scraped } = await this.#b3iq.visionScrape(run.normalized_url!, signal);
                signal.throwIfAborted();
                if (captures?.length) {
                  this.#db.savePhotos(run.id, captures.map(c=>c.bytes));
                  scraped.photos = captures.map(c=>c.photo);
                }
                return { scrape: scraped, ms: roundMs(performance.now() - sStart) };
              } catch (err) {
                const ms = roundMs(performance.now() - sStart);
                return {
                  scrape: {
                    url: run.normalized_url!,
                    final_url: run.normalized_url!,
                    status_code: 0,
                    title: null,
                    tier: "fallback",
                    latency_ms: ms,
                    excerpt: "",
                    key_points: [],
                    error: err instanceof Error ? err.message : String(err),
                  },
                  ms,
                };
              }
            })()
          : Promise.resolve({ scrape: run.scrape, ms: null });

      const boot = this.#b3iq.createSandbox(
        {
          template: this.#config.sandboxTemplate,
          vcpu: this.#config.sandboxVcpu,
          memory_mib: this.#config.sandboxMemoryMib,
          timeout_s: this.#config.sandboxTimeoutS,
          forkable: true,
          egress: { mode: "deny" },
          metadata: { ...metadataBase, role: "parent" },
        },
        signal,
      ).then((booted) => {
        registerCreated([booted.sandbox]);
        return booted;
      });

      const parentPromise = boot.then(async (booted) => {
        signal.throwIfAborted();
        const seedStart = performance.now();
        const seedOps: Promise<void>[] = [
          this.#b3iq.writeFile(booted.sandbox.id, "/workspace/verify_site.py", VERIFY_SCRIPT_PY, signal),
        ];
        if (mutationSourceSpec) {
          seedOps.push(
            this.#b3iq.writeFile(
              booted.sandbox.id,
              "/workspace/winner_spec.json",
              JSON.stringify(mutationSourceSpec),
              signal,
            ),
          );
        }
        await join(seedOps);
        return {
          parentSandbox: booted.sandbox,
          bootMs: booted.duration_ms,
          seedMs: roundMs(performance.now() - seedStart),
        };
      });

      // Start model calls as soon as the brief and VM exist. The verifier
      // and winner seed files only need to be ready at fork time.
      const inference = Promise.all([scrapePromise, boot]).then(([result]) => {
        signal.throwIfAborted();
        if (result.scrape) briefCtx.scrape = result.scrape;
        startInference();
        this.#emit(run.id, "inference_started", { count: inferPromises.size });
      });
      const [scrapeRes, parentRes] = await Promise.all([scrapePromise, parentPromise, inference])
        .catch(async (error) => {
          cancel(error);
          await Promise.allSettled([scrapePromise, parentPromise, inference]);
          throw error;
        });
      signal.throwIfAborted();

      if (scrapeRes.scrape) {
        this.#db.updateRun(run.id, {
          scrape: scrapeRes.scrape,
          scrape_ms: scrapeRes.ms,
        });
        this.#emit(run.id, "scrape_done", {
          scrape: scrapeRes.scrape,
          scrape_ms: scrapeRes.ms,
        });
      }

      const executionMode: ExecutionMode = this.#config.demoMode ? "demo" : "cow_fork";

      this.#db.updateRun(run.id, {
        status: "running",
        execution_mode: executionMode,
        parent_sandbox_id: parentRes.parentSandbox.id,
        boot_ms: parentRes.bootMs,
        seed_ms: parentRes.seedMs,
        vms_spawned: createdSandboxIds.size,
      });

      this.#emit(run.id, "parent_booted", {
        parent_sandbox_id: parentRes.parentSandbox.id,
        boot_ms: parentRes.bootMs,
        seed_ms: parentRes.seedMs,
        active_vms: this.activeSandboxCount,
      });

      // Reserve capacity for complete waves, recycle individual verified VMs.
      const headlines = new Set<string>();
      const waveSizes = planWaveSizes(run.agents.length);
      const waveSlices: Array<{ waveIndex: number; agents: AgentDesignRecord[] }> = [];
      let cursor = 0;
      waveSizes.forEach((size, waveIndex) => {
        waveSlices.push({
          waveIndex,
          agents: run.agents.slice(cursor, cursor + size),
        });
        cursor += size;
      });

      const forkBatches: ForkBatchTelemetry[] = new Array(waveSlices.length);
      let completedCount = 0;
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let firstForkMs: number | null = null;
      let cumulativeForkMs = 0;

      await join(
        waveSlices.map(async ({ waveIndex, agents: waveAgents }) => {
          let reserved = waveAgents.length;
          await this.#vms.acquire(signal, reserved);
          let waveChildIds: string[] = [];
          try {
            const forked = await this.#forkWaveWithRetry(
              parentRes.parentSandbox.id,
              waveAgents.length,
              { ...metadataBase, role: `wave-${waveIndex}` },
              signal,
              registerCreated,
            );

            waveChildIds = forked.sandboxes.map((s) => s.id);
            signal.throwIfAborted();
            if (firstForkMs === null) firstForkMs = forked.duration_ms;
            cumulativeForkMs = roundMs(cumulativeForkMs + forked.duration_ms);

            const batchTelemetry: ForkBatchTelemetry = {
              batch_index: waveIndex,
              count: forked.sandboxes.length,
              duration_ms: forked.duration_ms,
              server_timing: forked.server_timing,
              sandbox_ids: waveChildIds,
            };
            forkBatches[waveIndex] = batchTelemetry;

            this.#db.transaction(() => {
              waveAgents.forEach((agt, localIdx) => {
                agt.sandbox_id = forked.sandboxes[localIdx]?.id ?? null;
                agt.status = "designing";
                agt.started_at = new Date().toISOString();
                this.#db.updateAgent(agt.id, {
                  sandbox_id: agt.sandbox_id,
                  status: "designing",
                  started_at: agt.started_at,
                });
              });

              this.#db.updateRun(run.id, {
                fork_ms: firstForkMs,
                fork_batches: forkBatches.filter(Boolean),
                vms_spawned: createdSandboxIds.size,
              });
            });

            this.#emit(run.id, "fork_wave", {
              wave_index: waveIndex,
              total_waves: waveSlices.length,
              batch: batchTelemetry,
              fork_ms: firstForkMs,
              vms_spawned: createdSandboxIds.size,
              active_vms: this.activeSandboxCount,
              sandbox_map: waveAgents.map((a) => ({
                agent_index: a.agent_index,
                sandbox_id: a.sandbox_id,
              })),
            });

            // Process all agents in this wave concurrently inside their own isolated microVMs
            await join(
              waveAgents.map(async (agt) => {
                const agentStart = performance.now();
                const direction = findArtDirection(agt.direction_id);
                const inferRes = await inferPromises.get(agt.agent_index)!;
                signal.throwIfAborted();

                totalPromptTokens += inferRes.promptTokens;
                totalCompletionTokens += inferRes.completionTokens;

                const spec = parseAndSanitizeSpec(
                  inferRes.raw,
                  direction,
                  briefCtx,
                  agt.mutation_label,
                  inferRes.lengthLimited,
                );
                if (inferRes.servedModel) spec.served_model = inferRes.servedModel;
                varyHeadline(spec, headlines, briefCtx, direction);
                if (briefCtx.scrape?.photos?.length && spec.art?.image !== "none" && spec.art?.image !== "graphic") {
                  const catalog = copyBrief(briefCtx).catalog;
                  const candidate = choosePhoto(briefCtx.scrape.photos, run.id, agt.agent_index, spec.art?.image === "photo",
                    agt.agent_index === 0 ? mutationSourceSpec?.site_photo?.slot : undefined);
                  if (candidate) {
                    const label = categoryIn(candidate.alt, catalog);
                    const title = categoryIn(spec.headline, catalog);
                    // Do not illustrate a different category just to fill a slot.
                    const matches = label && categoryIn(spec.headline,[label]);
                    if (!catalog.length || !title || matches || spec.art?.image === "photo") spec.site_photo = candidate;
                  }
                }
                const compiled = compileDesignHtml(spec, direction);

                agt.status = "verifying";
                this.#db.updateAgent(agt.id, { status: "verifying", infer_ms: inferRes.inferMs });
                this.#emit(run.id, "agent_state", {
                  agent_index: agt.agent_index,
                  status: "verifying",
                  sandbox_id: agt.sandbox_id,
                  infer_ms: inferRes.inferMs,
                });

                let execMs = 0;
                // Preserve compiler measurements on every path. A failed
                // check must never replace the hash of the actual download.
                const verifiedBytes = compiled.byte_size;
                const verifiedSvgs = compiled.svg_count;
                const verifiedBrokenImgs = compiled.broken_img_count;
                const verifiedSha = compiled.local_sha256;
                spec.html_check = "unconfirmed";

                if (agt.sandbox_id) {
                  const execStart = performance.now();
                  try {
                    await this.#b3iq.writeFile(
                      agt.sandbox_id,
                      "/workspace/site.html",
                      compiled.html,
                      signal,
                    );
                    const execRes = await this.#b3iq.execCommand(
                      agt.sandbox_id,
                      ["python3", "/workspace/verify_site.py", "/workspace/site.html"],
                      { cwd: "/workspace", timeoutMs: this.#config.execTimeoutMs, signal },
                    );
                    execMs = roundMs(performance.now() - execStart);
                    const parsedOut = safeParseVerifyStdout(execRes.stdout);
                    if (execRes.exit_code === 0 && !execRes.timed_out && parsedOut?.ok &&
                        parsedOut.bytes === verifiedBytes && parsedOut.sha256 === verifiedSha &&
                        parsedOut.svg_count === verifiedSvgs && parsedOut.broken_img_count === verifiedBrokenImgs) {
                      spec.html_check = "matched";
                    }
                  } catch {
                    execMs = roundMs(performance.now() - execStart);
                  }
                }

                signal.throwIfAborted();
                const totalMs = roundMs(Math.max(inferRes.inferMs + execMs, performance.now() - agentStart));
                const score = scoreCompiledDesign(spec, {
                  svgCount: verifiedSvgs,
                  brokenImgCount: verifiedBrokenImgs,
                  byteSize: verifiedBytes,
                  inferMs: inferRes.inferMs,
                  execMs,
                  directionIndex: agt.agent_index,
                }, briefCtx);

                agt.status = "ready";
                agt.infer_ms = inferRes.inferMs;
                agt.exec_ms = execMs;
                agt.total_ms = totalMs;
                agt.prompt_tokens = inferRes.promptTokens;
                agt.completion_tokens = inferRes.completionTokens;
                agt.spec = spec;
                agt.html = compiled.html;
                agt.byte_size = verifiedBytes;
                agt.svg_count = verifiedSvgs;
                agt.broken_img_count = verifiedBrokenImgs;
                agt.sha256 = verifiedSha;
                agt.score = score;
                agt.finished_at = new Date().toISOString();

                completedCount += 1;

                this.#db.transaction(() => {
                  this.#db.updateAgent(agt.id, {
                    status: "ready",
                    infer_ms: inferRes.inferMs,
                    exec_ms: execMs,
                    total_ms: totalMs,
                    prompt_tokens: inferRes.promptTokens,
                    completion_tokens: inferRes.completionTokens,
                    spec,
                    html: compiled.html,
                    byte_size: verifiedBytes,
                    svg_count: verifiedSvgs,
                    broken_img_count: verifiedBrokenImgs,
                    sha256: verifiedSha,
                    score,
                    finished_at: agt.finished_at,
                  });

                  this.#db.updateRun(run.id, { completed_count: completedCount });
                });

                this.#emit(run.id, "agent_done", {
                  agent: { ...agt },
                  completed_count: completedCount,
                  target_count: run.target_count,
                  elapsed_ms: roundMs(performance.now() - startedAt),
                });

                // One slow model must not keep its siblings' VMs alive. Only
                // reuse a slot after its delete succeeds.
                if (agt.sandbox_id) {
                  await destroySandboxes([agt.sandbox_id]);
                  if (cleanedSandboxIds.has(agt.sandbox_id)) {
                    reserved -= 1;
                    this.#vms.release();
                  }
                }
              }),
            );
          } catch (error) {
            cancel(error);
            throw error;
          } finally {
            try {
              if (waveChildIds.length) {
                await destroySandboxes(waveChildIds);
                this.#db.updateRun(run.id, { vms_cleaned: cleanedSandboxIds.size });
                this.#emit(run.id, "wave_released", {
                  wave_index: waveIndex,
                  released: waveChildIds.filter(id => cleanedSandboxIds.has(id)).length,
                  count: waveChildIds.length,
                  vms_cleaned: cleanedSandboxIds.size,
                });
              }
            } finally {
              this.#vms.release(reserved);
            }
          }
        }),
      );

      // ── Phase 4: Rank Top 3 Picks + Tear Down Parent VM + Finalize Telemetry ──
      const copyPriority = (agent: AgentDesignRecord) => {
        if (agent.spec?.html_check !== "matched" || agent.spec.headline_source !== "response") return 0;
        return agent.spec.copy_truncated ? 1 : 2;
      };
      const ranked = [...run.agents]
        .filter((a) => a.status === "ready")
        .sort((a, b) => copyPriority(b) - copyPriority(a) || (b.score ?? 0) - (a.score ?? 0));

      const topPickIndices: number[] = [];
      this.#db.transaction(() => {
        ranked.forEach((agt, rankIdx) => {
          const rank = rankIdx + 1;
          const isTop = rank <= 3;
          agt.rank = rank;
          agt.is_top_pick = isTop;
          if (isTop) topPickIndices.push(agt.agent_index);
          this.#db.updateAgent(agt.id, { rank, is_top_pick: isTop });
        });
      });

      await destroySandboxes([...createdSandboxIds]);

      const totalMs = roundMs(performance.now() - startedAt);
      const avgWaveForkMs = forkBatches.length ? roundMs(cumulativeForkMs / forkBatches.length) : firstForkMs;
      const costUsd = estimateRunCostUsd({
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        vmSeconds: totalVmSeconds,
        usedVisionScrape: Boolean(scrapeRes.scrape && scrapeRes.scrape.status_code > 0),
      });

      this.#db.updateRun(run.id, {
        status: "completed",
        fork_ms: avgWaveForkMs,
        fork_batches: forkBatches,
        total_ms: totalMs,
        cleanup_ms: totalCleanupMs,
        vms_spawned: createdSandboxIds.size,
        vms_cleaned: cleanedSandboxIds.size,
        prompt_tokens: totalPromptTokens,
        completion_tokens: totalCompletionTokens,
        cost_usd: costUsd,
        completed_count: completedCount,
        top_pick_indices: topPickIndices,
        finished_at: new Date().toISOString(),
      });

      const finalRun = this.#db.getRun(run.id) ?? run;
      this.#emit(run.id, "run_done", {
        run: finalRun,
        active_vms: this.activeSandboxCount,
      });
      return finalRun;
    } catch (error) {
      cancel(error);
      await Promise.allSettled(inferPromises.values());
      throw error;
    } finally {
      // Retry any failed deletes and drain children created by late forks.
      const remaining = [...createdSandboxIds].filter((id) => !cleanedSandboxIds.has(id));
      if (remaining.length > 0) {
        await destroySandboxes(remaining);
        this.#db.updateRun(run.id, {
          vms_spawned: createdSandboxIds.size,
          vms_cleaned: cleanedSandboxIds.size,
          cleanup_ms: totalCleanupMs,
        });
      }
    }
  }
}

function safeParseVerifyStdout(stdout: string): {
  ok: boolean;
  bytes: number;
  svg_count: number;
  broken_img_count: number;
  sha256: string;
} | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  const lastLine = trimmed.split(/\r?\n/).pop() ?? trimmed;
  try {
    const parsed = JSON.parse(lastLine) as Record<string, unknown>;
    if (typeof parsed.bytes === "number" && typeof parsed.sha256 === "string" &&
        typeof parsed.svg_count === "number" && typeof parsed.broken_img_count === "number") {
      return {
        ok: parsed.ok === true,
        bytes: parsed.bytes,
        svg_count: parsed.svg_count,
        broken_img_count: parsed.broken_img_count,
        sha256: parsed.sha256,
      };
    }
  } catch {
    return null;
  }
  return null;
}
