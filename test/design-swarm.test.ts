import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { createApp } from "../src/app.ts";
import { B3IQError, HttpB3IQClient, estimateRunCostUsd, parseServerTiming } from "../src/b3iq.ts";
import {
  buildAgentMessages,
  buildMutationMessages,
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

test("default request budget leaves headroom for a 16-designer run", () => {
  assert.equal(loadConfig({}).inferConcurrency, 8);
  assert.equal(loadConfig({ INFER_CONCURRENCY: "5" }).inferConcurrency, 5);
  assert.equal(loadConfig({ INFER_CONCURRENCY: "32" }).inferConcurrency, 16);
});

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

test("early launch knows its mode and resolves the typed preset without a metadata request", async () => {
  const { config, db, orchestrator, app } = makeTestHarness();
  try {
    const live = createApp({ config: { ...config, demoMode: false }, db, orchestrator });
    for (const path of ["/", "/index.html"]) {
      assert.match(await (await app.request(path)).text(), /<body data-mode="demo">/);
      assert.match(await (await live.request(path)).text(), /<body data-mode="live">/);
    }

    const response = await app.request("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: PRESETS[0]!.input, count: 16 }),
    });
    assert.equal(response.status, 201);
    const { run } = await response.json() as { run: { id: string } };
    const result = await orchestrator.waitForRun(run.id);
    assert.equal(result?.preset_id, PRESETS[0]!.id);
    assert.equal(result?.completed_count, 16);
  } finally {
    db.close();
  }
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
      throw new B3IQError({ status: 429, code: "concurrency_limited", detail: "org limit reached" });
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

test("simultaneous runs share VM and inference budgets and retry failed child cleanup", async () => {
  const { db, config } = makeTestHarness();
  const live = new Set<string>();
  let peak = 0;
  let calls = 0;
  let peakCalls = 0;
  let retriedId: string | null = null;

  class MeasuredClient extends DemoB3IQClient {
    override async createSandbox(params: Parameters<DemoB3IQClient["createSandbox"]>[0]) {
      const result = await super.createSandbox(params);
      live.add(result.sandbox.id);
      peak = Math.max(peak, live.size);
      return result;
    }
    override async forkSandbox(id: string, count: number) {
      const result = await super.forkSandbox(id, count);
      for (const child of result.sandboxes) live.add(child.id);
      peak = Math.max(peak, live.size);
      return result;
    }
    override async chatCompletion(params: Parameters<DemoB3IQClient["chatCompletion"]>[0]) {
      peakCalls = Math.max(peakCalls, ++calls);
      try {
        return await super.chatCompletion(params);
      } finally {
        calls--;
      }
    }
    override async deleteSandbox(id: string) {
      if (!retriedId) {
        retriedId = id;
        throw new Error("transient deletion failure");
      }
      live.delete(id);
      return super.deleteSandbox(id);
    }
  }

  const engine = new DesignSwarmOrchestrator(
    { ...config, inferConcurrency: 6 }, db, new MeasuredClient({ delayMs: 1 }),
  );
  try {
    const runs = [36, 64, 16].map((count) => engine.launchRun({ count, input: "stripe.com" }));
    const finished = await Promise.all(runs.map((r) => r.completion));
    assert.equal(peakCalls, 6);
    assert.ok(peak <= 19, `observed ${peak} live VMs`);
    assert.ok(retriedId);
    assert.equal(live.size, 0);
    assert.equal(engine.activeSandboxCount, 0);
    for (const result of finished) {
      assert.equal(result.status, "completed");
      assert.equal(result.completed_count, result.target_count);
      assert.equal(result.vms_cleaned, result.target_count + 1);
      assert.deepEqual(db.getRun(result.id), result);
    }
  } finally {
    await engine.shutdown();
    db.close();
  }
});

test("seeding overlaps model calls, while verification still waits for the seeded VM", async () => {
  const { db, config } = makeTestHarness();
  const firstInference = Promise.withResolvers<void>();
  let seedWritten = false;
  let overlap = false;
  let earlyFork = false;
  class SeedClient extends DemoB3IQClient {
    override async writeFile(id: string, path: string, data: string) {
      if (path.endsWith("verify_site.py")) {
        await firstInference.promise;
        seedWritten = true;
      }
      return super.writeFile(id, path, data);
    }
    override async chatCompletion(params: Parameters<DemoB3IQClient["chatCompletion"]>[0]) {
      if (!seedWritten) overlap = true;
      firstInference.resolve();
      return super.chatCompletion(params);
    }
    override async forkSandbox(id: string, count: number) {
      if (!seedWritten) earlyFork = true;
      return super.forkSandbox(id, count);
    }
  }
  const timeout = setTimeout(() => firstInference.resolve(), 1000);
  try {
    const engine = new DesignSwarmOrchestrator(config, db, new SeedClient({ delayMs: 1 }));
    const result = await engine.launchRun({ input: "A travel journal", count: 16 }).completion;
    assert.equal(result.status, "completed");
    assert.equal(overlap, true);
    assert.equal(earlyFork, false);
  } finally {
    clearTimeout(timeout);
    db.close();
  }
});

test("a late sibling fork is drained before failure is published", async () => {
  const { db, config } = makeTestHarness();
  const deleted: string[] = [];
  let forks = 0;
  class DelayedClient extends DemoB3IQClient {
    override async forkSandbox(id: string, count: number) {
      if (++forks === 2) throw new B3IQError({ status: 400, code: "invalid_request", detail: "fatal fork error" });
      // Simulate a gateway that already committed a fork before cancellation.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return super.forkSandbox(id, count);
    }
    override async deleteSandbox(id: string) {
      deleted.push(id);
      return super.deleteSandbox(id);
    }
  }
  const engine = new DesignSwarmOrchestrator(config, db, new DelayedClient({ delayMs: 1 }));
  try {
    const { run, completion } = engine.launchRun({ input: "stripe.com", count: 64 });
    const events: string[] = [];
    const unsub = engine.subscribe(run.id, (event) => events.push(event.type));
    const failed = await completion;
    unsub();
    assert.equal(failed.status, "failed");
    assert.equal(forks, 2);
    assert.equal(failed.vms_spawned, 9);
    assert.equal(failed.vms_cleaned, 9);
    assert.equal(deleted.length, 9);
    assert.equal(new Set(deleted).size, 9);
    assert.equal(events.at(-1), "run_error");
    assert.equal(events.includes("agent_done"), false);
    assert.equal(engine.activeSandboxCount, 0);
    const next = await engine.launchRun({ input: "stripe.com", count: 36 }).completion;
    assert.equal(next.completed_count, 36);
  } finally {
    await engine.shutdown();
    db.close();
  }
});

test("one slow designer per wave does not stall the next wave", async () => {
  const { db, config } = makeTestHarness();
  const slow = Promise.withResolvers<void>();
  let calls = 0;
  let forks = 0;
  let stalled = false;
  class UnevenClient extends DemoB3IQClient {
    override async chatCompletion(params: Parameters<DemoB3IQClient["chatCompletion"]>[0]) {
      // Hold one response in each of the first two 9-child waves.
      if ([1, 10].includes(++calls)) await slow.promise;
      return super.chatCompletion(params);
    }
    override async forkSandbox(id: string, count: number) {
      if (++forks === 3) slow.resolve();
      return super.forkSandbox(id, count);
    }
  }
  const timeout = setTimeout(() => {
    stalled = true;
    slow.resolve();
  }, 1500);
  try {
    const engine = new DesignSwarmOrchestrator(config, db, new UnevenClient({ delayMs: 1 }));
    const run = await engine.launchRun({ input: "stripe.com", count: 36 }).completion;
    assert.equal(stalled, false);
    assert.equal(run.vms_cleaned, 37);
    assert.equal(run.completed_count, 36);
    assert.equal(run.fork_batches.length, 4);
  } finally {
    clearTimeout(timeout);
    db.close();
  }
});

test("shutdown cancels queued runs and backoff without new forks or leftover children", async () => {
  const { db, config } = makeTestHarness();
  const attempted = Promise.withResolvers<void>();
  let parents = 0;
  let forks = 0;
  class BusyClient extends DemoB3IQClient {
    override async createSandbox(params: Parameters<DemoB3IQClient["createSandbox"]>[0]) {
      parents++;
      return super.createSandbox(params);
    }
    override async forkSandbox(_id: string, _count: number): Promise<never> {
      forks++;
      attempted.resolve();
      throw new B3IQError({ status: 429, code: "concurrency_limited", detail: "org limit reached" });
    }
  }

  const engine = new DesignSwarmOrchestrator(config, db, new BusyClient({ delayMs: 2 }));
  try {
    const requests = [36, 36, 64].map((count) => engine.launchRun({ input: "stripe.com", count }));
    await attempted.promise;
    const started = forks;
    await engine.shutdown();
    const results = await Promise.all(requests.map((r) => r.completion));
    assert.equal(forks, started);
    assert.equal(parents, 2);
    assert.equal(engine.activeSandboxCount, 0);
    assert.equal(engine.runningRunCount, 0);
    assert.ok(results.every((r) => r.status === "failed" && r.vms_cleaned === r.vms_spawned));
  } finally {
    db.close();
  }
});

test("custom briefs and all 16 forks preserve a multi-word brand and the user's offer", async () => {
  const { db, orchestrator } = makeTestHarness();
  try {
    const input = "Fog House: single origin coffee subscriptions for remote teams";
    const first = await orchestrator.launchRun({ input, count: 16 }).completion;
    const variations = await orchestrator.launchForkWinner(first.id, 0).completion;
    for (const run of [first, variations]) {
      assert.equal(run.completed_count, 16);
      assert.equal(new Set(run.agents.map(a => a.spec?.headline)).size, 16);
      for (const agent of run.agents) {
        assert.equal(agent.spec?.brand_name, "Fog House");
        assert.match(agent.spec!.subheadline, /coffee subscriptions for remote teams/i);
        assert.ok(agent.html?.includes("Fog House"));
        assert.doesNotMatch(agent.html!, /stripe\.com|^Stripe\b/i);
      }
    }
  } finally {
    db.close();
  }
});

test("a colon in a catalog pitch does not override the catalog identity", () => {
  const preset = PRESETS.find(p => p.kind === "pitch")!;
  const spec = buildDefaultSpec(ART_DIRECTIONS[0], {
    input: preset.input, inputKind: preset.kind, brandName: preset.brand_name,
    displayTitle: preset.label, scrape: null, fallbackExcerpt: preset.fallback_excerpt,
  });
  assert.equal(spec.brand_name, preset.brand_name);
  assert.match(JSON.stringify(spec), /JFK|Manhattan/);
});

test("an aircraft cabin keeps the air taxi art", () => {
  const preset = PRESETS.find(p => p.kind === "pitch")!;
  const dir = ART_DIRECTIONS[1];
  const spec = buildDefaultSpec(dir, {
    input: preset.input, inputKind: preset.kind, brandName: preset.brand_name,
    displayTitle: preset.label, scrape: null, fallbackExcerpt: preset.fallback_excerpt,
  });
  assert.match(compileDesignHtml(spec, dir).html, /Electric flight over the city/);
});

test("the example gallery contains six portable HTML documents and never starts a run", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    const response = await app.request("/api/example");
    assert.equal(response.status, 200);
    const body = await response.text();
    const example = JSON.parse(body) as {
      mode: string; input: string; agents: {html: string; direction_id: string; status: string}[];
    };
    assert.equal(example.mode, "example");
    assert.match(example.input, /^Fog House:/);
    assert.equal(example.agents.length, 6);
    assert.equal(new Set(example.agents.map(a => a.direction_id)).size, 6);
    assert.equal(body.match(/data:image\/webp;base64,/g)?.length, 1);
    assert.ok(Buffer.byteLength(body) < 200_000);
    for (const agent of example.agents) {
      assert.equal(agent.status, "ready");
      assert.match(agent.html, /<h1>/);
      assert.doesNotMatch(agent.html, /<script|<iframe|<img|url\(https?:/i);
    }
    const previewText = await (await app.request("/api/example?preview=1")).text();
    assert.ok(Buffer.byteLength(previewText) < Buffer.byteLength(body) / 2);
    assert.doesNotMatch(previewText, /data:image/);
    const preview = JSON.parse(previewText);
    assert.equal(preview.agents.length, 6);
    const image = /url\((\/photos\/[^)]+)\)/.exec(preview.agents[0].html)?.[1];
    assert.ok(image);
    const photo = await app.request(image);
    assert.equal(photo.headers.get("Content-Type"), "image/webp");
    assert.match(photo.headers.get("Cache-Control")!, /max-age=/);
    const portable = await app.request("/api/runs/example-fog-house/agents/0/html?download=1");
    assert.equal(await portable.text(), example.agents[0].html);
    for (const sample of [JSON.parse(body), preview]) {
      for (const a of sample.agents) {
        assert.equal(a.byte_size, Buffer.byteLength(a.html));
        assert.equal(a.local_sha256, createHash("sha256").update(a.html).digest("hex"));
      }
    }
    assert.equal((await (await app.request("/api/example")).text()), body);
    assert.equal(db.countRuns(), 0);
    assert.equal(orchestrator.runningRunCount, 0);
    assert.equal(orchestrator.activeSandboxCount, 0);
  } finally {
    db.close();
  }
});

