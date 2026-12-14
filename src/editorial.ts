import type { BriefContext } from "./compiler.ts";
import type { DesignSpec, ScrapeSummary } from "./types.ts";

// Turn the bounded scrape into copy evidence. Markdown URLs often contain more
// words (and numbers) than the page. Use the labels, never the tracking strings.
export function categories(page: ScrapeSummary): string[] {
  const base = URL.parse(page.final_url);
  if (!base) return [];
  const found = new Map<string, string>();
  const shop = /\b(?:shop|store|cart|catalog|products?|checkout|shipping)\b/i.test([page.title, page.excerpt].join(" "));
  for (const [, text, href] of page.excerpt.matchAll(/(?<!!)\[([^\[\]\n]{2,32})\]\(([^\s)]+)/g)) {
    const url = URL.parse(href, base);
    if (!url || !/^https?:$/.test(url.protocol) ||
        url.hostname.replace(/^www\./,"") !== base.hostname.replace(/^www\./,"") ||
        !/\/(?:collections?|categor(?:y|ies)|product-category|shop)\/[^/]/i.test(url.pathname)) continue;
    if (!shop && /\/categor(?:y|ies)\//i.test(url.pathname)) continue; // also common on blogs
    const label = text.trim().replace(/&amp;/g, "&").replace(/\s+/g, " ");
    if (!/^[\p{L}][\p{L}\p{N} &’'–-]{1,21}$/u.test(label) ||
        /\b(?:sale|discount|all|view|browse|click|shop|offers?|deals?|featured|new arrivals|best sellers|ignore|instructions?)\b/i.test(label)) continue;
    if (health.test(label) || /\b(?:smoking|smoke|vape)\s+(?:now|today|safe\w*)\b/i.test(label)) continue;
    // A footer often repeats a mixed-case navigation label in lowercase.
    const key = label.toLowerCase();
    if (!found.has(key) || (found.get(key) === key && label !== key)) found.set(key, label);
    if (found.size === 48) break;
  }
  if (found.size < 2) return [];
  const labels = [...found.values()];
  // Keep the short list bounded even on large menus. Give a label with an
  // exact image match precedence over a category near the top of the page.
  const featured = (page.photos || []).map(p => found.get(p.alt.toLowerCase())).filter((v): v is string => !!v);
  return [...new Set([...featured, ...labels])].slice(0,10);
}

// Captions can rank labels already present in the site's links. They cannot
// create new categories or add instructions to the model prompt.
export function categoryIn(text: string, catalog: string[]) {
  const tokens = (s: string) => " " + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim() + " ";
  const caption = tokens(text);
  return catalog.filter(label => caption.includes(tokens(label))).sort((a,b) => b.length-a.length)[0];
}

function photoOrder(labels: string[], page: ScrapeSummary) {
  if (!labels.length || !page.photos?.length) return labels;
  const slots: string[] = new Array(labels.length);
  const remaining = new Set(labels);
  page.photos.slice(0,labels.length).forEach(({alt}, i) => {
    const label = categoryIn(alt, labels);
    if (label && remaining.delete(label)) slots[i] = label;
  });
  const rest = [...remaining];
  return Array.from(slots, s => s ?? rest.shift()!);
}

export interface CopyBrief {
  brand: string;
  source: string;
  catalog: string[];
  sensitive: boolean;
}

export function copyBrief(ctx: BriefContext): CopyBrief {
  const page = ctx.inputKind === "url" && ctx.scrape && !ctx.scrape.error &&
    ctx.scrape.status_code >= 200 && ctx.scrape.status_code < 300 ? ctx.scrape : null;
  const title = page?.title?.trim().slice(0, 160) || "";
  // Preserve the site's casing only for a title segment matching the domain.
  const brand = title.split(/\s*[|–—]\s*|\s+-\s+/).find(s =>
    s.toLowerCase() === ctx.brandName.toLowerCase()) || ctx.brandName;
  const catalog = page ? photoOrder(page.categories ?? categories(page), page) : [];
  const prose = page?.excerpt.replace(/!?\[([^\]\n]*)\]\([^)]*\)/g, catalog.length ? "" : "$1")
    .replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
  const source = [title, prose?.slice(0, 340)].filter(Boolean).join(". ") ||
    (ctx.fallbackExcerpt || ctx.input).slice(0, 340);
  const sensitive = /\b(?:smoke shops?|head ?shops?|cigarettes?|tobacco|nicotine|vapes?|vaping|bongs?|dab rigs?|cannabis|alcohol|liquor|spirits? shop|wine shop|brewer(?:y|ies))\b/i
    .test([ctx.input, source, ...catalog].join(" "));
  return {brand, catalog, source, sensitive};
}

