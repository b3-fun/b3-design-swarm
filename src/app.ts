import { example, examplePreview } from "./gallery.ts";
import { photoBytes, inlinePhotos } from "./art.ts";
import { projectArchive } from "./package.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { estimateRunCostUsd, parseServerTiming } from "./b3iq.ts";
import { buildDefaultSpec, compileDesignHtml, parseAndSanitizeSpec } from "./compiler.ts";
import type { AppConfig } from "./config.ts";
import type { DesignSwarmDB } from "./db.ts";
import { ART_DIRECTIONS, MUTATION_RECIPES, PRESETS } from "./directions.ts";
import { normalizeScale } from "./orchestrator.ts";
import type { DesignSwarmOrchestrator } from "./orchestrator.ts";
import type { RunEvent } from "./types.ts";

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));
const APP_VERSION = "2.0.0";

const STATIC_FILES: Record<string, { file: string; contentType: string; binary?: boolean }> = {
  "/": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/b3iq-ui.css": { file: "b3iq-ui.css", contentType: "text/css; charset=utf-8" },
  "/b3iq-controls.css": { file: "b3iq-controls.css", contentType: "text/css; charset=utf-8" },
  "/styles.css": { file: "styles.css", contentType: "text/css; charset=utf-8" },
  "/b3iq-activity.js": { file: "b3iq-activity.js", contentType: "text/javascript; charset=utf-8" },
  "/b3iq-controls.js": { file: "b3iq-controls.js", contentType: "text/javascript; charset=utf-8" },

  "/app.js": { file: "app.js", contentType: "text/javascript; charset=utf-8" },
  "/favicon.svg": { file: "favicon.svg", contentType: "image/svg+xml" },
  "/manrope.woff2": { file: "manrope.woff2", contentType: "font/woff2", binary: true },
  "/geist-mono.woff2": { file: "geist-mono.woff2", contentType: "font/woff2", binary: true },
};

export interface AppDependencies {
  config: AppConfig;
  db: DesignSwarmDB;
  orchestrator: DesignSwarmOrchestrator;
}