test("designer evidence survives reload and reports unverifiable HTML and missing copy", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  const phases = new Set<string>();
  try {
    const simulate = client.execCommand.bind(client);
    let corrupt = true;
    client.execCommand = async (...args) => {
      const result = await simulate(...args);
      if (corrupt) {
        corrupt = false;
        return { ...result, stdout: JSON.stringify({ ...JSON.parse(result.stdout), sha256: "wrong" }) };
      }
      return result;
    };
    const copy = client.chatCompletion.bind(client);
    client.chatCompletion = async (...args) => ({ ...(await copy(...args)), content: "{}" });
    const { run, completion } = orchestrator.launchRun({input:"A bookshop for students", count:16});
    const unsubscribe = orchestrator.subscribe(run.id, event => phases.add(event.type));
    await completion;
    unsubscribe();
    const saved = db.getRun(run.id)!;
    assert.equal(saved.status, "completed");
    assert.ok(saved.agents.every(agent => agent.spec?.headline_source === "template"));
    assert.equal(saved.agents.filter(a => a.spec?.html_check === "matched").length, 15);
    const missing = saved.agents.find(a => a.spec?.html_check === "unconfirmed");
    assert.match(missing!.sha256!, /^[a-f0-9]{64}$/);
    for (const phase of ["inference_started","fork_wave","agent_state","agent_done","wave_released","run_done"]) {
      assert.ok(phases.has(phase), phase);
    }
  } finally { db.close(); }
});

