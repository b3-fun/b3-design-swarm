import fs from "node:fs";
import { sitePhotoPath } from "./sitePhotos.ts";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type {
  AgentDesignRecord,
  AgentStatus,
  DesignRunRecord,
  DesignRunSummary,
  DesignSpec,
  ExecutionMode,
  ForkBatchTelemetry,
  RunKind,
  RunMode,
  RunStatus,
  ScrapeSummary,
} from "./types.ts";

export class DesignSwarmDB {
  readonly dbPath: string;
  readonly #db: DatabaseSync;
  readonly #updates = new Map<string, StatementSync>();
  #closed = false;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec("PRAGMA synchronous = NORMAL;");
    this.#db.exec("PRAGMA foreign_keys = ON;");
    this.#db.exec("PRAGMA busy_timeout = 5000;");
    this.#migrate();
  }

  #migrate(): void {
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'swarm16',
        parent_run_id TEXT,
        source_agent_index INTEGER,
        source_direction_name TEXT,
        preset_id TEXT,
        input TEXT NOT NULL,
        input_kind TEXT NOT NULL,
        display_title TEXT NOT NULL,
        normalized_url TEXT,
        scrape_json TEXT,
        mode TEXT NOT NULL DEFAULT 'live',
        execution_mode TEXT NOT NULL DEFAULT 'pending',
        fallback_reason TEXT,
        status TEXT NOT NULL,
        model TEXT NOT NULL,
        target_count INTEGER NOT NULL,
        parent_sandbox_id TEXT,
        boot_ms REAL,
        seed_ms REAL,
        scrape_ms REAL,
        fork_ms REAL,
        fork_batches_json TEXT NOT NULL DEFAULT '[]',
        total_ms REAL,
        cleanup_ms REAL,
        vms_spawned INTEGER NOT NULL DEFAULT 0,
        vms_cleaned INTEGER NOT NULL DEFAULT 0,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        legacy_est_s REAL NOT NULL DEFAULT 95,
        legacy_est_cost_usd REAL NOT NULL DEFAULT 0.45,
        completed_count INTEGER NOT NULL DEFAULT 0,
        top_pick_indices_json TEXT NOT NULL DEFAULT '[]',
        error_message TEXT,
        created_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS site_photos (
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 5),
        data BLOB NOT NULL CHECK(length(data) <= 49152),
        PRIMARY KEY(run_id, slot)
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        agent_index INTEGER NOT NULL,
        direction_id TEXT NOT NULL,
        direction_name TEXT NOT NULL,
        direction_category TEXT NOT NULL,
        direction_tone TEXT NOT NULL,
        mutation_label TEXT,
        sandbox_id TEXT,
        status TEXT NOT NULL,
        infer_ms REAL,
        exec_ms REAL,
        total_ms REAL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        spec_json TEXT,
        html TEXT,
        byte_size INTEGER NOT NULL DEFAULT 0,
        svg_count INTEGER NOT NULL DEFAULT 0,
        broken_img_count INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT,
        score REAL,
        rank INTEGER,
        is_top_pick INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agents_run ON agents(run_id, agent_index);
    `);
  }

  ping(): boolean {
    if (this.#closed) return false;
    try {
      const row = this.#db.prepare("SELECT 1 AS ok").get() as { ok?: number } | undefined;
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }

  savePhotos(runId: string, photos: Buffer[]): void {
    const stmt = this.#db.prepare("INSERT INTO site_photos (run_id,slot,data) VALUES (?,?,?)");
    this.transaction(() => photos.forEach((bytes, index) => stmt.run(runId, index, bytes)));
  }

  sitePhoto(file: string, runId?: string) {
    const match = sitePhotoPath(file);
    if (!match || (runId && runId !== match[1])) return null;
    const row = this.#db.prepare("SELECT data FROM site_photos WHERE run_id=? AND slot=?")
      .get(match[1], Number(match[2])) as {data: Uint8Array} | undefined;
    return row ? Buffer.from(row.data) : null;
  }

  countRuns(): number {
    const row = this.#db.prepare("SELECT COUNT(*) AS n FROM runs").get() as { n: number };
    return row.n;
  }

  markInterruptedRuns(): number {
    const now = new Date().toISOString();
    const res = this.#db
      .prepare(
        `UPDATE runs
         SET status = 'failed', error_message = COALESCE(error_message, 'Interrupted by service restart'), finished_at = ?
         WHERE status IN ('booting', 'forking', 'running')`,
      )
      .run(now);
    return Number(res.changes ?? 0);
  }

  insertRun(run: DesignRunRecord): void {
    const insertRunStmt = this.#db.prepare(`
      INSERT INTO runs (
        id, kind, parent_run_id, source_agent_index, source_direction_name, preset_id,
        input, input_kind, display_title, normalized_url, scrape_json, mode, execution_mode,
        fallback_reason, status, model, target_count, parent_sandbox_id, boot_ms, seed_ms,
        scrape_ms, fork_ms, fork_batches_json, total_ms, cleanup_ms, vms_spawned, vms_cleaned,
        prompt_tokens, completion_tokens, cost_usd, legacy_est_s, legacy_est_cost_usd,
        completed_count, top_pick_indices_json, error_message, created_at, finished_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);

    const insertAgentStmt = this.#db.prepare(`
      INSERT INTO agents (
        id, run_id, agent_index, direction_id, direction_name, direction_category, direction_tone,
        mutation_label, sandbox_id, status, infer_ms, exec_ms, total_ms, prompt_tokens,
        completion_tokens, spec_json, html, byte_size, svg_count, broken_img_count, sha256,
        score, rank, is_top_pick, error_message, started_at, finished_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?
      )
    `);

    this.transaction(() => {
      insertRunStmt.run(
        run.id,
        run.kind,
        run.parent_run_id,
        run.source_agent_index,
        run.source_direction_name,
        run.preset_id,
        run.input,
        run.input_kind,
        run.display_title,
        run.normalized_url,
        run.scrape ? JSON.stringify(run.scrape) : null,
        run.mode,
        run.execution_mode,
        run.fallback_reason,
        run.status,
        run.model,
        run.target_count,
        run.parent_sandbox_id,
        run.boot_ms,
        run.seed_ms,
        run.scrape_ms,
        run.fork_ms,
        JSON.stringify(run.fork_batches),
        run.total_ms,
        run.cleanup_ms,
        run.vms_spawned,
        run.vms_cleaned,
        run.prompt_tokens,
        run.completion_tokens,
        run.cost_usd,
        run.legacy_est_s,
        run.legacy_est_cost_usd,
        run.completed_count,
        JSON.stringify(run.top_pick_indices),
        run.error_message,
        run.created_at,
        run.finished_at,
      );

      // A fork must remain exportable even after its original run is deleted.
      if (run.parent_run_id && run.scrape?.photos?.length) {
        this.#db.prepare("INSERT INTO site_photos SELECT ?,slot,data FROM site_photos WHERE run_id=?")
          .run(run.id, run.parent_run_id);
      }

      for (const a of run.agents) {
        insertAgentStmt.run(
          a.id,
          a.run_id,
          a.agent_index,
          a.direction_id,
          a.direction_name,
          a.direction_category,
          a.direction_tone,
          a.mutation_label,
          a.sandbox_id,
          a.status,
          a.infer_ms,
          a.exec_ms,
          a.total_ms,
          a.prompt_tokens,
          a.completion_tokens,
          a.spec ? JSON.stringify(a.spec) : null,
          a.html,
          a.byte_size,
          a.svg_count,
          a.broken_img_count,
          a.sha256,
          a.score,
          a.rank,
          a.is_top_pick ? 1 : 0,
          a.error_message,
          a.started_at,
          a.finished_at,
        );
      }
    });
  }

  // Publish each related set of synchronous writes together. Callers emit
  // progress only after commit so a concurrent snapshot sees the same state.
  transaction(write: () => void): void {
    this.#db.exec("BEGIN");
    try {
      write();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #updateStatement(sql: string): StatementSync {
    let stmt = this.#updates.get(sql);
    if (!stmt) {
      // SQL only depends on patch keys, never on a run/agent ID or its HTML.
      if (this.#updates.size >= 24) this.#updates.clear();
      stmt = this.#db.prepare(sql);
      this.#updates.set(sql, stmt);
    }
    return stmt;
  }

  updateRun(
    id: string,
    patch: Partial<{
      scrape: ScrapeSummary | null;
      mode: RunMode;
      execution_mode: ExecutionMode;
      fallback_reason: string | null;
      status: RunStatus;
      parent_sandbox_id: string | null;
      boot_ms: number | null;
      seed_ms: number | null;
      scrape_ms: number | null;
      fork_ms: number | null;
      fork_batches: ForkBatchTelemetry[];
      total_ms: number | null;
      cleanup_ms: number | null;
      vms_spawned: number;
      vms_cleaned: number;
      prompt_tokens: number;
      completion_tokens: number;
      cost_usd: number;
      completed_count: number;
      top_pick_indices: number[];
      error_message: string | null;
      finished_at: string | null;
    }>,
  ): void {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if ("scrape" in patch) push("scrape_json", patch.scrape ? JSON.stringify(patch.scrape) : null);
    if ("mode" in patch && patch.mode !== undefined) push("mode", patch.mode);
    if ("execution_mode" in patch && patch.execution_mode !== undefined)
      push("execution_mode", patch.execution_mode);
    if ("fallback_reason" in patch) push("fallback_reason", patch.fallback_reason ?? null);
    if ("status" in patch && patch.status !== undefined) push("status", patch.status);
    if ("parent_sandbox_id" in patch) push("parent_sandbox_id", patch.parent_sandbox_id ?? null);
    if ("boot_ms" in patch) push("boot_ms", patch.boot_ms ?? null);
    if ("seed_ms" in patch) push("seed_ms", patch.seed_ms ?? null);
    if ("scrape_ms" in patch) push("scrape_ms", patch.scrape_ms ?? null);
    if ("fork_ms" in patch) push("fork_ms", patch.fork_ms ?? null);
    if ("fork_batches" in patch && patch.fork_batches !== undefined)
      push("fork_batches_json", JSON.stringify(patch.fork_batches));
    if ("total_ms" in patch) push("total_ms", patch.total_ms ?? null);
    if ("cleanup_ms" in patch) push("cleanup_ms", patch.cleanup_ms ?? null);
    if ("vms_spawned" in patch && patch.vms_spawned !== undefined)
      push("vms_spawned", patch.vms_spawned);
    if ("vms_cleaned" in patch && patch.vms_cleaned !== undefined)
      push("vms_cleaned", patch.vms_cleaned);
    if ("prompt_tokens" in patch && patch.prompt_tokens !== undefined)
      push("prompt_tokens", patch.prompt_tokens);
    if ("completion_tokens" in patch && patch.completion_tokens !== undefined)
      push("completion_tokens", patch.completion_tokens);
    if ("cost_usd" in patch && patch.cost_usd !== undefined) push("cost_usd", patch.cost_usd);
    if ("completed_count" in patch && patch.completed_count !== undefined)
      push("completed_count", patch.completed_count);
    if ("top_pick_indices" in patch && patch.top_pick_indices !== undefined)
      push("top_pick_indices_json", JSON.stringify(patch.top_pick_indices));
    if ("error_message" in patch) push("error_message", patch.error_message ?? null);
    if ("finished_at" in patch) push("finished_at", patch.finished_at ?? null);

    if (sets.length === 0) return;
    values.push(id);
    this.#updateStatement(`UPDATE runs SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }

  updateAgent(
    id: string,
    patch: Partial<{
      sandbox_id: string | null;
      status: AgentStatus;
      infer_ms: number | null;
      exec_ms: number | null;
      total_ms: number | null;
      prompt_tokens: number;
      completion_tokens: number;
      spec: DesignSpec | null;
      html: string | null;
      byte_size: number;
      svg_count: number;
      broken_img_count: number;
      sha256: string | null;
      score: number | null;
      rank: number | null;
      is_top_pick: boolean;
      error_message: string | null;
      started_at: string | null;
      finished_at: string | null;
    }>,
  ): void {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if ("sandbox_id" in patch) push("sandbox_id", patch.sandbox_id ?? null);
    if ("status" in patch && patch.status !== undefined) push("status", patch.status);
    if ("infer_ms" in patch) push("infer_ms", patch.infer_ms ?? null);
    if ("exec_ms" in patch) push("exec_ms", patch.exec_ms ?? null);
    if ("total_ms" in patch) push("total_ms", patch.total_ms ?? null);
    if ("prompt_tokens" in patch && patch.prompt_tokens !== undefined)
      push("prompt_tokens", patch.prompt_tokens);
    if ("completion_tokens" in patch && patch.completion_tokens !== undefined)
      push("completion_tokens", patch.completion_tokens);
    if ("spec" in patch) push("spec_json", patch.spec ? JSON.stringify(patch.spec) : null);
    if ("html" in patch) push("html", patch.html ?? null);
    if ("byte_size" in patch && patch.byte_size !== undefined) push("byte_size", patch.byte_size);
    if ("svg_count" in patch && patch.svg_count !== undefined) push("svg_count", patch.svg_count);
    if ("broken_img_count" in patch && patch.broken_img_count !== undefined)
      push("broken_img_count", patch.broken_img_count);
    if ("sha256" in patch) push("sha256", patch.sha256 ?? null);
    if ("score" in patch) push("score", patch.score ?? null);
    if ("rank" in patch) push("rank", patch.rank ?? null);
    if ("is_top_pick" in patch && patch.is_top_pick !== undefined)
      push("is_top_pick", patch.is_top_pick ? 1 : 0);
    if ("error_message" in patch) push("error_message", patch.error_message ?? null);
    if ("started_at" in patch) push("started_at", patch.started_at ?? null);
    if ("finished_at" in patch) push("finished_at", patch.finished_at ?? null);

    if (sets.length === 0) return;
    values.push(id);
    this.#updateStatement(`UPDATE agents SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }

  // Forking needs a single winning spec. Avoid loading and parsing all of a
  // run's rendered documents when the user selects one tile.
  getForkSource(runId: string, index: number) {
    const row = this.#db.prepare("SELECT * FROM runs WHERE id = ?").get(runId);
    if (!row) return null;
    const agent = this.#db.prepare(
      "SELECT direction_id, direction_name, spec_json FROM agents WHERE run_id = ? AND agent_index = ?",
    ).get(runId, index);
    return {
      run: hydrateRun(row, []),
      direction_id: String(agent?.direction_id ?? ""),
      direction_name: String(agent?.direction_name ?? ""),
      spec: safeJson<DesignSpec>(agent?.spec_json),
    };
  }

  getRun(id: string): DesignRunRecord | null {
    const row = this.#db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const agentRows = this.#db
      .prepare("SELECT * FROM agents WHERE run_id = ? ORDER BY agent_index ASC")
      .all(id) as Array<Record<string, unknown>>;
    return hydrateRun(row, agentRows);
  }

  listRuns(limit = 25): DesignRunSummary[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = this.#db
      .prepare(
        `SELECT id, kind, parent_run_id, display_title, input, input_kind, mode, execution_mode,
                status, target_count, completed_count, vms_spawned, vms_cleaned, fork_ms,
                total_ms, cost_usd, created_at, finished_at
         FROM runs
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(safeLimit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      kind: (r.kind as RunKind) || "swarm16",
      parent_run_id: r.parent_run_id ? String(r.parent_run_id) : null,
      display_title: String(r.display_title),
      input: String(r.input),
      input_kind: r.input_kind === "url" ? "url" : "pitch",
      mode: r.mode === "demo" ? "demo" : "live",
      execution_mode: (r.execution_mode as ExecutionMode) || "pending",
      status: (r.status as RunStatus) || "booting",
      target_count: Number(r.target_count ?? 16),
      completed_count: Number(r.completed_count ?? 0),
      vms_spawned: Number(r.vms_spawned ?? 0),
      vms_cleaned: Number(r.vms_cleaned ?? 0),
      fork_ms: typeof r.fork_ms === "number" ? r.fork_ms : null,
      total_ms: typeof r.total_ms === "number" ? r.total_ms : null,
      cost_usd: Number(r.cost_usd ?? 0),
      created_at: String(r.created_at),
      finished_at: r.finished_at ? String(r.finished_at) : null,
    }));
  }

  deleteRun(id: string): boolean {
    const res = this.#db.prepare("DELETE FROM runs WHERE id = ?").run(id);
    return Number(res.changes ?? 0) > 0;
  }
}

function hydrateRun(
  row: Record<string, unknown>,
  agentRows: Array<Record<string, unknown>>,
): DesignRunRecord {
  return {
    id: String(row.id),
    kind: (row.kind as RunKind) || "swarm16",
    parent_run_id: row.parent_run_id ? String(row.parent_run_id) : null,
    source_agent_index: typeof row.source_agent_index === "number" ? row.source_agent_index : null,
    source_direction_name: row.source_direction_name ? String(row.source_direction_name) : null,
    preset_id: row.preset_id ? String(row.preset_id) : null,
    input: String(row.input),
    input_kind: row.input_kind === "url" ? "url" : "pitch",
    display_title: String(row.display_title),
    normalized_url: row.normalized_url ? String(row.normalized_url) : null,
    scrape: safeJson<ScrapeSummary>(row.scrape_json),
    mode: row.mode === "demo" ? "demo" : "live",
    execution_mode: (row.execution_mode as ExecutionMode) || "pending",
    fallback_reason: row.fallback_reason ? String(row.fallback_reason) : null,
    status: (row.status as RunStatus) || "booting",
    model: String(row.model),
    target_count: Number(row.target_count ?? 16),
    parent_sandbox_id: row.parent_sandbox_id ? String(row.parent_sandbox_id) : null,
    boot_ms: typeof row.boot_ms === "number" ? row.boot_ms : null,
    seed_ms: typeof row.seed_ms === "number" ? row.seed_ms : null,
    scrape_ms: typeof row.scrape_ms === "number" ? row.scrape_ms : null,
    fork_ms: typeof row.fork_ms === "number" ? row.fork_ms : null,
    fork_batches: safeJson<ForkBatchTelemetry[]>(row.fork_batches_json) ?? [],
    total_ms: typeof row.total_ms === "number" ? row.total_ms : null,
    cleanup_ms: typeof row.cleanup_ms === "number" ? row.cleanup_ms : null,
    vms_spawned: Number(row.vms_spawned ?? 0),
    vms_cleaned: Number(row.vms_cleaned ?? 0),
    prompt_tokens: Number(row.prompt_tokens ?? 0),
    completion_tokens: Number(row.completion_tokens ?? 0),
    cost_usd: Number(row.cost_usd ?? 0),
    legacy_est_s: Number(row.legacy_est_s ?? 95),
    legacy_est_cost_usd: Number(row.legacy_est_cost_usd ?? 0.45),
    completed_count: Number(row.completed_count ?? 0),
    top_pick_indices: safeJson<number[]>(row.top_pick_indices_json) ?? [],
    error_message: row.error_message ? String(row.error_message) : null,
    created_at: String(row.created_at),
    finished_at: row.finished_at ? String(row.finished_at) : null,
    agents: agentRows.map(hydrateAgent),
  };
}

function hydrateAgent(row: Record<string, unknown>): AgentDesignRecord {
  const tone = String(row.direction_tone || "light");
  return {
    id: String(row.id),
    run_id: String(row.run_id),
    agent_index: Number(row.agent_index ?? 0),
    direction_id: String(row.direction_id),
    direction_name: String(row.direction_name),
    direction_category: String(row.direction_category),
    direction_tone:
      tone === "dark" || tone === "warm" || tone === "vivid" ? tone : "light",
    mutation_label: row.mutation_label ? String(row.mutation_label) : null,
    sandbox_id: row.sandbox_id ? String(row.sandbox_id) : null,
    status: (row.status as AgentStatus) || "queued",
    infer_ms: typeof row.infer_ms === "number" ? row.infer_ms : null,
    exec_ms: typeof row.exec_ms === "number" ? row.exec_ms : null,
    total_ms: typeof row.total_ms === "number" ? row.total_ms : null,
    prompt_tokens: Number(row.prompt_tokens ?? 0),
    completion_tokens: Number(row.completion_tokens ?? 0),
    spec: safeJson<DesignSpec>(row.spec_json),
    html: typeof row.html === "string" ? row.html : null,
    byte_size: Number(row.byte_size ?? 0),
    svg_count: Number(row.svg_count ?? 0),
    broken_img_count: Number(row.broken_img_count ?? 0),
    sha256: row.sha256 ? String(row.sha256) : null,
    score: typeof row.score === "number" ? row.score : null,
    rank: typeof row.rank === "number" ? row.rank : null,
    is_top_pick: Number(row.is_top_pick ?? 0) === 1,
    error_message: row.error_message ? String(row.error_message) : null,
    started_at: row.started_at ? String(row.started_at) : null,
    finished_at: row.finished_at ? String(row.finished_at) : null,
  };
}

function safeJson<T>(raw: unknown): T | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
