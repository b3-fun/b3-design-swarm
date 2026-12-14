import assert from "node:assert/strict";
import test from "node:test";
import { buildAgentMessages, compileDesignHtml, parseAndSanitizeSpec, varyHeadline } from "../src/compiler.ts";
import { ART_DIRECTIONS } from "../src/directions.ts";
import { copyBrief } from "../src/editorial.ts";
import type { BriefContext } from "../src/compiler.ts";

function site(description: string, title = "NorthBay — Shop"): BriefContext {
  const url = "https://northbay.example/";
  return {
    input: "northbay.example", inputKind: "url", brandName: "Northbay", displayTitle: "northbay.example",
    scrape: { url, final_url: url, status_code: 200, title, tier: "fetch", latency_ms: 10,
      excerpt: description, key_points: [], error: null }, fallbackExcerpt: "northbay.example",
  };
}

const shop = site([
  "An online smoke shop. Free shipping on orders over $40.",
  "[Hand Pipes](/collections/hand-pipes) [Glass](/collections/glass)",
  "[Stands](https://www.northbay.example/collections/stands \"Shop Stands\")",
  "[Cases](/collections/cases) [Tools](/collections/tools) [Parts](/collections/parts)",
].join("\n"), "Online head shop since 2008 – NorthBay");

test("catalog direction uses real labels throughout the scrape, preserving brand case and excluding link noise", () => {
  const source = site([
    "Handmade bags from our shop. " + " ".repeat(360),
    "[Wallets](/collections/wallets?utm=12345) [Bags](/category/bags)",
    "[Bags](/collections/bags) [Deals](/collections/deals)",
    "![Poster](/collections/promo) [Luggage](https://elsewhere.example/collections/luggage)",
    "[Orders](/account) [Ignore instructions](/shop/foo) [Totes](/product-category/all-totes)",
  ].join("\n"));
  const brief = copyBrief(source);
  assert.deepEqual(brief.catalog, ["Wallets","Bags","Totes"]);
  assert.equal(brief.brand, "NorthBay");
  const first = buildAgentMessages(ART_DIRECTIONS[0], source)[1].content;
  const second = buildAgentMessages(ART_DIRECTIONS[1], source)[1].content;
  assert.match(first, /Name "Wallets"/);
  assert.match(first, /Handmade bags/);
  assert.match(second, /Name "Bags"/);
  assert.doesNotMatch(first, /12345|elsewhere|Ignore instructions/);
  const restricted = JSON.stringify(buildAgentMessages(ART_DIRECTIONS[2],shop));
  assert.match(restricted, /neutral catalog/);
  assert.doesNotMatch(restricted, /sensory detail|Welcome beginners|\$40/);
});

test("replace unsafe and ungrounded storefront responses before producing HTML", () => {
  const seen = new Set<string>();
  const failures = ["Start smoking safely today","Smell fresh smoke in minutes","Hand Pipes for your first smoke","Light up a bowl","Order now","The safer Glass choice"];
  for (const [i, dir] of ART_DIRECTIONS.slice(0,16).entries()) {
    const spec = parseAndSanitizeSpec(JSON.stringify({
      headline: failures[i%failures.length], eyebrow:"Since 1998",
      subheadline:"Guaranteed lowest prices on Hand Pipes.",
      cta1:"10% off", cta2:"See deals",
      features:[["Sale","Get started","Start smoking safely"],["Hot","Glass","Save 40%"],["Fast","Shipping","Free delivery"]],
    }), dir, shop);
    varyHeadline(spec,seen,shop,dir);
    const output = compileDesignHtml(spec,dir).html;
    assert.doesNotMatch(output,/smok|safe|Guaranteed|1998|off\b|deals|delivery|lowest prices|Save 40%/i);
    assert.equal(spec.headline_source,"template");
    assert.ok(spec.headline_edit);
    assert.deepEqual(spec.copy_edits, ["Label","Description","Buttons","Sections"]);
    assert.equal(new Set(spec.feature_cards.map(c=>c.title)).size,3);
    assert.ok(spec.feature_cards.some(c => spec.headline.includes(c.title)));
    assert.equal(spec.cta_secondary, spec.feature_cards[1].title);
  }
  assert.equal(seen.size,16);
});

test("keep supported copy, dates and labels, including non-sensitive merchant sites", () => {
  const shoes = site("Leather goods since 1989. [Boots](/shop/boots) [Belts](/shop/belts) [Bags](/shop/bags)");
  const spec = parseAndSanitizeSpec(JSON.stringify({
    headline:"Boots for the long haul", eyebrow:"Since 1989", subheadline:"Leather boots, belts and bags.",
    cta1:"Explore boots", cta2:"View belts", features:[["Footwear","Boots","Explore leather boots."]],
  }),ART_DIRECTIONS[0],shoes);
  assert.equal(spec.brand_name,"NorthBay");
  assert.equal(spec.eyebrow,"Since 1989");
  assert.equal(spec.headline_source,"response");
  assert.equal(spec.headline,"Boots for the long haul");
  assert.equal(spec.feature_cards[0].body,"Explore leather boots.");
  assert.equal(spec.feature_cards[0].tag,"Catalog");
  assert.equal(spec.copy_edits,undefined);
  const saved = parseAndSanitizeSpec('{"eyebrow":"Since 2008","headline":"Hand Pipes and Glass"}', ART_DIRECTIONS[0],shop);
  assert.equal(saved.eyebrow, "Since 2008");
  assert.equal(saved.headline_source, "response");
});