test("length-limited copy keeps complete fields and treats nested or unfinished text as data", () => {
  const direction = ART_DIRECTIONS[0];
  const brief = {
    input: "Night Shift: pottery classes after work", inputKind: "pitch" as const,
    brandName: "Night Shift", displayTitle: "Night Shift", scrape: null, fallbackExcerpt: "",
  };
  const parse = (text: string, limited = true) => parseAndSanitizeSpec(text, direction, brief, null, limited);
  const headline = 'Make "cups, {mugs}" <script>test()</script>';
  const prefix = JSON.stringify({
    headline, cta1: "Book a wheel", stats: [["Evenings", "Classes"]],
    notes: {headline: "Wrong headline"},
    ["__proto__"]: {cta2: "Injected"},
  }).slice(0, -1);
  const raw = prefix + ',"features":[["Clay","Incomplete","cut';
  const recovered = parse(raw);
  assert.equal(parse("```json\n" + raw).headline, headline);
  assert.equal(parse("```json\n" + raw).copy_truncated, true);
  assert.equal(parse("```json\n" + prefix + "}\n```").copy_truncated, undefined);
  assert.equal(parse("An example: ```json\n" + raw).headline_source, "template");
  assert.equal(recovered.headline, headline);
  assert.equal(recovered.headline_source, "response");
  assert.equal(recovered.copy_truncated, true);
  assert.equal(recovered.cta_primary, "Book a wheel");
  assert.equal(recovered.stats[0].value, "Evenings");
  const template = buildDefaultSpec(direction, brief);
  assert.deepEqual(recovered.feature_cards, template.feature_cards);
  assert.equal(recovered.cta_secondary, template.cta_secondary);
  assert.doesNotMatch(compileDesignHtml(recovered, direction).html, /<script>/i);
  assert.equal(parse(prefix).headline, headline, "a complete final field can lack the root closing brace");
  assert.equal(parse(prefix + "}").copy_truncated, undefined, "a complete object at the cap remains complete");
  assert.equal(parse(raw, false).headline_source, "template", "no recovery for an unmarked malformed response");
  for (const bad of [
    '{"headline":"unfinished, }',
    '{"features":[{"headline":"nested"},',
    '{"notes":"a quoted example: \\"headline\\": \\"spoof\\"","cta1":"cut',
    '[{"headline":"inside an array"}',
    '{"headline":"first"} {"headline":"second"',
    '{"__proto__":{"headline":"nested"},"features":[',
  ]) {
    assert.equal(parse(bad).headline_source, "template", bad);
  }
});

