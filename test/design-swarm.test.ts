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
import { DesignSwarmOrchestrator, planWaveSizes } from "../src/orchestrator.ts";

function makeTestHarness() {
  const config = loadConfig({
    DATA_DIR: ":memory:",
    B3IQ_MODEL: "b3os/default",
    DEMO_MODE: "1",
  });
  const db = new DesignSwarmDB(":memory:");
  const client = new DemoB3IQClient({ delayMs: 2 });
  const orchestrator = new DesignSwarmOrchestrator(config, db, client);
  const app = createApp({ config, db, orchestrator });
  return { config, db, client, orchestrator, app };
}

test("catalog defines 64 unique art directions, 16 mutation recipes, and 4 presets", () => {
  assert.equal(ART_DIRECTIONS.length, 64);
  assert.equal(MUTATION_RECIPES.length, 16);
  assert.equal(PRESETS.length, 4);

  const ids = new Set(ART_DIRECTIONS.map((d) => d.id));
  assert.equal(ids.size, 64, "All 64 art direction IDs must be unique");

  const names = new Set(ART_DIRECTIONS.map((d) => d.name));
  assert.equal(names.size, 64, "All 64 art direction names must be unique");

  assert.deepEqual(planWaveSizes(16), [8, 8]);
  assert.deepEqual(planWaveSizes(36), [9, 9, 9, 9]);
  assert.deepEqual(planWaveSizes(64), [8, 8, 8, 8, 8, 8, 8, 8]);
});

test("all 64 art-direction compilers produce unique crisp HTML with inline SVGs and zero broken images", () => {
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
    assert.ok(compiled.byte_size > 2000 && compiled.byte_size < 16000, `${dir.id} must stay lightweight (${compiled.byte_size} bytes)`);
    assert.ok(compiled.html.includes("@media(max-width:640px)"), `${dir.id} must support mobile viewport`);
    renderedHashes.add(compiled.local_sha256);
  }
  assert.equal(renderedHashes.size, 64, "All 64 art directions must produce unique rendered HTML");
});

test("spec parser handles compact tuple JSON, legacy object JSON, fenced JSON, and escapes HTML", () => {
  const compactRaw =
    '```json\n{"brand":"<script>x</script>AeroHop","eyebrow":"EVTOL","headline":"Manhattan to JFK in 7 Min","subheadline":"Silent electric air taxi for black car prices.","cta1":"Book Flight","cta2":"Vertiports","stats":[["7 min","Midtown JFK"],["0 g","Emissions"],["45 dB","Quiet"]],"features":[["Speed","10x Faster","Direct air corridors"],["Quiet","Whisper Rotors","No helicopter roar"],["Access","One Tap","Gate luggage sync"]],"motif":["NYC Corridor","07m 12s","Electric"]}\n```';
  const spec = parseAndSanitizeSpec(compactRaw, ART_DIRECTIONS[0], {
    input: "Electric air taxi",
    inputKind: "pitch",
    brandName: "AeroHop",
    displayTitle: "Electric air taxi",
    scrape: null,
    fallbackExcerpt: "",
  });

  assert.equal(spec.headline, "Manhattan to JFK in 7 Min");
  assert.equal(spec.cta_primary, "Book Flight");
  assert.equal(spec.stats[0].value, "7 min");
  assert.equal(spec.feature_cards[1].title, "Whisper Rotors");
  assert.equal(spec.visual_motif.metric_value, "07m 12s");

  const compiled = compileDesignHtml(spec, ART_DIRECTIONS[0]);
  assert.ok(!compiled.html.includes("<script>x</script>"), "Compiled HTML must escape HTML tags");
});

test("input classifier, Server-Timing parser, and cost estimator work accurately", () => {
  const urlCase = classifyInput("stripe.com");
  assert.equal(urlCase.kind, "url");
  assert.equal(urlCase.normalizedUrl, "https://stripe.com");

  const pitchCase = classifyInput("Electric air taxi: Manhattan to JFK in 7 min");
  assert.equal(pitchCase.kind, "pitch");
  assert.equal(pitchCase.normalizedUrl, null);

  const phases = parseServerTiming("pause;dur=0.22, copy;dur=114.8, start;dur=49.6, total;dur=165.4");
  assert.equal(phases.length, 4);
  assert.deepEqual(phases[3], { name: "total", dur_ms: 165.4 });

  const cost = estimateRunCostUsd({
    promptTokens: 28000,
    completionTokens: 12000,
    vmSeconds: 140,
    usedVisionScrape: true,
  });
  assert.ok(cost > 0.005 && cost < 0.02, `Expected cost around $0.009, got ${cost}`);
});