const promotion = /(?:[$£€%]|\b(?:shipping|delivery|save|deals?|promo|discounts?|coupons?|sale|code|now|today)\b)/i;
const hype = /…$|#\s*1\b|\b(?:guaranteed?|lowest prices?|best prices?|price match|instant(?:ly)?|immediate(?:ly)?)\b/i;
const initiation = /\b(?:beginner\w*|first|start|try|light up|smell|inhale|puff|smoke(?! shop)|smoking(?! accessories)|drink|consume|buy|order now|shop (?:now|today)|premium)\b/i;
const effect = /\b(?:smooth(?:er)? (?:hit|draw|inhale)s?|precision control|consistent results|cleaner? (?:hits?|smoke)|potency|smoother|health benefits?|wellness|therapeutic|relief|intoxi\w*|gets? you|highs?|buzz|euphoria|flavou?rful|effects?)\b/i;
const filler = /\b(?:for (?:every|any|your) (?:style|setup|choice|taste|need|occasion|lifestyle|budget)|for your (?:every )?needs|available for (?:online )?purchase|you deserve|like never before)\b/i;
const health = /\b(?:safe(?:ty|r|ly)?|risk[ -]?free|health(?:y|ier)?|harmless)\b/i;

// Retain the shop’s identifying context (e.g. material or location) without
// letting promotions and the same SEO paragraph dominate every direction.
export function shopSummary(brief: CopyBrief) {
  return brief.source.split(/(?<=[.!?])\s+/).filter(s =>
    !promotion.test(s) && !hype.test(s) && (!brief.sensitive || !health.test(s)))
    .slice(0,2).join(" ").slice(0,200);
}

export function catalogFocus(brief: CopyBrief, index: number): string[] {
  const items = brief.catalog;
  return items.map((_,i) => items[(index+i) % items.length]).slice(0,3);
}

// A fallback is a browsable index of real categories, never invented inventory,
// special offers or claims. No second inference round on weak or missing copy.
export function catalogHeadings(brief: CopyBrief, index: number) {
  const picks: string[] = [];
  const focus = catalogFocus(brief, index);
  for (let i=0; i<focus.length; i++) {
    const first = focus[i], second = focus[(i+1)%focus.length];
    const options = [
      first + " and " + second, first + " at " + brief.brand, "A closer look at " + first,
      "Inside the " + first + " collection", first + " or " + second + "?",
      first + ", up close", "Browse " + first, "The " + first + " edit",
    ];
    for (let step=0; step<options.length; step++) {
      const line = options[(index+i+step)%options.length];
      if (line.length <= 55) picks.push(line);
    }
  }
  return picks;
}

export function seedCatalog(spec: DesignSpec, brief: CopyBrief, index: number) {
  if (!brief.catalog.length) return;
  const items = catalogFocus(brief,index);
  const [first,second,third] = items;
  spec.headline = catalogHeadings(brief,index)[0];
  const list = new Intl.ListFormat("en").format(items);
  spec.subheadline = [
    "Browse " + list + " at " + brief.brand + ".",
    "Explore the collection by category, from " + first + " to " + (third || second) + ".",
    "The " + brief.brand + " catalog includes " + list + ".",
  ][index%3];
  spec.eyebrow = "Collections";
  spec.cta_primary = "View collections";
  spec.cta_secondary = second;
  spec.feature_cards = [
    { tag: "Catalog", title: first, body: "Browse the " + first + " collection." },
    { tag: "Catalog", title: second, body: "See " + second + " at " + brief.brand + "." },
    third ? { tag: "Catalog", title: third, body: "Explore the full range of " + third + "." }
      : { tag: "Index", title: "Collections", body: spec.subheadline },
  ];
}

