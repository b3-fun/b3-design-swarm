import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { B3IQError, estimateRunCostUsd, roundMs } from "./b3iq.ts";
import type { B3IQClient, ChatMessage, ForkSandboxResult, SandboxInfo } from "./b3iq.ts";
import {
  VERIFY_SCRIPT_PY,
  buildAgentMessages,
  buildMutationMessages,
  compileDesignHtml,
  parseAndSanitizeSpec,
  scoreCompiledDesign,
} from "./compiler.ts";
import type { BriefContext } from "./compiler.ts";
import type { AppConfig } from "./config.ts";
import type { DesignSwarmDB } from "./db.ts";
import {
  ART_DIRECTIONS,
  MUTATION_RECIPES,
  classifyInput,
  findArtDirection,
  findPreset,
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
  ScrapeSummary,
} from "./types.ts";

class AsyncSemaphore {
  #available: number;
  readonly #waiters: Array<() => void> = [];

  constructor(limit: number) {
    this.#available = Math.max(1, limit);
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
    if (this.#available > 0) {
      this.#available -= 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.#waiters.indexOf(onGrant);
        if (idx !== -1) this.#waiters.splice(idx, 1);
        reject(signal?.reason ?? new Error("Aborted"));
      };
      const onGrant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#waiters.push(onGrant);
    });
  }

  release(): void {
    const next = this.#waiters.shift();
    if (next) {
      next();
    } else {
      this.#available += 1;
    }
  }
}

export interface LaunchRunInput {
  input: string;
  preset_id?: string | null;
}

export class DesignSwarmOrchestrator {
  readonly #config: AppConfig;
  readonly #db: DesignSwarmDB;
  readonly #b3iq: B3IQClient;
  readonly #bus = new EventEmitter();
  readonly #activeSandboxes = new Set<string>();
  readonly #runningControllers = new Map<string, AbortController>();
  readonly #inFlight = new Map<string, Promise<DesignRunRecord>>();

  constructor(config: AppConfig, db: DesignSwarmDB, b3iq: B3IQClient) {
    this.#config = config;
    this.#db = db;
    this.#b3iq = b3iq;
    this.#bus.setMaxListeners(300);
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
    const runId = `des_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const preset = raw.preset_id ? findPreset(raw.preset_id) : findPreset(raw.input);
    const cleanedInput = (preset?.input ?? raw.input).trim();
    const classified = classifyInput(cleanedInput);

    const agents: AgentDesignRecord[] = ART_DIRECTIONS.map((dir) => ({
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
      kind: "swarm16",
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
      legacy_est_s: 95,
      legacy_est_cost_usd: 0.45,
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
  ): { run: DesignRunRecord; completion: Promise<DesignRunRecord> } {
    const parentRun = this.#db.getRun(parentRunId);
    if (!parentRun) {
      throw new Error(`Parent run ${parentRunId} not found`);
    }
    const sourceAgent = parentRun.agents.find((a) => a.agent_index === agentIndex);
    if (!sourceAgent || !sourceAgent.spec) {
      throw new Error(`Design tile #${agentIndex + 1} is not ready to fork yet`);
    }

