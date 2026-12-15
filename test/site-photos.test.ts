import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.ts";
import { HttpB3IQClient } from "../src/b3iq.ts";
import { loadConfig } from "../src/config.ts";
import { DesignSwarmDB } from "../src/db.ts";
import { DemoB3IQClient } from "../src/demo.ts";
import { DesignSwarmOrchestrator } from "../src/orchestrator.ts";
import { choosePhoto, readPictures } from "../src/sitePhotos.ts";

// A 320 × 280 solid orange WebP, no third-party photography.
const webp = "UklGRvQAAABXRUJQVlA4IOgAAAAQFwCdASpAARgBPm02mUmkIyKhICgAgA2JaW7hd2Ee3AfgAAAT2Ae+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D31gAAP7/s9Z///qcfmV/Mr/au///nEsdTu7ZfdaHMCAAAAAAAAAAAAAA";
const url = "https://north.example";
const config = loadConfig({ DEMO_MODE: "1" });
// The studio's client on the SDK, with `reply` standing in for the platform.
const clientFor = (reply: (target: string, init: RequestInit) => Response) => new HttpB3IQClient(config, {
  nodeUrl: "https://platform.invalid", fetch: async (target, init) => reply(target, init ?? {}),
});
const problem = (status: number, code: string, headers: Record<string, string> = {}) => Response.json(
  { type: "https://docs.b3iq.org/errors#" + code, title: code, status, code, detail: code },
  { status, headers: { "content-type": "application/problem+json", ...headers } },
);
const page = { object: "scrape", url, final_url: url, status_code: 200, tier: "fetch", warnings: [], timing: { total_ms: 40 } };
const result = {
  ...page, tier: "browser", metadata:{title:"North · Online shop"},
  markdown: "[Scarves](/collections/scarves) [Coats](/collections/coats)",
  actions:[{kind:"evaluate",status:"ok",value:[{webp,caption:'Scarves"><script>void 0</script>'}]}],
};

test("only bounded, unique raster frames from untrusted Vision results are accepted", () => {
  const oversized = Buffer.from(webp,"base64");
  oversized.writeUInt16LE(16000,26);
  const profile = Buffer.alloc(30);
  profile.write("VP8X");profile.writeUInt32LE(10,4);profile[8]=32;
  profile.write("ICCP",18);profile.writeUInt32LE(4,22);profile.write("test",26);
  const b = Buffer.from(webp,"base64");
  const withICC = Buffer.concat([b.subarray(0,12),profile,b.subarray(12)]);
  withICC.writeUInt32LE(withICC.length-8,4);
  const shots = readPictures([
    {webp:"data:image/svg+xml;base64," + webp}, {webp:oversized.toString("base64")},
    {webp:"A".repeat(65540)}, {webp:withICC.toString("base64")}, {webp}, null,
  ],url+"/?discard=this");
  assert.equal(shots.length,1);
  assert.deepEqual(shots[0].bytes,b);
  assert.equal(shots[0].photo.source,"north.example");
  const variants = [1,2,.65].map(ratio=>({...shots[0].photo,width:280*ratio}));
  assert.deepEqual([0,1,2].map(i=>choosePhoto(variants,"run",i)?.slot),[0,1,2]);
  assert.equal(choosePhoto(variants,"run",3),undefined);
  assert.equal(choosePhoto(variants,"run",3,true)?.slot,0);
});