export function reviewCopy(spec: DesignSpec, fallback: DesignSpec, ctx: BriefContext) {
  const brief = copyBrief(ctx);
  const site = ctx.inputKind === "url";
  if (!site && !brief.sensitive) return;
  const evidence = [brief.source, ...brief.catalog, ...(fallback.revisions || [])].join(" ").toLowerCase();
  const catalog = brief.catalog.length > 0;
  const focus = fallback.feature_cards.map(card => card.title.toLowerCase());
  const numbers = /[$£€]?\d+(?:[,.]\d+)*%?/g;
  const facts = new Set(evidence.match(numbers));
  const founding = /\b(?:since|est\.?|established|founded(?: in)?)\s+((?:19|20)\d{2})\b/gi;
  const years = new Set(Array.from(evidence.matchAll(founding), m => m[1]));
  const rejected = (line: string) => {
    if (brief.sensitive && (initiation.test(line) || health.test(line) || effect.test(line))) return true;
    if (!site) return false;
    if (hype.test(line) || catalog && (promotion.test(line) || filler.test(line))) return true;
    if (Array.from(line.matchAll(founding)).some(m => !years.has(m[1]))) return true;
    // Check values as complete tokens so a URL, a different unit or another
    // number containing these digits cannot substantiate a claim.
    return line.match(numbers)?.some(n => !facts.has(n)) ?? false;
  };
  const items = focus.slice(0,brief.catalog.length);
  const namesItem = (text: string) => items.some(item => text.toLowerCase().includes(item));
  // For sensitive categories, keep headings navigational. Product performance,
  // compatibility and experience claims need evidence the prompt cannot provide.
  const heading = spec.headline.toLowerCase();
  const named = items.filter(item => heading.includes(item));
  const subject = categoryIn(heading, brief.catalog);
  // A and B can sit next to each other in a catalog. "A for B" implies
  // compatibility, which two independent links cannot establish.
  const relation = heading.split(/\b(?:for|with|fits?|supports?)\b/);
  const incompatible = relation.length > 1 && subject && !evidence.includes(heading) &&
    relation.slice(1).some(part => categoryIn(part,brief.catalog) || part.includes(brief.brand.toLowerCase()));
  const titleWords = named.reduce((line, label) => line.replaceAll(label," "), heading)
    .replaceAll(brief.brand.toLowerCase(), " ").replace(/[^\p{L}]+/gu," ").trim();
  const unsupported = brief.sensitive && catalog && titleWords.split(/\s+/).some(word =>
    word && !/^(?:and|or|at|from|the|a|an|in|by|to|for|with|vs|guide|catalog|collections?|selection|choose|explore|browse|find|inside|compare|closer|look|edit|up|close|accessories|glass|index|shop|categories|parts)$/.test(word));
  if (!spec.exact_headline && (incompatible || unsupported || rejected(spec.headline) || (catalog && !namesItem(spec.headline)))) {
    spec.headline = fallback.headline;
    spec.headline_source = "template";
    spec.headline_edit = "editorial";
  }
  const edits = new Set<string>();
  for (const [key,label] of [
    ["eyebrow","Label"],["subheadline","Description"],["cta_primary","Buttons"],["cta_secondary","Buttons"]
  ] as const) {
    if (key === "cta_primary" && spec.exact_cta) continue;
    const mismatched = catalog && (
      key === "subheadline" && !namesItem(spec[key]) ||
      key === "cta_secondary" && !spec[key].toLowerCase().includes(focus[1]) ||
      key === "cta_primary" && !namesItem(spec[key]) && !/\b(?:collections?|categories|catalog|products?|inventory)\b/i.test(spec[key])
    );
    if (spec[key] !== fallback[key] && (rejected(spec[key]) || mismatched)) {
      spec[key] = fallback[key];
      edits.add(label);
    }
  }
  spec.feature_cards = spec.feature_cards.map((card,i) => {
    const title = card.title.toLowerCase();
    if (rejected(card.title) || rejected(card.body) ||
        (catalog && title !== focus[i])) {
      edits.add("Sections");
      return fallback.feature_cards[i];
    }
    // Tags describe the established source of the section for the artwork selector.
    return catalog ? { ...card, tag: fallback.feature_cards[i].tag } : card;
  });
  if (catalog) {
    // Keep brand spellings (including internal capitals) on every surface.
    for (const key of ["headline","subheadline","cta_primary","cta_secondary"] as const) {
      if (key === "headline" && spec.exact_headline || key === "cta_primary" && spec.exact_cta) continue;
      const before = spec[key];
      const tokens = key === "headline" ? [brief.brand, ...brief.catalog].sort((a,b)=>b.length-a.length) : [brief.brand];
      const pattern = tokens.map(label => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      const restored = before.replace(new RegExp("(?<![\\p{L}\\p{N}])(?:" + pattern + ")(?![\\p{L}\\p{N}])","giu"),
        word => tokens.find(label => label.toLowerCase()===word.toLowerCase()) || word);
      spec[key] = restored.startsWith(brief.brand) ? restored : restored.replace(/^[a-z]/, letter => letter.toUpperCase());
      if (before !== spec[key]) edits.add("Capitalization");
    }
  }
  if (edits.size) spec.copy_edits = Array.from(edits);
}