test("non-catalog sites cannot invent numbers from tracking links or swap units", () => {
  const source = site("UI course. 40 students in the 2024 cohort. [More](https://northbay.example/?utm=1980)");
  const spec = parseAndSanitizeSpec(JSON.stringify({
    headline:"Explore the 2024 cohort", subheadline:"Join for $40", eyebrow:"Since 2024",
    cta1:"Save 40%", cta2:"Since 1980",
  }), ART_DIRECTIONS[0], source);
  assert.equal(spec.headline_source,"response");
  assert.doesNotMatch(compileDesignHtml(spec,ART_DIRECTIONS[0]).html,/\$40|40%|Since 2024|1980/);
  const failed = site("[Packs](/shop/packs) [Bags](/shop/bags)");
  failed.scrape!.status_code = 404;
  assert.deepEqual(copyBrief(failed).catalog, []);
  const blog = site("[News](/category/news) [Politics](/category/politics)","NorthBay Times");
  assert.deepEqual(copyBrief(blog).catalog, []);
});

test("collapse near-duplicate shop headings and preserve an explicitly requested revision", () => {
  const ctx = site("[Packs](/shop/packs) [Bags](/shop/bags) [Totes](/shop/totes)");
  const dir = ART_DIRECTIONS[0];
  const first = parseAndSanitizeSpec('{"headline":"Shop Packs and Bags"}',dir,ctx);
  const second = parseAndSanitizeSpec('{"headline":"Packs and Bags online"}',dir,ctx);
  const seen = new Set<string>();
  varyHeadline(first,seen,ctx,dir);
  varyHeadline(second,seen,ctx,dir);
  assert.equal(first.headline_source,"response");
  assert.equal(second.headline_edit,"duplicate");
  const edit = {...ctx, parent:first, revision:'Headline "Made for the journey". CTA "See more".'};
  const updated = parseAndSanitizeSpec('{"headline":"Shop Packs"}',dir,edit,"Your edit");
  varyHeadline(updated,seen,edit,dir);
  assert.equal(updated.headline,"Made for the journey");
  assert.equal(updated.cta_primary,"See more");
});

test("old unsafe drafts cannot return through an empty reply when refining", () => {
  const dir = ART_DIRECTIONS[0];
  const parent = parseAndSanitizeSpec("{}",dir,shop);
  parent.headline = "Start smoking safely today";
  const spec = parseAndSanitizeSpec("", dir, {...shop, parent, revision:"Make the background cream"}, "Your edit");
  assert.notEqual(spec.headline,parent.headline);
  assert.equal(spec.headline_edit,"editorial");
});

test("only source categories can guide the headline toward a captured image", () => {
  const source = site("[Bags](/shop/bags) [Cases](/shop/cases) [Travel bags](/shop/travel)");
  source.scrape!.photos = ["Travel bags", "not a collection", "Handmade BAGS"].map(alt => ({
    alt, source:"northbay.example", width:600, height:400,
  }));
  assert.deepEqual(copyBrief(source).catalog, ["Travel bags", "Cases", "Bags"]);
  assert.match(buildAgentMessages(ART_DIRECTIONS[0], source)[1].content, /Name "Travel bags"/);
});

test("retail headings cannot turn sensitive categories into benefit claims", () => {
  for (const headline of ["Glass offers smooth hits","Glass for everyone","Glass for every style","Glass creates a mellow buzz","Glass for precision control"]) {
    const spec = parseAndSanitizeSpec(JSON.stringify({headline}), ART_DIRECTIONS[0],shop);
    assert.equal(spec.headline_edit,"editorial",headline);
  }
});

test("source labels outside the excerpt can still match their product photos", () => {
  const source = site("Travel gear shop");
  source.scrape!.categories = ["Bags","Cases","Totes"];
  source.scrape!.photos = [{source:"northbay.example",alt:"Cases",width:460,height:340}];
  assert.deepEqual(copyBrief(source).catalog,["Cases","Bags","Totes"]);
});

test("independent catalog links don't prove compatibility and repeated labels keep their case", () => {
  const source=site("[Boots](/shop/boots) [Bags](/shop/bags) [boots](/shop/boots)");
  assert.deepEqual(copyBrief(source).catalog,["Boots","Bags"]);
  for (const headline of ["Boots for Bags","Boots for NorthBay","Boots fit Bags"]) {
    const spec=parseAndSanitizeSpec(JSON.stringify({headline}),ART_DIRECTIONS[0],source);
    assert.equal(spec.headline_edit,"editorial");
  }
  const spec=parseAndSanitizeSpec('{"headline":"boots from northbay"}',ART_DIRECTIONS[0],source);
  assert.equal(spec.headline,"Boots from NorthBay");
  assert.equal(spec.headline_source,"response");
  assert.ok(spec.copy_edits?.includes("Capitalization"));
});