test("chat client preserves the served model and the provider's length signal", async () => {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const client = new HttpB3IQClient({ inferTimeoutMs: 1000, scrapeTimeoutMs: 1000 }, {
    nodeUrl: "https://local.invalid",
    fetch: async (url, init) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return Response.json({
        model:"b3os/default",
        choices: [{finish_reason: "length", message: {content: '{"headline":"Book an evening wheel","cta1":"'}}],
      }, {headers:{"x-b3os-model":"b3os/served-9b"}});
    },
  });
  const result = await client.chatCompletion({ model: "test", messages: [], temperature: 0 });
  assert.equal(result.finish_reason, "length");
  assert.equal(result.served_model, "b3os/served-9b");
  assert.deepEqual(sent, [{
    url: "https://local.invalid/v1/infer/chat/completions",
    body: { model: "test", messages: [], temperature: 0, max_tokens: 520, response_format: { type: "json_object" } },
  }]);
});

test("checked model headlines outrank templates and recovered copy stays labeled without extra calls", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  const requests: number[] = [];
  const write = client.writeFile.bind(client);
  client.writeFile = (id, path, content) =>
    write(id, path, content.includes("Unverified") ? content + " " : content);
  client.chatCompletion = async params => {
    const prompt = params.messages.find(m => m.role === "user")!.content;
    const { style } = JSON.parse(prompt.split("\n", 1)[0]);
    requests.push(params.max_tokens!);
    const truncated = '{"headline":"Book an evening wheel","cta1":"Book a class","features":[["x","cut';
    return {
      content: style < 3 ? '{"headline":"Clay"}' : style < 6 ? truncated :
        style === 6 ? '{"headline":"Unverified clay workshop tour"}' : "{}",
      finish_reason: style === 3 ? "length" : style === 4 ? undefined : "stop",
      completion_tokens: style === 3 ? 360 : params.max_tokens!,
      model: "fixture", served_model: "b3os/fixture", duration_ms: 1, prompt_tokens: 100,
    };
  };
  try {
    const finished = await orchestrator.launchRun({input:"Night Shift: after-hours pottery lessons", count:16}).completion;
    assert.equal(finished.status, "completed");
    assert.equal(requests.length, 16);
    assert.ok(requests.every(limit => limit > 360 && limit <= 480));
    const saved = db.getRun(finished.id)!;
    assert.deepEqual(saved.top_pick_indices.toSorted((a,b) => a-b), [0,1,2]);
    for (const index of [3,4]) {
      const agent = saved.agents[index];
      assert.equal(agent.spec?.served_model, "b3os/fixture");
      assert.equal(agent.spec?.copy_truncated, true);
      assert.equal(agent.spec?.headline, "Book an evening wheel");
      assert.equal(agent.spec?.headline_source, "response");
      assert.equal(agent.spec?.html_check, "matched");
      assert.ok(agent.rank! <= 5);
    }
    assert.equal(saved.agents[5].spec?.headline_source, "template", "explicit stop overrides usage");
    assert.equal(saved.agents[6].spec?.html_check, "unconfirmed");
    assert.ok(saved.agents[6].score! > saved.agents[0].score!);
    assert.equal(saved.vms_cleaned, saved.vms_spawned);
  } finally {
    db.close();
  }
});

