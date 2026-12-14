import { existsSync, readFileSync } from "node:fs";
import { ceramicIllustration } from "./illustrations.ts";
import type { ArtDirection, DesignSpec } from "./types.ts";

type Photo = { file: string; alt: string; tags: string[]; credit?: string; source?: string };
const manifest = new URL("../public/photos/manifest.json", import.meta.url);
const photos: Photo[] = (existsSync(manifest) ? JSON.parse(readFileSync(manifest,"utf8")) : [])
  .filter((p: Photo) => /^[\w-]+\.webp$/.test(p.file) && Array.isArray(p.tags) && existsSync(new URL(p.file, manifest)));
const catalog = new Map(photos.map(p => [p.file, p]));
const house = {file:"fog-house.webp", tags:["coffee"], alt:"A ceramic cup of hot coffee in soft morning light"};
catalog.set(house.file, house);

export function photoBytes(file: string) {
  if (!catalog.has(file)) return null;
  return readFileSync(file === house.file ? new URL("./fog-house.webp", import.meta.url) : new URL(file, manifest));
}

export function inlinePhotos(html: string, source?: (file:string)=>Buffer|null) {
  // Embed the bytes once at export. Wall cards and the VM checker share compact HTML.
  return html.replace(/<style>[\s\S]*?<\/style>/, style => style.replace(/url\(\/photos\/([\w-]+\.webp)\)/g, (css, file) => {
    const bytes = photoBytes(file) || source?.(file);
    return bytes ? `url(data:image/webp;base64,${bytes.toString("base64")})` : css;
  }));
}

const topics = [
  "coffee roastery espresso latte cafe beans coffeehouse",
  "pottery ceramics ceramic vase porcelain clay kiln stoneware",
  "bakery bread pastry pastries sourdough baker croissant",
  "food restaurant bistro pasta pizza supper dinner dining kitchen chef",
  "coast ocean surf beach coastal sea cliffs waves seaside sailing",
  "nature forest woodland conservation",
  "airbnb travel hotel lodge cabin retreat stays",
  "mountains hiking camping trails adventure mountain outdoors",
  "bicycles bike bikes cyclist cycling cycle bicycle",
  "architecture interior designstudio furniture interiors house architect homes buildings",
  "wellness yoga meditation pilates mindful mindfulness",
  "spa skincare beauty cosmetics perfume fragrance serum",
  "fitness gym workout exercise",
  "plants plant flowers florist botanical garden gardening nursery floral",
  "shoes footwear sneakers sneaker trainers shoe",
  "technology hardware laptop computers keyboard tech electronics camera",
  "music band festival sound vinyl records concert audio studioalbum dj",
].map(row => row.split(" "));
const words = (text:string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g));
const colors: Record<string,string> = {
  vermilion:"#e84628", red:"#de342b", crimson:"#bd1637", rust:"#b44824", terracotta:"#bd573f",
  peach:"#ffba94", orange:"#ff6618", amber:"#f89e08", yellow:"#f9d942", gold:"#b79043",
  green:"#247349", emerald:"#087655", olive:"#768350", lime:"#c4fc45", sage:"#94aa82",
  mint:"#88e2b4", teal:"#108987", cyan:"#0abdd2", blue:"#2258ee", cobalt:"#153dda",
  lavender:"#b3a4fd", violet:"#693cd7", purple:"#784cdc", lilac:"#c2adf4", pink:"#f066ab",
  blush:"#f8c4cb", coral:"#ff6457", burgundy:"#721632", maroon:"#711b2b", brown:"#633f32",
  cream:"#fbf2dc", ivory:"#fffcf0", beige:"#f0e4cd", navy:"#0d1e40", black:"#101010", white:"#ffffff",
};
export function foreground(hex:string) {
  const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
    .map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return r*.2126+g*.7152+b*.0722 > .18 ? "#0b0b0b" : "#ffffff";
}
export interface ArtRequest {
  accent?: string;
  bg?: string;
  font?: "sans" | "serif" | "mono";
  image?: "photo" | "graphic" | "none";
  placement?: "left" | "right" | "center";
  quiet?: boolean;
  warm?: boolean;
  singleAction?: boolean;
  monochrome?: boolean;
}