export function createApp({ config, db, orchestrator }: AppDependencies): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", c.req.path.startsWith("/photos/site-") ? "private, no-store"
      : c.req.path.startsWith("/photos/") ? "public, max-age=3600" : "private, no-cache");
    c.header("X-Content-Type-Options", "nosniff");
  });

  app.get("/healthz", (c) => {
    const dbOk = db.ping();
    return c.json(
      {
        ok: dbOk,
        app: "b3-design-swarm",
        version: APP_VERSION,
        db: dbOk ? "ok" : "error",
        model: config.model,
        demo_mode: config.demoMode,
        active_vms: orchestrator.activeSandboxCount,
        running_runs: orchestrator.runningRunCount,
        total_runs: dbOk ? db.countRuns() : 0,
      },
      dbOk ? 200 : 503,
    );
  });

  const examples = JSON.stringify(example);
  const preview = JSON.stringify(examplePreview);
  app.get("/photos/:file", c => {
    const file = c.req.param("file");
    if (file === "manifest.json") return c.body(fs.readFileSync(path.join(PUBLIC_DIR,"photos/manifest.json"), "utf8"),200,{"Content-Type":"application/json"});
    const data = photoBytes(file) || db.sitePhoto(file);
    if (!data) return c.notFound();
    return c.body(data,200,{"Content-Type":"image/webp"});
  });
  app.get("/api/example", c => c.body(c.req.query("preview") === "1" ? preview : examples, 200, { "Content-Type": "application/json" }));

  app.get("/api/meta", (c) => {
    return c.json({
      app: "b3-design-swarm",
      version: APP_VERSION,
      model: config.model,
      demo_mode: config.demoMode,
      default_count: 36,
      supported_counts: [16, 36, 64],
      fork_count: 16,
      presets: PRESETS,
      directions: ART_DIRECTIONS.map((d) => ({
        index: d.index,
        id: d.id,
        name: d.name,
        short_name: d.short_name,
        category: d.category,
        tone: d.tone,
        brief: d.brief,
        theme: d.theme,
        layout: d.layout,
      })),
      mutations: MUTATION_RECIPES,
    });
  });

  app.get("/api/runs", (c) => {
    const rawLimit = c.req.query("limit");
    const limit = rawLimit ? Number.parseInt(rawLimit, 10) : 25;
    const runs = db.listRuns(Number.isFinite(limit) ? limit : 25);
    return c.json({
      runs,
      active_vms: orchestrator.activeSandboxCount,
    });
  });

  app.post("/api/runs", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "invalid_json", detail: "Request body must be valid JSON" }, 400);
    }

    const input = typeof body.input === "string" ? body.input.trim() : "";
    const presetId = typeof body.preset_id === "string" ? body.preset_id.trim() : null;
    const count = normalizeScale(body.count);

    if (!input && !presetId) {
      return c.json(
        { error: "validation_error", detail: "Provide a website URL or startup pitch" },
        400,
      );
    }
    if (input.length > 320) {
      return c.json(
        { error: "validation_error", detail: "Input must be 320 characters or fewer" },
        400,
      );
    }

    const { run } = orchestrator.launchRun({ input, preset_id: presetId, count });
    return c.json({ run }, 201);
  });

  app.get("/api/runs/:id", (c) => {
    const run = db.getRun(c.req.param("id"));
    if (!run) {
      return c.json({ error: "not_found", detail: "Design run not found" }, 404);
    }
    return c.json({ run });
  });

  app.delete("/api/runs/:id", (c) => {
    const id = c.req.param("id");
    if (orchestrator.isRunActive(id)) {
      return c.json(
        { error: "run_active", detail: "Cannot delete a run while microVMs are active" },
        409,
      );
    }
    const deleted = db.deleteRun(id);
    if (!deleted) {
      return c.json({ error: "not_found", detail: "Design run not found" }, 404);
    }
    return c.json({ ok: true, deleted: id });
  });

  app.post("/api/runs/:id/fork-winner", async (c) => {
    const runId = c.req.param("id");
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "invalid_json", detail: "Request body must be valid JSON" }, 400);
    }

    const agentIndex =
      typeof body.agent_index === "number" ? Math.floor(body.agent_index) : Number.NaN;
    if (!Number.isInteger(agentIndex) || agentIndex < 0 || agentIndex > 63) {
      return c.json(
        { error: "validation_error", detail: "agent_index must be an integer between 0 and 63" },
        400,
      );
    }

    if (body.revision !== undefined && (typeof body.revision !== "string" || body.revision.length > 320)) {
      return c.json({ error:"validation_error", detail:"Keep your edit to 320 characters." },400);
    }
    try {
      const { run } = orchestrator.launchForkWinner(runId, agentIndex, body.revision?.trim());
      return c.json({ run }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes("not found") ? 404 : 400;
      return c.json({ error: "fork_winner_error", detail: msg }, status);
    }
  });

  app.get("/api/runs/:id/agents/:index/:format", (c) => {
    const format = c.req.param("format");
    if (format !== "html" && format !== "package.zip") return c.notFound();
    const run = c.req.param("id") === example.id ? example : db.getRun(c.req.param("id"));
    if (!run) return c.text("Run not found", 404);
    const idx = Number.parseInt(c.req.param("index"), 10);
    const agent = run.agents.find((a) => a.agent_index === idx);
    if (!agent || !agent.html) return c.text("Design not ready", 404);
    const html = inlinePhotos(agent.html, file=>db.sitePhoto(file, run.id));
    if (format === "package.zip") {
      c.header("Content-Disposition",'attachment; filename="design-project.zip"');
      return c.body(projectArchive(html),200,{"Content-Type":"application/zip"});
    }
    const download = c.req.query("download") === "1";
    if (download) {
      const safeName = `${agent.direction_id}-${run.id}.html`.replace(/[^a-z0-9._-]/gi, "-");
      c.header("Content-Disposition", `attachment; filename="${safeName}"`);
    }
    return c.html(html);
  });

  app.get("/api/runs/:id/events", (c) => {
    const runId = c.req.param("id");
    const initialRun = db.getRun(runId);
    if (!initialRun) {
      return c.json({ error: "not_found", detail: "Design run not found" }, 404);
    }

    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      let seq = 0;
      const sendEvent = async (event: RunEvent) => {
        seq += 1;
        await stream.writeSSE({
          id: String(seq),
          event: event.type,
          data: JSON.stringify(event),
        });
      };

      await sendEvent({
        type: "snapshot",
        run_id: runId,
        ts: new Date().toISOString(),
        payload: {
          run: initialRun,
          active_vms: orchestrator.activeSandboxCount,
        },
      });

      if (initialRun.status === "completed" || initialRun.status === "failed") {
        return;
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        let heartbeat: ReturnType<typeof setInterval> | undefined;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearInterval(heartbeat);
          unsubscribe();
          resolve();
        };

        const queue: RunEvent[] = [];
        let flushing = false;
        const flush = async () => {
          if (flushing) return;
          flushing = true;
          try {
            while (queue.length > 0 && !settled) {
              const ev = queue.shift()!;
              await sendEvent(ev);
              if (ev.type === "run_done" || ev.type === "run_error") {
                finish();
                break;
              }
            }
          } catch {
            finish();
          } finally {
            flushing = false;
          }
        };

        const unsubscribe = orchestrator.subscribe(runId, (event) => {
          queue.push(event);
          void flush();
        });

        const latest = db.getRun(runId);
        if (latest && (latest.status === "completed" || latest.status === "failed")) {
          queue.push({
            type: "run_done",
            run_id: runId,
            ts: new Date().toISOString(),
            payload: { run: latest, active_vms: orchestrator.activeSandboxCount },
          });
          void flush();
          return;
        }

        heartbeat = setInterval(() => {
          if (settled) return;
          void stream.writeSSE({ event: "ping", data: "{}" }).catch(() => finish());
        }, 12_000);

        stream.onAbort(() => finish());
      });
    });
  });

  app.post("/api/eval", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ ok: false, summary: "invalid json" }, 400);
    }

    const input =
      body.input && typeof body.input === "object"
        ? (body.input as Record<string, unknown>)
        : body;
    const action = String(input.action ?? "");

    if (action === "validate_directions") {
      return c.json({
        ok: ART_DIRECTIONS.length === 64 && MUTATION_RECIPES.length === 16,
        summary: `${ART_DIRECTIONS.length} art directions · ${MUTATION_RECIPES.length} mutation recipes`,
      });
    }

    if (action === "compile_all_64" || action === "compile_all_16") {
      const brand = String(input.brand ?? "Stripe");
      const pitch = String(input.pitch ?? "Financial infrastructure");
      const target = action === "compile_all_16" ? ART_DIRECTIONS.slice(0, 16) : ART_DIRECTIONS;
      let brokenImgs = 0;
      let compiledOk = 0;
      for (const dir of target) {
        const spec = buildDefaultSpec(dir, {
          input: pitch,
          inputKind: "pitch",
          brandName: brand,
          displayTitle: brand,
          scrape: null,
          fallbackExcerpt: pitch,
        });
        const compiled = compileDesignHtml(spec, dir);
        brokenImgs += compiled.broken_img_count;
        if (compiled.svg_count >= 1 && compiled.byte_size > 2000) {
          compiledOk += 1;
        }
      }
      return c.json({
        ok: compiledOk === target.length && brokenImgs === 0,
        summary: `${compiledOk}/${target.length} compiled · ${brokenImgs} broken imgs`,
      });
    }

    if (action === "parse_server_timing") {
      const phases = parseServerTiming(String(input.header ?? ""));
      const total = phases.find((p) => p.name === "total");
      return c.json({
        ok: Boolean(total),
        summary: total ? `total=${total.dur_ms}ms (${phases.length} phases)` : "missing total",
      });
    }

    if (action === "parse_spec") {
      const spec = parseAndSanitizeSpec(String(input.raw ?? ""), ART_DIRECTIONS[0], {
        input: "air taxi",
        inputKind: "pitch",
        brandName: "Fallback",
        displayTitle: "Air Taxi",
        scrape: null,
        fallbackExcerpt: "",
      });
      return c.json({
        ok: Boolean(spec.brand_name && spec.headline),
        summary: `brand=${spec.brand_name} headline=${spec.headline}`,
      });
    }

    if (action === "cost_estimate") {
      const usd = estimateRunCostUsd({
        promptTokens: Number(input.prompt_tokens ?? 25000),
        completionTokens: Number(input.completion_tokens ?? 10000),
        vmSeconds: Number(input.vm_seconds ?? 140),
      });
      return c.json({
        ok: usd > 0 && usd < 1,
        summary: `usd=$${usd.toFixed(6)}`,
      });
    }

    return c.json({ ok: false, summary: `unknown action: ${action}` }, 400);
  });

  // Static studio assets
  for (const [route, meta] of Object.entries(STATIC_FILES)) {
    app.get(route, (c) => {
      const filePath = path.join(PUBLIC_DIR, meta.file);
      if (!fs.existsSync(filePath)) {
        return c.text("Not found", 404);
      }
      if (meta.binary) {
        const bytes = fs.readFileSync(filePath);
        return new Response(bytes, {
          status: 200,
          headers: {
            "Content-Type": meta.contentType,
            "Cache-Control": "public, max-age=86400",
          },
        });
      }
      let text = fs.readFileSync(filePath, "utf8");
      // Launch and Activity must know the mode before optional catalog requests finish.
      if (meta.file === "index.html") {
        text = text.replace("__STUDIO_MODE__", config.demoMode ? "demo" : "live");
      }
      return new Response(text, {
        status: 200,
        headers: {
          "Content-Type": meta.contentType,
          "Cache-Control": "private, no-cache",
        },
      });
    });
  }

  return app;
}