test("brief art choices, local photos and standalone exports agree without SSE image bloat", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    const input = 'Clay Club: pottery classes for beginners. Dark background, photography and coral accents. CTA "Book a class".';
    const run = await orchestrator.launchRun({input,count:16}).completion;
    assert.equal(run.status,"completed");
    assert.equal(new Set(run.agents.map(a=>a.spec?.headline)).size,16);
    const files = new Set<string>();
    for (const a of run.agents) {
      assert.equal(a.spec?.art?.accent,"#ff6457");
      assert.equal(a.spec?.cta_primary,"Book a class");
      assert.match(a.html!,/--paper:#111315/);
      assert.doesNotMatch(a.html!, /data:image\/webp|<script|<img/i);
      const file = /url\((\/photos\/(?:clay|pottery)\.webp)\)/.exec(a.html!)?.[1];
      assert.ok(file);
      files.add(file);
    }
    assert.equal(files.size,2);
    for (const file of files) assert.equal((await app.request(file)).headers.get("content-type"),"image/webp");
    assert.equal((await app.request("/photos/absent.webp")).status,404);
    const path = `/api/runs/${run.id}/agents/2/`;
    const html = await (await app.request(path+"html?download=1")).text();
    assert.match(html,/data:image\/webp;base64,/);
    assert.doesNotMatch(html,/url\(\/photos/);
    const zip = await app.request(path+"package.zip");
    assert.equal(zip.headers.get("content-type"),"application/zip");
    const bytes = Buffer.from(await zip.arrayBuffer());
    assert.equal(bytes.readUInt32LE(0),0x04034b50);
    assert.ok(bytes.includes(html));
    assert.ok(bytes.includes("access: link"));
    assert.ok(bytes.includes("b3iq apply --dry-run"));
    assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  } finally { db.close(); }
});

test("edits branch from examples, retain selected copy and stay scoped to the new run", async () => {
  const {app,db,orchestrator} = makeTestHarness();
  try {
    const edit = (id:string,revision:string) => app.request(`/api/runs/${id}/fork-winner`,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({agent_index:0,revision})
    });
    const id = "example-fog-house";
    assert.equal((await edit(id,"x".repeat(321))).status,400);
    assert.equal(db.countRuns(),0);
    const first = 'Dark mode and coral accents. Headline "Meet the growers".';
    const second = 'No images. CTA "Try <script>coffee</script>".';
    const started = await edit(id,first);
    assert.equal(started.status,201);
    const run = await orchestrator.waitForRun((await started.json() as {run:{id:string}}).run.id);
    assert.equal(run?.agents[0].spec?.headline,"Meet the growers");
    const next = await orchestrator.launchForkWinner(run!.id,0,second).completion;
    const selected = next.agents[0];
    assert.deepEqual(selected.spec?.revisions,[first,second]);
    assert.equal(selected.direction_id,run!.agents[0].direction_id);
    assert.equal(selected.spec?.headline,"Meet the growers");
    assert.deepEqual(selected.spec?.art,{bg:"#111315",accent:"#ff6457",monochrome:false,image:"none"});
    assert.match(selected.html!,/Try &lt;script&gt;coffee&lt;\/script&gt;/);
    assert.doesNotMatch(selected.html!,/<script|url\(\/photos/);
    assert.equal(next.vms_spawned,next.vms_cleaned);
    assert.equal(db.getRun(run!.id)?.agents[0].spec?.revisions?.length,1);
  } finally { db.close(); }
});

