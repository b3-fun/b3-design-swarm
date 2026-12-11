import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.ts";
import { B3IQError, estimateRunCostUsd, parseServerTiming } from "../src/b3iq.ts";
import {
  buildDefaultSpec,
  compileDesignHtml,
  parseAndSanitizeSpec,
  scoreCompiledDesign,
} from "../src/compiler.ts";
import { loadConfig } from "../src/config.ts";
import { DesignSwarmDB } from "../src/db.ts";
import { DemoB3IQClient } from "../src/demo.ts";
import { ART_DIRECTIONS, MUTATION_RECIPES, PRESETS, classifyInput } from "../src/directions.ts";
import { DesignSwarmOrchestrator } from "../src/orchestrator.ts";

function makeTestHarness() {
  const config = loadConfig({
    DATA_DIR: ":memory:",
    B3IQ_MODEL: "b3os/default",
    DEMO_MODE: "1",
  });
  const db = new DesignSwarmDB(":memory:");
  const client = new DemoB3IQClient({ delayMs: 5 });
  const orchestrator = new DesignSwarmOrchestrator(config, db, client);
  const app = createApp({ config, db, orchestrator });
  return { config, db, client, orchestrator, app };
}

test("catalog defines 16 distinct art directions, 8 mutation recipes, and 4 presets", () => {
  assert.equal(ART_DIRECTIONS.length, 16);
  assert.equal(MUTATION_RECIPES.length, 8);
  assert.equal(PRESETS.length, 4);

  const ids = new Set(ART_DIRECTIONS.map((d) => d.id));
  assert.equal(ids.size, 16, "All 16 art direction IDs must be unique");

  const names = new Set(ART_DIRECTIONS.map((d) => d.name));
  assert.equal(names.size, 16, "All 16 art direction names must be unique");
});

test("all 16 art-direction compilers produce crisp HTML with inline SVGs and zero broken images", () => {
  const ctx = {
    input: "stripe.com",
    inputKind: "url" as const,
    brandName: "Stripe",
    displayTitle: "stripe.com",
    scrape: null,
    fallbackExcerpt: "Financial infrastructure for the internet",
  };

  const renderedHashes = new Set<string>();
  for (const dir of ART_DIRECTIONS) {
    const spec = buildDefaultSpec(dir, ctx);
    const compiled = compileDesignHtml(spec, dir);
    assert.ok(compiled.html.startsWith("<!DOCTYPE html>"), `${dir.id} must emit HTML5 doctype`);
    assert.ok(compiled.html.includes("<h1"), `${dir.id} must include an <h1>`);
    assert.ok(compiled.svg_count >= 1, `${dir.id} must include inline SVG hero art`);
    assert.equal(compiled.broken_img_count, 0, `${dir.id} must have zero <img> tags`);
    assert.ok(compiled.byte_size > 2000, `${dir.id} must produce rich standalone markup`);
    assert.ok(compiled.html.includes("@media(max-width:640px)"), `${dir.id} must support mobile viewport`);
    renderedHashes.add(compiled.local_sha256);
  }
  assert.equal(renderedHashes.size, 16, "All 16 art directions must produce unique rendered HTML");
});

test("spec parser handles fenced JSON, trailing commas, and sanitizes malicious HTML safely", () => {
  const raw =
    'Here is your spec:\n```json\n{"brand_name":"<script>alert(1)</script>AeroHop","headline":"Manhattan to JFK in 7 Min","cta_primary":"Book Now","palette":{"primary":"#112233","accent":"bad-hex",},}\n```';
  const spec = parseAndSanitizeSpec(raw, ART_DIRECTIONS[0], {
    input: "Electric air taxi",
    inputKind: "pitch",
    brandName: "AeroHop",
    displayTitle: "Electric air taxi",
    scrape: null,
    fallbackExcerpt: "",
  });

  assert.equal(spec.headline, "Manhattan to JFK in 7 Min");
  assert.equal(spec.cta_primary, "Book Now");
  assert.equal(spec.palette.primary, "#112233");
  assert.equal(spec.palette.accent, ART_DIRECTIONS[0].default_palette.accent);
  assert.equal(spec.stats.length, 3);
  assert.equal(spec.feature_cards.length, 3);

  const compiled = compileDesignHtml(spec, ART_DIRECTIONS[0]);
  assert.ok(!compiled.html.includes("<script>alert(1)</script>"), "Compiled HTML must escape HTML tags");
});