export function artRequest(text: string, previous?: ArtRequest): ArtRequest {
  const art = {...previous};
  const q = text.toLowerCase();
  if (/\b(?:dark(?:er)?|night mode|midnight)\b/.test(q)) art.bg = "#111315";
  if (/\b(?:light(?:er)? (?:theme|background|mode)|lighten|bright white)\b/.test(q)) art.bg = "#fafafa";
  if (/\b(?:warm(?:er)?|earthy)\b/.test(q)) {
    art.warm = true;
  }
  if (/\b(?:minimal(?:ist)?|calm(?:er)?|quiet(?:er)?|less (?:busy|clutter)|more whitespace)\b/.test(q)) art.quiet = true;
  if (/\b(?:maximalist|loud|bold(?:er)?)\b/.test(q)) art.quiet = false;
  if (/\b(?:sans[- ]?serif|sans|no serif)\b/.test(q)) art.font = "sans";
  else if (/\bserifs?\b/.test(q)) art.font = "serif";
  else if (/\bmono(?:spaced?)?\b/.test(q)) art.font = "mono";
  if (/(?:photo|image|picture|illustration).{0,15}\bleft\b/.test(q)) art.placement = "left";
  else if (/(?:photo|image|picture|illustration).{0,15}\bright\b/.test(q)) art.placement = "right";
  else if (/\bcent(?:er|re)(?:ed|d)?\b/.test(q)) art.placement = "center";
  if (/\b(?:no|without|remove|hide) (?:the |any )?(?:images?|artwork|visuals?)\b|text[- ]only/.test(q)) art.image = "none";
  else if (/\b(?:illustrat\w+|vector|graphic|no photos?|without photos?|no photography)\b/.test(q)) art.image = "graphic";
  else if (/\b(?:photos?|photographs?|photography|photographic)\b/.test(q)) art.image = "photo";
  if (/\b(?:one|only|single) (?:primary )?(?:button|cta|call to action)|(?:remove|hide) (?:the )?secondary\b/.test(q)) art.singleAction = true;
  if (/\b(?:two (?:buttons|ctas)|add (?:a )?secondary)\b/.test(q)) art.singleAction = false;
  const palette = q.match(/#[a-f0-9]{6}\b|\b[a-z]+\b/g)?.filter(w => w.startsWith("#") || Object.hasOwn(colors,w)) ?? [];
  for (const color of palette) {
    if (q.includes("no " + color)) continue;
    const value = colors[color] || color;
    if (q.includes(color + " background") || ["navy","black","white","beige","ivory","cream"].includes(color) &&
        !q.includes(color+" accent") && !q.includes(color+" text") && !q.includes(color+" headline") &&
        !q.includes(color+" type") && !q.includes(color+" serif")) art.bg = value;
    else art.accent = value;
    art.monochrome = false;
  }
  if (/\b(?:monochrome|black (?:and|&) white|gr[ea]yscale)\b/.test(q)) {
    art.monochrome = true;
    art.bg = q.includes("dark") ? "#121212" : "#fafafa";
    art.accent = foreground(art.bg);
  }
  return art;
}

export function photoFor(topic:string, direction:ArtDirection, art:ArtRequest): Photo | undefined {
  if (art.image === "none" || art.image === "graphic") return;
  if (art.image !== "photo" && ceramicIllustration(topic, direction.layout)) return;
  // Color phrases describe the palette. Avoid mountain shots for "forest green".
  const tokens = words(topic.replace(/\b(?:(?:forest|leaf|olive|apple|mint|sea)[ -]green|(?:ocean|sea|sky|lake)[ -]blue|(?:coffee|chocolate)[ -]brown|clay[ -]red|rose[ -]pink|lemon[ -]yellow|cloud[ -]white)\b/gi, ""));
  if (tokens.has("airbnb")) tokens.add("travel");
  const groups = topics.filter(g=>g.some(w=>tokens.has(w)));
  const ranked = photos.map(p=>{
    const tags = words(p.tags.join(" "));
    const score = [...tags].filter(t=>tokens.has(t) && t.length > 2 && !["design","home","city","guide","bar","movement","recording","road","fresh","market","wheel","workshop","organic","training","interior"].includes(t)).length*4 +
      groups.filter(g=>g.some(w=>tags.has(w))).length;
    return {p,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  if (tokens.has("coffee") || tokens.has("espresso")) ranked.push({p:house,score:1});
  if (!ranked.length) return;
  // Specific subjects take priority over category-level variety. A bakery
  // can use pastry imagery, while a sourdough brief needs an actual loaf.
  const exact = ["sourdough","bread","coastal","ocean","headphones","shoes","yoga","skincare","compute"]
    .find(tag => tokens.has(tag) && ranked.some(item=>item.p.tags.includes(tag)));
  const matches = exact ? ranked.filter(item=>item.p.tags.includes(exact)) : ranked.filter(item=>item.score === ranked[0].score ||
    groups.some(group=>group.some(w=>ranked[0].p.tags.includes(w)) && group.some(w=>item.p.tags.includes(w))));
  // Keep the most relevant photograph for the opening cover. Use a
  // second shot on the adjacent split layout when the catalog has one.
  // Do not fill a row with the same stock shot just to meet the count.
  const style = direction.layout;
  if (art.image !== "photo") {
    if (["swiss","brutalist","industrial","cockpit","terminal","poster","gradient"].includes(style)) return;
    if (matches.length < 3 && ["bento","fintech"].includes(style)) return;
    if (matches.length === 1 && ["luxury","glass"].includes(style)) return;
  }
  const slot = style === "keynote" ? 0 : style === "luxury" && matches.length === 2 ? 1 : direction.index;
  return matches[slot % matches.length].p;
}

export function artDirection(spec: DesignSpec, dir: ArtDirection) {
  const {warm,accent,font} = spec.art ?? {};
  const palette = dir.tone === "dark"
    ? [["#261d19","#eebca4"],["#341d14","#ff976b"],["#1e221d","#ffdc86"]]
    : [["#efe1c9","#a13c19"],["#fbcba1","#6e2e17"],["#faf3e7","#893817"],["#ebd0b8","#87331e"],["#ffb374","#4b2011"]];
  const [paper,button] = palette[dir.index % palette.length];
  const bg = spec.art?.bg || (warm ? paper : undefined);
  const ink = bg ? foreground(bg) : dir.theme.ink;
  const accentColor = accent || (warm ? button : dir.theme.accent);
  return {...dir, theme:{...dir.theme, bg:bg??dir.theme.bg, ink,
    accent:accentColor, accentInk:foreground(accentColor),
    serif:font ? font==="serif" : dir.theme.serif,
    mono:font ? font==="mono" : dir.theme.mono,
    ...(bg ? {bg2:bg,surface:bg,muted:ink} : {}),
  }};
}