test("copy prompts separate the product and edits from internal artwork and variation instructions", () => {
  const ctx = {
    input: "Pocket Atlas: illustrated city walks for families", inputKind: "pitch" as const,
    brandName: "Pocket Atlas", displayTitle: "Pocket Atlas", scrape: null, fallbackExcerpt: "",
  };
  const direction = {...ART_DIRECTIONS[0], name: "Quartz Investments", brief: "High-rise marble towers"};
  const recipe = {...MUTATION_RECIPES[2], instruction: "Sell more hedge funds"};
  const source = buildDefaultSpec(direction, ctx);
  const edit = 'Change CTA to "Find a walk".';
  const initial = JSON.stringify(buildAgentMessages(direction, ctx));
  const fork = JSON.stringify(buildMutationMessages(source, direction, recipe, {...ctx, revision: edit}));
  for (const text of [initial, fork]) {
    assert.doesNotMatch(text, /Quartz Investments|marble towers|hedge funds/);
    assert.ok(text.includes(ctx.input));
  }
  assert.match(fork, /Find a walk/);
});

test("a brief-specific headline beats a perfectly sized slogan even when the latter repeats the brand", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  client.chatCompletion = async params => {
    const {style} = JSON.parse(params.messages.find(m => m.role === "user")!.content.split("\n", 1)[0]);
    const headline = style === 10 ? "Rent a violin" : "A clearer way forward with Atlas";
    const subheadline = style === 10 ? "Choose a rental instrument for your first recital."
      : "Manage business accounts and transactions in one place.";
    return {
      content: JSON.stringify({headline, subheadline}), finish_reason: "stop",
      completion_tokens: 60, model: "fixture", duration_ms: 1, prompt_tokens: 100,
    };
  };
  try {
    const result = await orchestrator.launchRun({
      input: 'Atlas: violins for students. A clearer design with blue accents. CTA "Get started".', count:16,
    }).completion;
    const saved = db.getRun(result.id)!;
    assert.equal(saved.top_pick_indices[0], 10);
    assert.ok(saved.agents[10].score! > saved.agents[0].score!);
    assert.equal(saved.agents[10].spec?.cta_primary, "Get started");
    assert.equal(saved.agents[0].spec?.headline_source, "response", "paraphrases remain inspectable");
  } finally {
    db.close();
  }
});