test("input classifier distinguishes domains/URLs from startup pitches", () => {
  const urlCase = classifyInput("stripe.com");
  assert.equal(urlCase.kind, "url");
  assert.equal(urlCase.normalizedUrl, "https://stripe.com");
  assert.equal(urlCase.inferredBrand, "Stripe");

  const pitchCase = classifyInput("Electric air taxi: Manhattan to JFK in 7 min");
  assert.equal(pitchCase.kind, "pitch");
  assert.equal(pitchCase.normalizedUrl, null);
});

test("Server-Timing parser and cost estimator compute accurate metrics", () => {
  const phases = parseServerTiming("pause;dur=0.25, snapshot;dur=12.4, restore;dur=18.2, total;dur=34.09");
  assert.equal(phases.length, 4);
  assert.deepEqual(phases[3], { name: "total", dur_ms: 34.09 });

  const cost = estimateRunCostUsd({
    promptTokens: 16000,
    completionTokens: 8000,
    vmSeconds: 120,
    usedVisionScrape: true,
  });
  assert.ok(cost > 0.004 && cost < 0.02, `Expected cost around $0.006, got ${cost}`);
});

test("16-agent swarm orchestrator spawns 17 VMs (1 parent + 2x8 COW fork), verifies all 16, ranks top 3, and cleans 17/17", async () => {
  const { db, orchestrator } = makeTestHarness();
  const events: string[] = [];

  const { run, completion } = orchestrator.launchRun({ input: "stripe.com", preset_id: "stripe" });
  const unsub = orchestrator.subscribe(run.id, (ev) => events.push(ev.type));

  const finished = await completion;
  unsub();

  assert.equal(finished.status, "completed");
  assert.equal(finished.completed_count, 16);
  assert.equal(finished.vms_spawned, 17);
  assert.equal(finished.vms_cleaned, 17);
  assert.equal(finished.fork_batches.length, 2);
  assert.equal(finished.fork_batches[0].count, 8);
  assert.equal(finished.fork_batches[1].count, 8);
  assert.equal(finished.top_pick_indices.length, 3);
  assert.equal(orchestrator.activeSandboxCount, 0);

  for (const agt of finished.agents) {
    assert.equal(agt.status, "ready");
    assert.ok(agt.sandbox_id && agt.sandbox_id.startsWith("sbx_"), "Each agent must record a real sandbox ID");
    assert.ok(agt.html && agt.html.includes("<!DOCTYPE html>"));
    assert.equal(agt.broken_img_count, 0);
    assert.ok(agt.svg_count >= 1);
    assert.ok(agt.sha256 && agt.sha256.length === 64);
    assert.ok(agt.score !== null && agt.score >= 82);
  }

  assert.ok(events.includes("scrape_done"));
  assert.ok(events.includes("parent_booted"));
  assert.ok(events.includes("fork_complete"));
  assert.equal(events.filter((e) => e === "agent_done").length, 16);
  assert.ok(events.includes("run_done"));

  // Fork Winner -> 8 Variations flow (1 parent + 1x8 COW fork = 9 VMs)
  const winnerIdx = finished.top_pick_indices[0];
  const { completion: forkCompletion } = orchestrator.launchForkWinner(finished.id, winnerIdx);
  const forked = await forkCompletion;

  assert.equal(forked.kind, "fork8");
  assert.equal(forked.parent_run_id, finished.id);
  assert.equal(forked.source_agent_index, winnerIdx);
  assert.equal(forked.status, "completed");
  assert.equal(forked.completed_count, 8);
  assert.equal(forked.vms_spawned, 9);
  assert.equal(forked.vms_cleaned, 9);
  assert.equal(forked.fork_batches.length, 1);
  assert.equal(forked.fork_batches[0].count, 8);
  assert.equal(orchestrator.activeSandboxCount, 0);

  db.close();
});