test("one Vision request retains markdown and captions but never rehosts blocked pages", async () => {
  let calls = 0;
  const client = clientFor((target, options) => {
    calls++;
    assert.equal(target,"https://platform.invalid/v1/vision/scrape");
    const body = JSON.parse(String(options.body));
    assert.equal(body.url,url);
    assert.equal(body.actions.length,1);
    assert.equal(body.actions[0].kind,"evaluate");
    assert.doesNotMatch(body.actions[0].expression,/north\.example|fetch\(|XMLHttpRequest/);
    return Response.json(calls===1 ? result : {...result,page_state:{state:"blocked"}});
  });
  const source = await client.visionScrape(url);
  assert.equal(calls,1);
  assert.equal(source.captures?.length,1);
  assert.equal(source.excerpt,result.markdown);
  assert.equal((await client.visionScrape(url)).captures,undefined);
});

test("unsupported image actions can fall back to text, a refusal cannot", async () => {
  let calls = 0;
  const client = clientFor((_, init) => {
    calls++;
    if (calls===1) return problem(400,"invalid_request");
    if (calls===2) {
      assert.equal(JSON.parse(String(init.body)).actions,undefined);
      return Response.json({...page,text:"The shop is open."});
    }
    return problem(403,"egress_denied");
  });
  assert.equal((await client.visionScrape(url)).excerpt,"The shop is open.");
  await assert.rejects(client.visionScrape(url),/egress_denied/);
  assert.equal(calls,3);
});

test("a busy browser gets the text scrape at once, a rate limit is not sent again", async () => {
  const sent: boolean[] = [];
  const replies: Response[] = [];
  const client = clientFor((_, init) => {
    sent.push("actions" in JSON.parse(String(init.body)));
    return replies.shift() ?? assert.fail("unexpected request");
  });
  replies.push(problem(503,"capacity_unavailable",{"retry-after":"30"}), Response.json({...page,text:"The shop is open."}));
  assert.equal((await client.visionScrape(url)).excerpt,"The shop is open.");
  assert.deepEqual(sent,[true,false]);
  replies.push(problem(429,"rate_limited",{"retry-after":"30"}));
  await assert.rejects(client.visionScrape(url),{status:429,code:"rate_limited"});
  assert.deepEqual(sent,[true,false,true]);
});

test("source photos stay out of the event stream, embed in exports and survive deleting the parent", async () => {
  const db = new DesignSwarmDB(":memory:");
  const client = new DemoB3IQClient({delayMs:1});
  client.visionScrape = u=>clientFor(()=>Response.json(result)).visionScrape(u);
  const orchestrator = new DesignSwarmOrchestrator(config,db,client);
  const app = createApp({config,db,orchestrator});
  try {
    const run = await orchestrator.launchRun({input:url,count:16}).completion;
    assert.equal(run.status,"completed");
    const file = run.agents[0].spec?.site_photo?.file;
    assert.equal(file,`site-${run.id}-0.webp`);
    assert.equal(run.scrape?.photos?.length,1);
    assert.doesNotMatch(JSON.stringify(run),/UklGRvQA|<script>/);
    assert.match(run.agents[0].html!,/Image from north.example/);
    assert.match(run.agents[1].html!,/Store branding study/);
    const image = await app.request("/photos/"+file);
    assert.equal(image.headers.get("content-type"),"image/webp");
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(webp,"base64"));
    assert.equal((await app.request("/photos/site-other-0.webp")).status,404);
    const fork = await orchestrator.launchForkWinner(run.id,0,"Use a dark theme").completion;
    db.deleteRun(run.id);
    assert.equal((await app.request("/photos/"+file)).status,404);
    assert.equal(fork.agents[0].spec?.site_photo?.file,`site-${fork.id}-0.webp`);
    const base = `/api/runs/${fork.id}/agents/0/`;
    const html = await (await app.request(base+"html")).text();
    assert.ok(html.includes("data:image/webp;base64,"+webp));
    assert.doesNotMatch(html, /url\(\/photos|<script|<img/);
    assert.ok(Buffer.from(await (await app.request(base+"package.zip")).arrayBuffer()).includes(html));
    const plain = await orchestrator.launchForkWinner(fork.id,0,"No images").completion;
    assert.ok(!plain.agents[0].spec?.site_photo);
    assert.doesNotMatch(plain.agents[0].html!, /url\(\/photos/);
  } finally { db.close(); }
});