test("a named brand and color directions do not double as a subject for the photographer", () => {
  const render = (input: string) => ART_DIRECTIONS.slice(0,16).map(dir => {
    const spec = buildDefaultSpec(dir, {
      input, inputKind:"pitch", brandName:classifyInput(input).inferredBrand,
      displayTitle:input, scrape:null, fallbackExcerpt:"",
    });
    return { spec, html:compileDesignHtml(spec,dir).html };
  });
  for (const page of render("Blue House: music workshops. Use photography.")) {
    assert.equal(page.spec.art?.accent, undefined);
    assert.match(page.html, /url\(\/photos\/(sound|headphones)\.webp\)/);
  }
  for (const page of render("Tide House: invoice reminders. Forest green and ocean blue accents.")) {
    assert.equal(page.spec.art?.accent, "#2258ee");
    assert.doesNotMatch(page.html, /url\(\/photos/);
  }
  const cabins = render('North Pass: a cabin retreat for hikers. Forest green accents, big photos. CTA "Find a cabin".');
  assert.equal(new Set(cabins.map(p=>p.spec.headline)).size, 16);
  for (const page of cabins) {
    assert.match(page.html, /url\(\/photos\/travel\.webp\)/);
    assert.equal(page.spec.cta_primary,"Find a cabin");
    assert.ok(page.spec.feature_cards.some(c=>c.title === "Trails"));
  }
});

test("workshop actions reach an explicit sample schedule, with model timing and booking claims excluded", () => {
  const ctx = {input:"North Wheel is a pottery studio. Show evening workshops. Lead with Book a class and show the next dates.",
    inputKind:"pitch" as const,brandName:"North Wheel",displayTitle:"North Wheel",scrape:null,fallbackExcerpt:""};
  const raw = JSON.stringify({headline:"Make a bowl",cta1:"Start",cta2:"View next dates",
    schedule:{dates:["June 12"]},features:[["Studio","Next sessions","Classes start at 6 PM"],["Clay","Sold out","Only two seats left"]]});
  for (const dir of ART_DIRECTIONS.slice(0,16)) {
    const spec = parseAndSanitizeSpec(raw,dir,ctx);
    const {html} = compileDesignHtml(spec,dir);
    assert.equal(spec.schedule?.sample,true);
    assert.match(html,/class="primary" href="#schedule">Book a class/);
    assert.match(html,/class="secondary" href="#schedule">View next dates/);
    assert.match(html,/id="schedule".*\n.*Evening workshops/);
    assert.match(html,/Sample schedule/);
    assert.match(html,/Booking is not connected/);
    assert.doesNotMatch(html,/6 PM|seats left|June 12|Sold out/);
  }
});

test("a supplied event schedule preserves dates and times across revisions and replaces sample dates", () => {
  const dir = ART_DIRECTIONS[0];
  const ctx = {input:"Town Hall: next events. Friday, May 3 at 6:30 PM, May 17 from 6–8 pm and 2027-05-22.",
    inputKind:"pitch" as const,brandName:"Town Hall",displayTitle:"Town Hall",scrape:null,fallbackExcerpt:""};
  const first = buildDefaultSpec(dir,ctx);
  assert.deepEqual(first.schedule?.dates,["Friday, May 3 at 6:30 PM","May 17 from 6–8 pm","2027-05-22"]);
  const page = compileDesignHtml(first,dir).html;
  assert.doesNotMatch(page,/Sample schedule/);
  for (const date of first.schedule!.dates) assert.ok(page.includes("<li>"+date+"</li>"));
  const next = buildDefaultSpec(dir,{...ctx,parent:first,revision:"Move events to Jul 8, 15 and 22, 2027."});
  assert.deepEqual(next.schedule?.dates,["Jul 8, 15 and 22, 2027"]);
  assert.deepEqual(buildDefaultSpec(dir,{...ctx,parent:next,revision:"More whitespace"}).schedule,next.schedule);
  assert.equal(buildDefaultSpec(dir,{...ctx,input:"Town Hall: calendar sync and due dates for software teams"}).schedule,undefined);
});

test("ceramic pages vary the artwork while honoring explicit visual instructions", () => {
  const render = (request:string) => ART_DIRECTIONS.slice(0,6).map(dir => {
    const spec = buildDefaultSpec(dir, {
      input: "Open Studio: evening ceramic workshops for beginners. "+request,
      inputKind: "pitch", brandName: "Open Studio", displayTitle: "Open Studio", scrape: null, fallbackExcerpt:"",
    });
    return compileDesignHtml(spec,dir).html;
  });
  const mixed = render("");
  const prints = mixed.filter(html=>html.includes('aria-label="Studio ceramics"'));
  assert.equal(prints.length, 4);
  assert.equal(new Set(prints.map(html=>html.split('aria-label="Studio ceramics"')[1].split('</svg>')[0])).size,4);
  assert.equal(new Set(mixed.map(html=>html.match(/url\(\/photos\/([^)]+)\)/)?.[1]).filter(Boolean)).size,2);
  for (const page of render("Use photography only.")) assert.match(page,/url\(\/photos\//);
  for (const page of render("No photos.")) assert.doesNotMatch(page,/url\(\/photos\//);
  for (const page of render("Text only.")) assert.doesNotMatch(page,/<div class="art"/);
});

test("a scarce exact photograph is reserved for the cover unless the brief calls for photos", () => {
  const images = (extra:string) => ART_DIRECTIONS.slice(0,6).map(dir=>{
    const spec = buildDefaultSpec(dir,{
      input:"Starter: sourdough lessons. "+extra, inputKind:"pitch",
      brandName:"Starter",displayTitle:"Starter",scrape:null,fallbackExcerpt:"",
    });
    return compileDesignHtml(spec,dir).html.includes("url(/photos/");
  });
  assert.deepEqual(images(""),[false,true,false,false,false,false]);
  assert.ok(images("Use photography.").every(Boolean));
});

test("the studio replaces repeated lines and demeaning copy before the sandbox check, preserving quoted headlines", async () => {
  const {db,client,orchestrator}=makeTestHarness();
  const input = "Kiln Social: beginner pottery workshops in Brooklyn.";
  client.chatCompletion = async params => {
    const {style}=JSON.parse(params.messages.find(m=>m.role==="user")!.content.split("\n")[0]);
    const headline = style===4 ? "Fix Your Clumsy Clay Hands" : style===3 ? "Master clay on the Kilnwheel"
      : style%2 ? "Beginner pottery in Brooklyn!" : "Beginner Pottery in Brooklyn";
    return {content:JSON.stringify({headline}),finish_reason:"stop",duration_ms:1,model:"fixture",prompt_tokens:60,completion_tokens:10};
  };
  try {
    const run = await orchestrator.launchRun({input,count:16}).completion;
    assert.equal(run.status,"completed");
    assert.ok(run.agents.every(a=>a.spec?.html_check==="matched"));
    assert.equal(run.agents.filter(a=>a.spec?.headline_source==="response").length,1);
    assert.ok(run.agents.some(a=>a.spec?.headline_edit==="duplicate"));
    assert.equal(new Set(run.agents.map(a=>a.spec?.headline.toLowerCase().replace(/\W/g,""))).size,16);
    for(const a of run.agents) assert.doesNotMatch(a.html!,/clumsy|kilnwheel/i);
    const exact = await orchestrator.launchRun({input:input+' Headline "Get your hands muddy".',count:16}).completion;
    assert.ok(exact.agents.every(a=>a.spec?.headline==="Get your hands muddy"));
  } finally {db.close()}
});

test("sandbox calls send what the API takes and keep the client's result shapes", async () => {
  const sent: Array<{ method?: string; url: string; body: unknown }> = [];
  const replies: Response[] = [];
  const client = new HttpB3IQClient({ inferTimeoutMs: 1000, scrapeTimeoutMs: 1000 }, {
    nodeUrl: "https://local.invalid",
    fetch: async (url, init) => {
      const body = String(init?.body ?? "");
      sent.push({ method: init?.method, url: url.replace("https://local.invalid", ""), body: body.startsWith("{") ? JSON.parse(body) : body });
      return replies.shift() ?? assert.fail("unexpected request");
    },
  });
  const problem = (status: number, code: string) => Response.json(
    { type: "https://docs.b3iq.org/errors#" + code, title: code, status, code, detail: code },
    { status, headers: { "content-type": "application/problem+json" } },
  );
  const next = () => sent.splice(0);

  const params = {
    template: "code-interpreter", vcpu: 1, memory_mib: 512, timeout_s: 180, forkable: true,
    egress: { mode: "deny" as const }, metadata: { run: "r1" },
  };
  replies.push(Response.json({ id: "sbx_parent", object: "sandbox", status: "running", forkable: true }));
  assert.equal((await client.createSandbox(params)).sandbox.id, "sbx_parent");
  assert.deepEqual(next(), [{ method: "POST", url: "/v1/sandboxes", body: { ...params, on_idle: "stop" } }]);

  replies.push(Response.json({ object: "file", path: "/workspace/site.html" }));
  await client.writeFile("sbx_parent", "/workspace/site.html", "<!doctype html>");
  assert.deepEqual(next(), [{
    method: "PUT", url: "/v1/sandboxes/sbx_parent/files?path=%2Fworkspace%2Fsite.html&mkdir=1", body: "<!doctype html>",
  }]);

  const forks = (...ids: string[]) => Response.json(
    { object: "list", data: ids.map((id) => ({ id, object: "sandbox", status: "running" })) },
    { headers: { "server-timing": "pause;dur=0.22, copy;dur=114.8, total;dur=165.4" } },
  );
  replies.push(forks("sbx_a", "sbx_b"));
  const forked = await client.forkSandbox("sbx_parent", 2, { run: "r1" });
  assert.deepEqual(forked.sandboxes.map((sandbox) => sandbox.id), ["sbx_a", "sbx_b"]);
  assert.deepEqual(forked.server_timing, [
    { name: "pause", dur_ms: 0.22 }, { name: "copy", dur_ms: 114.8 }, { name: "total", dur_ms: 165.4 },
  ]);
  assert.deepEqual(next(), [{ method: "POST", url: "/v1/sandboxes/sbx_parent/fork", body: { count: 2, metadata: { run: "r1" } } }]);
  replies.push(forks("sbx_a"));
  await assert.rejects(client.forkSandbox("sbx_parent", 2), { status: 502, code: "invalid_fork_response" });
  next();

  // A command killed by a signal has no exit code, so it never counts as a pass.
  replies.push(Response.json({
    object: "exec_result", exit_code: null, signal: "KILL", timed_out: false, stdout: "{}", stderr: "",
    stdout_truncated: false, stderr_truncated: false, duration_ms: 12.3456,
  }));
  const killed = await client.execCommand("sbx_a", ["python3", "verify_site.py"], { cwd: "/workspace", timeoutMs: 5000 });
  assert.deepEqual(
    [killed.exit_code, killed.signal, killed.timed_out, killed.stdout, killed.duration_ms], [null, "KILL", false, "{}", 12.35],
  );
  assert.deepEqual(next(), [{
    method: "POST", url: "/v1/sandboxes/sbx_a/exec", body: { cmd: ["python3", "verify_site.py"], cwd: "/workspace", timeout_ms: 5000 },
  }]);

  replies.push(problem(404, "sandbox_not_found"), problem(403, "forbidden"));
  await client.deleteSandbox("sbx_a");
  await assert.rejects(client.deleteSandbox("sbx_b"), { status: 403, code: "forbidden" });
  assert.deepEqual(next().map((call) => [call.method, call.url]), [["DELETE", "/v1/sandboxes/sbx_a"], ["DELETE", "/v1/sandboxes/sbx_b"]]);
});

test("the app reaches B3IQ only through @b3iq/sdk", () => {
  const src = new URL("../src/", import.meta.url);
  for (const file of fs.readdirSync(src).filter((name) => name.endsWith(".ts"))) {
    const code = fs.readFileSync(new URL(file, src), "utf8");
    assert.doesNotMatch(code, /\/v1\/[a-z]/, `${file} names an API path: call it through @b3iq/sdk`);
    assert.doesNotMatch(code, /\bfetch\(/, `${file} calls fetch: call B3IQ through @b3iq/sdk`);
  }
});