test("Hono HTTP API routes, SSE stream, HTML download, and /api/eval all succeed", async () => {
  const { db, orchestrator, app } = makeTestHarness();

  const health = await app.request("/healthz");
  assert.equal(health.status, 200);
  const healthJson = (await health.json()) as { ok: boolean; app: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.app, "b3-design-swarm");

  const meta = await app.request("/api/meta");
  assert.equal(meta.status, 200);
  const metaJson = (await meta.json()) as { directions: unknown[]; presets: unknown[] };
  assert.equal(metaJson.directions.length, 16);
  assert.equal(metaJson.presets.length, 4);

  // Launch via POST /api/runs
  const createRes = await app.request("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: "Electric air taxi: Manhattan to JFK in 7 min" }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { run: { id: string } };

  // Stream SSE until run finishes
  const sseRes = await app.request(`/api/runs/${created.run.id}/events`);
  assert.equal(sseRes.status, 200);
  const sseBody = await sseRes.text();
  assert.ok(sseBody.includes("event: snapshot"));
  assert.ok(sseBody.includes("event: agent_done"));
  assert.ok(sseBody.includes("event: run_done"));

  const doneRun = await orchestrator.waitForRun(created.run.id);
  assert.ok(doneRun && doneRun.status === "completed");

  // Download standalone HTML for tile #0
  const htmlRes = await app.request(`/api/runs/${created.run.id}/agents/0/html?download=1`);
  assert.equal(htmlRes.status, 200);
  assert.ok((htmlRes.headers.get("content-disposition") || "").includes("attachment"));
  const htmlText = await htmlRes.text();
  assert.ok(htmlText.includes("<!DOCTYPE html>"));

  // Fork Winner API endpoint
  const forkRes = await app.request(`/api/runs/${created.run.id}/fork-winner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agent_index: 0 }),
  });
  assert.equal(forkRes.status, 201);
  const forkData = (await forkRes.json()) as { run: { id: string } };
  const forkDone = await orchestrator.waitForRun(forkData.run.id);
  assert.ok(forkDone && forkDone.status === "completed" && forkDone.completed_count === 8);

  // Eval endpoint
  const evalRes = await app.request("/api/eval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: { action: "compile_all_16", brand: "Linear", pitch: "Issue tracking" } }),
  });
  assert.equal(evalRes.status, 200);
  const evalJson = (await evalRes.json()) as { ok: boolean; summary: string };
  assert.equal(evalJson.ok, true);
  assert.ok(evalJson.summary.includes("16/16 compiled · 0 broken imgs"));

  // Quality scorer sanity
  const score = scoreCompiledDesign(buildDefaultSpec(ART_DIRECTIONS[0], {
    input: "linear.app",
    inputKind: "url",
    brandName: "Linear",
    displayTitle: "linear.app",
    scrape: null,
    fallbackExcerpt: "",
  }), {
    svgCount: 1,
    brokenImgCount: 0,
    byteSize: 6400,
    inferMs: 2400,
    execMs: 110,
    directionIndex: 0,
  });
  assert.ok(score >= 90 && score <= 99.6);

  // Static studio assets serve cleanly
  for (const route of ["/", "/b3iq-ui.css", "/styles.css", "/app.js", "/favicon.svg"]) {
    const assetRes = await app.request(route);
    assert.equal(assetRes.status, 200, `${route} must return HTTP 200`);
  }

  // Validation error guards
  const emptyRes = await app.request("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: "   " }),
  });
  assert.equal(emptyRes.status, 400);

  const badFork = await app.request(`/api/runs/${created.run.id}/fork-winner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agent_index: 99 }),
  });
  assert.equal(badFork.status, 400);

  // Delete completed run works cleanly
  const delRes = await app.request(`/api/runs/${forkData.run.id}`, { method: "DELETE" });
  assert.equal(delRes.status, 200);

  db.close();
});

