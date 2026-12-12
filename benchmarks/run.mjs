import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const {chromium} = createRequire(new URL("../ui/package.json", import.meta.url))("playwright-core");
const prompts = JSON.parse(readFileSync(new URL("./prompts.json",import.meta.url)));
const {values} = parseArgs({options: {
  url:{type:"string"}, out:{type:"string"}, start:{type:"string", default:"1"}, limit:{type:"string",default:"20"},
}});
const start = Number(values.start), limit = Number(values.limit);
if (!values.url || !values.out || ![start,limit].every(n=>Number.isInteger(n)&&n>0) || start>prompts.length) {
  throw Error("Usage: node benchmarks/run.mjs --url http://127.0.0.1:8000 --out /tmp/results [--start 1 --limit 20]");
}
const server = new URL(values.url);
if (!["https:","http:"].includes(server.protocol) || server.username || server.password || server.pathname!=="/" || server.search || server.hash)
  throw Error("Use a bare server origin without credentials.");
const url = server.origin;
const out = resolve(values.out);
mkdirSync(out,{recursive:true});
const file = join(out,"results.jsonl");
const previous = new Map();
if (existsSync(file)) {
  for (const line of readFileSync(file,"utf8").split("\n").filter(Boolean)) {
    const row = JSON.parse(line);
    if (row.url === url) previous.set(row.case,row);
  }
}
const same = (a,b)=>a?.toLowerCase().replace(/\s+/g," ").trim()===b.toLowerCase();
const browser = await chromium.launch({channel:"chrome",headless:true});
const limited = /rate.limit|too many requests|concurrency.limit|\b429\b/i;
const card = index => '.design-card[data-agent-index="'+index+'"][data-ready=true] .tile-viewport';
const grid = id => '#design-grid[data-run-id="'+id+'"]';
const elapsed = stamp => Math.round(performance.now()-stamp);
async function exercise(id) {
  const p = prompts[id-1];
  const row = {case:id,url,brand:p.brand,cta:p.cta,parent:p.parent,started_at:new Date().toISOString(),
    pass:false,page_errors:[],rate_limited:false,posts:0};
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(15000);
  page.on("pageerror",e=>row.page_errors.push(e.name));
  page.on("response",res=>{
    if (res.status()===429) row.rate_limited=true;
    if (res.request().method()==="POST") row.posts++;
  });
  let submitted = false, finished = false;
  try {
    row.stage = "load";
    await page.goto(url,{waitUntil:"domcontentloaded",timeout:30000});
    await page.waitForSelector("#btn-launch:enabled");
    let button="#btn-launch", api="/api/runs";
    if (p.parent) {
      row.stage="open parent";
      const base = previous.get(p.parent);
      if (!base?.id || base.winner==null || base.brand!==p.brand) throw Error("missing_parent");
      row.parent_id=base.id;
      const history = page.waitForResponse(r=>r.url()===url+"/api/runs?limit=25");
      await page.click("#btn-history");
      const {runs} = await (await history).json();
      const index=runs.findIndex(item=>item.id===base.id);
      if (index<0) throw Error("parent_not_recent");
      const parent = page.locator(".history-item").nth(index);
      await parent.waitFor();
      if (!(await parent.innerText()).includes(p.brand)) throw Error("parent_mismatch");
      await parent.click();
      await page.waitForSelector(grid(base.id));
      await page.locator(card(base.winner)).click();
      await page.fill("#revision-input",p.revision+' CTA "'+p.cta+'".');
      button="#btn-fork-winner";
      api+="/"+base.id+"/fork-winner";
    } else {
      await page.click("[data-scale='16']");
      await page.fill("#prompt-input",p.brand+": "+p.brief+' CTA "'+p.cta+'".');
    }
    row.stage="submit";
    const began=performance.now();
    submitted=true;
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==="POST" && r.url()===url+api,{timeout:60000}),page.click(button)
    ]);
    row.http=response.status();
    if (!response.ok()) {
      finished=response.status()>=400&&response.status()<500;
      throw Error("http_"+row.http);
    }
    const {run:created}=await response.json();
    row.id=created.id;
    row.mode=created.mode;
    row.stage="generation";
    const terminal = page.locator('#design-progress:is([data-state=completed],[data-state=failed]) + '+grid(created.id));
    await terminal.waitFor({state:"attached",timeout:240000});
    row.latency_ms=elapsed(began);
    const result=await page.request.get(url+"/api/runs/"+created.id);
    if (!result.ok()) {
      if(result.status()===429) row.rate_limited=true;
      throw Error("result_unavailable");
    }
    const {run}=await result.json();
    finished=["failed","completed"].includes(run.status);
    const ready=run.agents.filter(a=>a.status==="ready");
    const winner=ready.find(a=>a.rank===1);
    const count=f=>ready.filter(f).length;
    const checked=count(a=>a.spec?.html_check==="matched");
    const fallback=count(a=>a.spec?.headline_source==="template");
    const replies=count(a=>a.spec?.headline_source==="response");
    if (limited.test(run.error_message||"")) row.rate_limited=true;
    Object.assign(row,{
      status:run.status, simulated:run.mode==="demo", model:run.model, execution:run.execution_mode,
      server_ms:run.total_ms, fork_ms:run.fork_ms, cleanup_ms:run.cleanup_ms,
      vms_spawned:run.vms_spawned,vms_cleaned:run.vms_cleaned,
      prompt_tokens:run.prompt_tokens, completion_tokens:run.completion_tokens,
      estimated_cost_usd:run.mode==="live"?run.cost_usd:null,
      ready:ready.length, checked, fallback, model_replies:run.mode==="live"?replies:0,
      partial:count(a=>a.spec?.copy_truncated), winner:winner?.agent_index, html_score:winner?.score,
      mean_html_score:ready.length?Number((ready.reduce((n,a)=>n+a.score,0)/ready.length).toFixed(1)):null,
      direction:winner?.direction_id, parent_match:run.parent_run_id===(row.parent_id||null),
      unique_headlines:new Set(ready.map(a=>a.spec?.headline)).size,
    });
    if (!winner) throw Error("no_winner");
    row.stage="inspect";
    await page.locator(card(winner.agent_index)).click();
    const frame=page.frameLocator("#modal-iframe");
    const brand=frame.locator(".brand"), action=frame.locator(".primary");
    await brand.waitFor();
    row.brand_match=same(await brand.textContent(),p.brand);
    row.cta_match=same((await action.textContent()).replace(/↗$/,""),p.cta);
    row.headline=await frame.locator("h1").textContent();
    row.desktop_fit=await frame.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1);
    const art=frame.locator(".art");
    if (await art.count()) {
      const background=await art.evaluate(el=>getComputedStyle(el).backgroundImage);
      if (background.includes("/photos/")) row.photo=background.match(/\/photos\/([\w-]+.webp)/)?.[1];
    }
    // srcdoc can load its artwork after the enclosing page has already finished.
    if (row.photo) {
      row.photo_decoded=await art.evaluate(el=>{
        const image=new Image();
        image.src=getComputedStyle(el).backgroundImage.slice(5,-2);
        return Promise.race([
          image.decode().then(()=>image.naturalWidth>0,()=>false),
          new Promise(resolve=>setTimeout(()=>resolve(false),15000)),
        ]);
      });
    }
    row.live_copy_complete=run.mode==="live" && replies===16 && row.partial===0;
    row.launch_count=run.target_count;
    await delay(360);
    row.screenshot=String(id).padStart(2,"0")+"-"+created.id+".png";
    await page.locator("#modal-iframe-wrap").screenshot({path:join(out,row.screenshot),animations:"disabled"});
    await page.click("#btn-vp-mobile");
    await delay(350);
    row.mobile_fit=await frame.locator("html").evaluate(el=>el.clientWidth<=395 && el.scrollWidth<=el.clientWidth+1);
    row.pass=run.status==="completed" && ready.length===16 && checked===16 && row.posts===1 && row.parent_match &&
      run.vms_spawned>0 && run.vms_cleaned===run.vms_spawned && row.brand_match && row.cta_match &&
      row.desktop_fit && row.mobile_fit && row.photo_decoded!==false && !row.page_errors.length && !row.rate_limited;
    row.stage="done";
  } catch (error) {
    row.error=/^[a-z_0-9]+$/.test(error.message)?error.message:error.name;
    if (submitted && !finished) row.unconfirmed=true;
  } finally {
    await page.close();
  }
  return row;
}
let streak=0;
try {
  for (let id=start;id<=Math.min(prompts.length,start+limit-1);id++) {
    const row=await exercise(id);
    appendFileSync(file,JSON.stringify(row)+"\n");
    previous.set(id,row);
    console.log(id,row.pass?"PASS":"FAIL",row.mode||"-",row.id||"-",row.stage,row.error||"",row.latency_ms||0,"ms");
    if (!row.pass) process.exitCode=1;
    streak = row.rate_limited || row.mode==="live" && row.fallback===16 ? streak+1 : 0;
    if (streak>=2 || row.unconfirmed) {
      console.error("Stopping due to repeated capacity problems or an unconfirmed submission.");
      break;
    }
  }
} finally {await browser.close()}