test("36-designer Cinema Wall pipelined swarm spawns 37 VMs (4x9 waves), stays <=19 peak active VMs, and cleans 37/37", async () => {
  const { db, config } = makeTestHarness();
  const baseClient = new DemoB3IQClient({ delayMs: 4 });
  const liveSet = new Set<string>();
  let peakLive = 0;

  const instrumented = {
    visionScrape: (u: string) => baseClient.visionScrape(u),
    writeFile: (id: string, p: string, c: string) => baseClient.writeFile(id, p, c),
    execCommand: (id: string, cmd: string[], o: Parameters<typeof baseClient.execCommand>[2]) =>
      baseClient.execCommand(id, cmd, o),
    chatCompletion: (p: Parameters<typeof baseClient.chatCompletion>[0]) => baseClient.chatCompletion(p),
    async createSandbox(p: Parameters<typeof baseClient.createSandbox>[0]) {
      const res = await baseClient.createSandbox(p);
      liveSet.add(res.sandbox.id);
      peakLive = Math.max(peakLive, liveSet.size);
      return res;
    },
    async forkSandbox(id: string, count: number) {
      const res = await baseClient.forkSandbox(id, count);
      for (const s of res.sandboxes) liveSet.add(s.id);
      peakLive = Math.max(peakLive, liveSet.size);
      return res;
    },
    async deleteSandbox(id: string) {
      liveSet.delete(id);
      return baseClient.deleteSandbox(id);
    },
  };

  const orchestrator = new DesignSwarmOrchestrator(config, db, instrumented);
  const events: string[] = [];
  const { run, completion } = orchestrator.launchRun({ input: "stripe.com", preset_id: "stripe", count: 36 });
  const unsub = orchestrator.subscribe(run.id, (ev) => events.push(ev.type));
  const finished = await completion;
  unsub();

  assert.equal(finished.kind, "swarm36");
  assert.equal(finished.status, "completed");
  assert.equal(finished.completed_count, 36);
  assert.equal(finished.vms_spawned, 37);
  assert.equal(finished.vms_cleaned, 37);
  assert.equal(finished.fork_batches.length, 4);
  assert.ok(peakLive <= 19, `Peak concurrent VMs must stay <=19 (1 parent + 2x9 waves), observed ${peakLive}`);
  assert.equal(liveSet.size, 0);
  assert.equal(orchestrator.activeSandboxCount, 0);
  assert.equal(finished.top_pick_indices.length, 3);
  assert.equal(events.filter((e) => e === "fork_wave").length, 4);
  assert.equal(events.filter((e) => e === "agent_done").length, 36);

  // Fork Winner -> 16 Variations (1 parent + 2x8 waves = 17 VMs)
  const winnerIdx = finished.top_pick_indices[0];
  const { completion: forkCompletion } = orchestrator.launchForkWinner(finished.id, winnerIdx);
  const forked = await forkCompletion;

  assert.equal(forked.kind, "fork16");
  assert.equal(forked.status, "completed");
  assert.equal(forked.completed_count, 16);
  assert.equal(forked.vms_spawned, 17);
  assert.equal(forked.vms_cleaned, 17);
  assert.equal(forked.fork_batches.length, 2);
  assert.equal(liveSet.size, 0);

  db.close();
});

test("64-designer Mega Wall pipelined swarm spawns 65 VMs (8x8 waves) and cleans 65/65 with zero leaks", async () => {
  const { db, orchestrator } = makeTestHarness();
  const { completion } = orchestrator.launchRun({ input: "linear.app", preset_id: "linear", count: 64 });
  const finished = await completion;

  assert.equal(finished.kind, "swarm64");
  assert.equal(finished.status, "completed");
  assert.equal(finished.completed_count, 64);
  assert.equal(finished.vms_spawned, 65);
  assert.equal(finished.vms_cleaned, 65);
  assert.equal(finished.fork_batches.length, 8);
  assert.equal(orchestrator.activeSandboxCount, 0);

  for (const agt of finished.agents) {
    assert.equal(agt.status, "ready");
    assert.equal(agt.broken_img_count, 0);
    assert.ok(agt.svg_count >= 1);
    assert.ok(agt.sha256 && agt.sha256.length === 64);
  }

  db.close();
});