test("parallel 2x8 fork retries a single transiently failing batch cleanly", async () => {
  const { db, config } = makeTestHarness();
  const baseClient = new DemoB3IQClient({ delayMs: 2 });
  let forkCalls = 0;
  const flakyClient = {
    visionScrape: (u: string) => baseClient.visionScrape(u),
    createSandbox: (p: Parameters<typeof baseClient.createSandbox>[0]) => baseClient.createSandbox(p),
    writeFile: (id: string, p: string, c: string) => baseClient.writeFile(id, p, c),
    execCommand: (id: string, cmd: string[], o: Parameters<typeof baseClient.execCommand>[2]) =>
      baseClient.execCommand(id, cmd, o),
    deleteSandbox: (id: string) => baseClient.deleteSandbox(id),
    chatCompletion: (p: Parameters<typeof baseClient.chatCompletion>[0]) => baseClient.chatCompletion(p),
    async forkSandbox(id: string, count: number) {
      forkCalls += 1;
      if (forkCalls === 2) {
        throw new Error("transient snapshot busy");
      }
      return baseClient.forkSandbox(id, count);
    },
  };

  const orchestrator = new DesignSwarmOrchestrator(config, db, flakyClient);
  const { completion } = orchestrator.launchRun({ input: "linear.app", preset_id: "linear" });
  const finished = await completion;

  assert.equal(finished.status, "completed");
  assert.equal(finished.completed_count, 16);
  assert.equal(finished.vms_spawned, 17);
  assert.equal(finished.vms_cleaned, 17);
  assert.equal(forkCalls, 3, "Expected 2 parallel fork attempts + 1 clean retry");

  db.close();
});

test("partial fork failure cleans up parent and already-forked batch with zero VM leaks", async () => {
  const { db, config } = makeTestHarness();
  const baseClient = new DemoB3IQClient({ delayMs: 2 });
  const deletedIds = new Set<string>();
  let forkAttempt = 0;

  const capClient = {
    visionScrape: (u: string) => baseClient.visionScrape(u),
    createSandbox: (p: Parameters<typeof baseClient.createSandbox>[0]) => baseClient.createSandbox(p),
    writeFile: (id: string, p: string, c: string) => baseClient.writeFile(id, p, c),
    execCommand: (id: string, cmd: string[], o: Parameters<typeof baseClient.execCommand>[2]) =>
      baseClient.execCommand(id, cmd, o),
    chatCompletion: (p: Parameters<typeof baseClient.chatCompletion>[0]) => baseClient.chatCompletion(p),
    async deleteSandbox(id: string) {
      deletedIds.add(id);
      return baseClient.deleteSandbox(id);
    },
    async forkSandbox(id: string, count: number) {
      forkAttempt += 1;
      if (forkAttempt === 1) {
        return baseClient.forkSandbox(id, count);
      }
      throw new B3IQError(429, "concurrency_limited", "org limit reached");
    },
  };

  const orchestrator = new DesignSwarmOrchestrator(config, db, capClient);
  const { completion } = orchestrator.launchRun({ input: "airbnb.com", preset_id: "airbnb" });
  const failed = await completion;

  assert.equal(failed.status, "failed");
  assert.equal(failed.vms_spawned, 9, "1 parent + 8 batch-1 children created before 429");
  assert.equal(failed.vms_cleaned, 9, "All 9 created VMs must be destroyed in finally");
  assert.equal(deletedIds.size, 9);
  assert.equal(orchestrator.activeSandboxCount, 0);

  db.close();
});