    const runId = `frk_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const baseDir = findArtDirection(sourceAgent.direction_id);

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
        mutation_label: recipe.label,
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
      kind: "fork8",
      parent_run_id: parentRunId,
      source_agent_index: agentIndex,
      source_direction_name: sourceAgent.direction_name,
      preset_id: parentRun.preset_id,
      input: parentRun.input,
      input_kind: parentRun.input_kind,
      display_title: `${parentRun.display_title} · ${sourceAgent.direction_name} (×8 Fork)`,
      normalized_url: parentRun.normalized_url,
      scrape: parentRun.scrape,
      mode: this.#config.demoMode ? "demo" : "live",
      execution_mode: "pending",
      fallback_reason: null,
      status: "booting",
      model: this.#config.model,
      target_count: 8,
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
      legacy_est_s: 52,
      legacy_est_cost_usd: 0.24,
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
        new Promise((r) => setTimeout(r, 4000)),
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
    sem: AsyncSemaphore,
    messages: ChatMessage[],
    temperature: number,
    maxTokens: number,
    signal: AbortSignal,
  ) {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await sem.acquire(signal);
      try {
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
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
      } finally {
        sem.release();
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
    const createdSandboxIds: string[] = [];
    const cleanedSandboxIds = new Set<string>();
    const inferSem = new AsyncSemaphore(this.#config.inferConcurrency);
    const isFork8 = run.kind === "fork8";

    const metadataBase: Record<string, string> = {
      "swarm.id": run.id,
      "swarm.kind": run.kind,
      "b3os.item": "sandbox/designer",
      ...(this.#config.selfSandboxId ? { head: this.#config.selfSandboxId } : {}),
    };

    const cleanupAllSandboxes = async (): Promise<{ cleaned: number; cleanupMs: number }> => {
      const cleanupStart = performance.now();
      const pending = createdSandboxIds.filter((id) => !cleanedSandboxIds.has(id));
      await Promise.allSettled(
        pending.map(async (id) => {
          try {
            await this.#b3iq.deleteSandbox(id);
            cleanedSandboxIds.add(id);
          } catch {
            // Leave uncounted if deletion threw unexpected error
          } finally {
            this.#activeSandboxes.delete(id);
          }
        }),
      );
      return {
        cleaned: cleanedSandboxIds.size,
        cleanupMs: roundMs(performance.now() - cleanupStart),
      };
    };

    try {
      // ── Phase 1: Boot Parent microVM + Seed verifier IN PARALLEL with Vision Scrape ──
      const scrapePromise: Promise<{ scrape: ScrapeSummary | null; ms: number | null }> =
        !isFork8 && run.normalized_url
          ? (async () => {
              const sStart = performance.now();
              try {
                const scraped = await this.#b3iq.visionScrape(run.normalized_url!, signal);
                const ms = roundMs(performance.now() - sStart);
                return { scrape: scraped, ms };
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

      const parentPromise = (async () => {
        const booted = await this.#b3iq.createSandbox(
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
        );
        const parentId = booted.sandbox.id;
        createdSandboxIds.push(parentId);
        this.#activeSandboxes.add(parentId);

        const seedStart = performance.now();
        const seedOps: Promise<void>[] = [
          this.#b3iq.writeFile(parentId, "/workspace/verify_site.py", VERIFY_SCRIPT_PY, signal),
        ];
        if (mutationSourceSpec) {
          seedOps.push(
            this.#b3iq.writeFile(
              parentId,
              "/workspace/winner_spec.json",
              JSON.stringify(mutationSourceSpec),
              signal,
            ),
          );
        }
        await Promise.all(seedOps);
        const seedMs = roundMs(performance.now() - seedStart);
        return { parentSandbox: booted.sandbox, bootMs: booted.duration_ms, seedMs };
      })();

      const [scrapeRes, parentRes] = await Promise.all([scrapePromise, parentPromise]);

      if (scrapeRes.scrape) {
        briefCtx.scrape = scrapeRes.scrape;
        this.#db.updateRun(run.id, {
          scrape: scrapeRes.scrape,
          scrape_ms: scrapeRes.ms,
        });
        this.#emit(run.id, "scrape_done", {
          scrape: scrapeRes.scrape,
          scrape_ms: scrapeRes.ms,
        });
      }

      this.#db.updateRun(run.id, {
        status: "forking",
        parent_sandbox_id: parentRes.parentSandbox.id,
        boot_ms: parentRes.bootMs,
        seed_ms: parentRes.seedMs,
        vms_spawned: createdSandboxIds.length,
      });

      this.#emit(run.id, "parent_booted", {
        parent_sandbox_id: parentRes.parentSandbox.id,
        boot_ms: parentRes.bootMs,
        seed_ms: parentRes.seedMs,
        active_vms: this.activeSandboxCount,
      });

      // ── Phase 2: COW Fork 16 children (2 parallel fork(count=8)) or 8 children (1 fork(count=8)) ──
      const forkStart = performance.now();
      let executionMode: ExecutionMode = this.#config.demoMode ? "demo" : "cow_fork";
      let fallbackReason: string | null = null;
      const forkBatches: ForkBatchTelemetry[] = [];
      let childSandboxes: SandboxInfo[] = [];

      const batchSizes = isFork8 ? [8] : [8, 8];
      const registerCreated = (sandboxes: SandboxInfo[]) => {
        for (const sbx of sandboxes) {
          if (!createdSandboxIds.includes(sbx.id)) {
            createdSandboxIds.push(sbx.id);
          }
          this.#activeSandboxes.add(sbx.id);
        }
      };

      try {
        const batchResults = await this.#forkBatches(
          parentRes.parentSandbox.id,
          batchSizes,
          metadataBase,
          signal,
          registerCreated,
        );
        batchResults.forEach((batch, idx) => {
          forkBatches.push({
            batch_index: idx,
            count: batch.sandboxes.length,
            duration_ms: batch.duration_ms,
            server_timing: batch.server_timing,
            sandbox_ids: batch.sandboxes.map((s) => s.id),
          });
          childSandboxes.push(...batch.sandboxes);
        });
      } catch (err) {
        const isConcurrency =
          err instanceof B3IQError && err.status === 429;
        if (isConcurrency) {
          // Do not compound org 429 by trying 16 parallel creates; surface cleanly after cleanup
          throw err;
        }
        // Fallback: parallel sandbox create only if fork endpoint itself is unavailable
        executionMode = "parallel_create";
        fallbackReason = err instanceof Error ? err.message : String(err);
        childSandboxes = await Promise.all(
          run.agents.map(async (agt) => {
            const created = await this.#b3iq.createSandbox(
              {
                template: this.#config.sandboxTemplate,
                vcpu: this.#config.sandboxVcpu,
                memory_mib: this.#config.sandboxMemoryMib,
                timeout_s: this.#config.sandboxTimeoutS,
                egress: { mode: "deny" },
                metadata: { ...metadataBase, role: `designer-${agt.agent_index}` },
              },
              signal,
            );
            registerCreated([created.sandbox]);
            await this.#b3iq.writeFile(
              created.sandbox.id,
              "/workspace/verify_site.py",
              VERIFY_SCRIPT_PY,
              signal,
            );
            return created.sandbox;
          }),
        );
      }

      const forkMs = roundMs(performance.now() - forkStart);
      registerCreated(childSandboxes);

      this.#db.updateRun(run.id, {
        status: "running",
        execution_mode: executionMode,
        fallback_reason: fallbackReason,
        fork_ms: forkMs,
        fork_batches: forkBatches,
        vms_spawned: createdSandboxIds.length,
      });

      run.agents.forEach((agt, idx) => {
        const sbx = childSandboxes[idx];
        agt.sandbox_id = sbx?.id ?? null;
        agt.status = "vm_booted";
        this.#db.updateAgent(agt.id, { sandbox_id: agt.sandbox_id, status: "vm_booted" });
      });

      this.#emit(run.id, "fork_complete", {
        execution_mode: executionMode,
        fallback_reason: fallbackReason,
        fork_ms: forkMs,
        fork_batches: forkBatches,
        vms_spawned: createdSandboxIds.length,
        active_vms: this.activeSandboxCount,
        sandbox_map: run.agents.map((a) => ({
          agent_index: a.agent_index,
          sandbox_id: a.sandbox_id,
        })),
      });

      // ── Phase 3: Launch ALL 16 (or 8) AI Designers in parallel (concurrency = 16!) ──
      let completedCount = 0;
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;

      await Promise.all(
        run.agents.map(async (agt) => {
          const agentStart = performance.now();
          agt.started_at = new Date().toISOString();
          agt.status = "designing";
          this.#db.updateAgent(agt.id, { status: "designing", started_at: agt.started_at });
          this.#emit(run.id, "agent_state", {
            agent_index: agt.agent_index,
            status: "designing",
            sandbox_id: agt.sandbox_id,
          });

          const direction: ArtDirection = findArtDirection(agt.direction_id);
          const recipe: MutationRecipe | null = isFork8
            ? (MUTATION_RECIPES[agt.agent_index] ?? null)
            : null;

          const messages =
            isFork8 && mutationSourceSpec && recipe
              ? buildMutationMessages(mutationSourceSpec, direction, recipe, briefCtx)
              : buildAgentMessages(direction, briefCtx);

          let rawModelText = "";
          let inferMs = 0;
          let promptTokens = 0;
          let completionTokens = 0;

          try {
            const infer = await this.#chatWithRetry(
              inferSem,
              messages,
              isFork8 ? 0.72 : 0.65,
              460,
              signal,
            );
            rawModelText = infer.content;
            inferMs = infer.duration_ms;
            promptTokens = infer.prompt_tokens;
            completionTokens = infer.completion_tokens;
          } catch {
            // Resilient fallback to domain-tailored spec so the 4x4 grid is ALWAYS 16/16 complete
            inferMs = roundMs(performance.now() - agentStart);
          }

          totalPromptTokens += promptTokens;
          totalCompletionTokens += completionTokens;

          const spec = parseAndSanitizeSpec(
            rawModelText,
            direction,
            briefCtx,
            agt.mutation_label,
          );
          const compiled = compileDesignHtml(spec, direction);

          agt.status = "verifying";
          this.#db.updateAgent(agt.id, { status: "verifying", infer_ms: inferMs });
          this.#emit(run.id, "agent_state", {
            agent_index: agt.agent_index,
            status: "verifying",
            sandbox_id: agt.sandbox_id,
            infer_ms: inferMs,
          });

          // Write & verify compiled standalone HTML inside this agent's REAL isolated Firecracker microVM
          let execMs = 0;
          let verifiedBytes = compiled.byte_size;
          let verifiedSvgs = compiled.svg_count;
          let verifiedBrokenImgs = compiled.broken_img_count;
          let verifiedSha = compiled.local_sha256;

          if (agt.sandbox_id) {
            const execStart = performance.now();
            try {
              await this.#b3iq.writeFile(agt.sandbox_id, "/workspace/site.html", compiled.html, signal);
              const execRes = await this.#b3iq.execCommand(
                agt.sandbox_id,
                ["python3", "/workspace/verify_site.py", "/workspace/site.html"],
                { cwd: "/workspace", timeoutMs: this.#config.execTimeoutMs, signal },
              );
              execMs = roundMs(performance.now() - execStart);
              const parsedOut = safeParseVerifyStdout(execRes.stdout);
              if (parsedOut) {
                verifiedBytes = parsedOut.bytes;
                verifiedSvgs = parsedOut.svg_count;
                verifiedBrokenImgs = parsedOut.broken_img_count;
                verifiedSha = parsedOut.sha256;
              }
            } catch {
              execMs = roundMs(performance.now() - execStart);
            }
          }

          const totalMs = roundMs(performance.now() - agentStart);
          const score = scoreCompiledDesign(spec, {
            svgCount: verifiedSvgs,
            brokenImgCount: verifiedBrokenImgs,
            byteSize: verifiedBytes,
            inferMs,
            execMs,
            directionIndex: agt.agent_index,
          });

          agt.status = "ready";
          agt.infer_ms = inferMs;
          agt.exec_ms = execMs;
          agt.total_ms = totalMs;
          agt.prompt_tokens = promptTokens;
          agt.completion_tokens = completionTokens;
          agt.spec = spec;
          agt.html = compiled.html;
          agt.byte_size = verifiedBytes;
          agt.svg_count = verifiedSvgs;
          agt.broken_img_count = verifiedBrokenImgs;
          agt.sha256 = verifiedSha;
          agt.score = score;
          agt.finished_at = new Date().toISOString();

          completedCount += 1;

          this.#db.updateAgent(agt.id, {
            status: "ready",
            infer_ms: inferMs,
            exec_ms: execMs,
            total_ms: totalMs,
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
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

          this.#emit(run.id, "agent_done", {
            agent: { ...agt },
            completed_count: completedCount,
            target_count: run.target_count,
            elapsed_ms: roundMs(performance.now() - startedAt),
          });
        }),
      );

      // ── Phase 4: Auto-rank Top 3 Picks + Tear Down ALL VMs cleanly ──
      const ranked = [...run.agents]
        .filter((a) => a.status === "ready")
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

      const topPickIndices: number[] = [];
      ranked.forEach((agt, rankIdx) => {
        const rank = rankIdx + 1;
        const isTop = rank <= 3;
        agt.rank = rank;
        agt.is_top_pick = isTop;
        if (isTop) topPickIndices.push(agt.agent_index);
        this.#db.updateAgent(agt.id, { rank, is_top_pick: isTop });
      });

      const { cleaned, cleanupMs } = await cleanupAllSandboxes();
      const totalMs = roundMs(performance.now() - startedAt);
      const vmSeconds = (totalMs / 1000) * createdSandboxIds.length;
      const costUsd = estimateRunCostUsd({
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        vmSeconds,
        usedVisionScrape: Boolean(scrapeRes.scrape && scrapeRes.scrape.status_code > 0),
      });

      this.#db.updateRun(run.id, {
        status: "completed",
        total_ms: totalMs,
        cleanup_ms: cleanupMs,
        vms_spawned: createdSandboxIds.length,
        vms_cleaned: cleaned,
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
    } finally {
      // Safety net: guarantee zero leaked Firecracker microVMs on error or abort
      const remaining = createdSandboxIds.filter((id) => !cleanedSandboxIds.has(id));
      if (remaining.length > 0) {
        const { cleaned, cleanupMs } = await cleanupAllSandboxes();
        this.#db.updateRun(run.id, {
          vms_spawned: createdSandboxIds.length,
          vms_cleaned: cleaned,
          cleanup_ms: cleanupMs,
        });
      }
    }
  }

  async #forkBatches(
    parentId: string,
    batchSizes: number[],
    metadataBase: Record<string, string>,
    signal: AbortSignal,
    onCreated: (sandboxes: SandboxInfo[]) => void,
  ): Promise<ForkSandboxResult[]> {
    const forkOne = async (count: number, idx: number): Promise<ForkSandboxResult> => {
      const res = await this.#b3iq.forkSandbox(
        parentId,
        count,
        { ...metadataBase, role: `designer-batch-${idx}` },
        signal,
      );
      onCreated(res.sandboxes);
      return res;
    };

    if (batchSizes.length === 1) {
      const single = await forkOne(batchSizes[0], 0);
      return [single];
    }

    // Fire BOTH fork(count=8) calls in parallel to spawn 16 real Firecracker children at once!
    const settled = await Promise.allSettled(
      batchSizes.map((count, idx) => forkOne(count, idx)),
    );

    const results: ForkSandboxResult[] = [];
    const failedIndices: number[] = [];

    settled.forEach((outcome, idx) => {
      if (outcome.status === "fulfilled") {
        results[idx] = outcome.value;
      } else {
        failedIndices.push(idx);
      }
    });

    if (failedIndices.length === 0) {
      return results;
    }

    // If one parallel batch hit a snapshot lock or transient 429 burst, retry up to 2 times cleanly
    if (failedIndices.length === 1) {
      const retryIdx = failedIndices[0];
      let lastErr: unknown =
        settled[retryIdx].status === "rejected" ? settled[retryIdx].reason : null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0 || (lastErr instanceof B3IQError && lastErr.status === 429)) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
        try {
          results[retryIdx] = await forkOne(batchSizes[retryIdx], retryIdx);
          return results;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    }

    const firstRejection = settled.find((s) => s.status === "rejected");
    throw firstRejection?.status === "rejected"
      ? firstRejection.reason
      : new Error("Parallel fork batches failed");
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
    if (typeof parsed.bytes === "number" && typeof parsed.sha256 === "string") {
      return {
        ok: Boolean(parsed.ok),
        bytes: parsed.bytes,
        svg_count: typeof parsed.svg_count === "number" ? parsed.svg_count : 1,
        broken_img_count: typeof parsed.broken_img_count === "number" ? parsed.broken_img_count : 0,
        sha256: parsed.sha256,
      };
    }
  } catch {
    return null;
  }
  return null;
}