test("Hono HTTP API routes, default 36 count, SSE stream, Fork Winner x16, and /api/eval all succeed", async () => {
  const { db, orchestrator, app } = makeTestHarness();

  const health = await app.request("/healthz");
  assert.equal(health.status, 200);
  const healthJson = (await health.json()) as { ok: boolean; version: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.version, "2.0.0");

  const meta = await app.request("/api/meta");
  assert.equal(meta.status, 200);
  const metaJson = (await meta.json()) as { directions: unknown[]; default_count: number; fork_count: number };
  assert.equal(metaJson.directions.length, 64);
  assert.equal(metaJson.default_count, 36);
  assert.equal(metaJson.fork_count, 16);

  // Default POST /api/runs without count launches 36 designers
  const createRes = await app.request("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: "Electric air taxi: Manhattan to JFK in 7 min" }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { run: { id: string; target_count: number } };
  assert.equal(created.run.target_count, 36);

  const sseRes = await app.request(`/api/runs/${created.run.id}/events`);
  assert.equal(sseRes.status, 200);
  const sseBody = await sseRes.text();
  assert.ok(sseBody.includes("event: snapshot"));
  assert.ok(sseBody.includes("event: fork_wave"));
  assert.ok(sseBody.includes("event: agent_done"));
  assert.ok(sseBody.includes("event: run_done"));

  const doneRun = await orchestrator.waitForRun(created.run.id);
  assert.ok(doneRun && doneRun.status === "completed" && doneRun.completed_count === 36);

  // Download standalone HTML for tile #35
  const htmlRes = await app.request(`/api/runs/${created.run.id}/agents/35/html?download=1`);
  assert.equal(htmlRes.status, 200);
  assert.ok((htmlRes.headers.get("content-disposition") || "").includes("attachment"));

  // Fork Winner x16 from tile #35
  const forkRes = await app.request(`/api/runs/${created.run.id}/fork-winner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agent_index: 35 }),
  });
  assert.equal(forkRes.status, 201);
  const forkData = (await forkRes.json()) as { run: { id: string } };
  const forkDone = await orchestrator.waitForRun(forkData.run.id);
  assert.ok(forkDone && forkDone.status === "completed" && forkDone.completed_count === 16);

  // Eval endpoint compiles all 64 with 0 broken images
  const evalRes = await app.request("/api/eval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: { action: "compile_all_64", brand: "Linear", pitch: "Issue tracking" } }),
  });
  assert.equal(evalRes.status, 200);
  const evalJson = (await evalRes.json()) as { ok: boolean; summary: string };
  assert.equal(evalJson.ok, true);
  assert.ok(evalJson.summary.includes("64/64 compiled · 0 broken imgs"));

  const score = scoreCompiledDesign(
    buildDefaultSpec(ART_DIRECTIONS[20], {
      input: "linear.app",
      inputKind: "url",
      brandName: "Linear",
      displayTitle: "linear.app",
      scrape: null,
      fallbackExcerpt: "",
    }),
    { svgCount: 1, brokenImgCount: 0, byteSize: 4200, inferMs: 1400, execMs: 55, directionIndex: 20 },
  );
  assert.ok(score >= 88 && score <= 99.3);

  for (const route of ["/", "/b3iq-ui.css", "/styles.css", "/app.js", "/favicon.svg"]) {
    const assetRes = await app.request(route);
    assert.equal(assetRes.status, 200, `${route} must return HTTP 200`);
  }

  db.close();
});

test("wave failure destroys parent and already-forked VMs with zero leaks", async () => {
  const { db, config } = makeTestHarness();
  const baseClient = new DemoB3IQClient({ delayMs: 1 });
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
      if (forkAttempt === 1) return baseClient.forkSandbox(id, count);
      throw new B3IQError(429, "concurrency_limited", "org limit reached");
    },
  };

  const orchestrator = new DesignSwarmOrchestrator(config, db, capClient);
  const { completion } = orchestrator.launchRun({ input: "airbnb.com", preset_id: "airbnb", count: 16 });
  const failed = await completion;

  assert.equal(failed.status, "failed");
  assert.equal(failed.vms_spawned, 9);
  assert.equal(failed.vms_cleaned, 9);
  assert.equal(deletedIds.size, 9);
  assert.equal(orchestrator.activeSandboxCount, 0);

  db.close();
});
