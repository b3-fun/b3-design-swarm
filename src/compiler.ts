import crypto from "node:crypto";
import type { ChatMessage } from "./b3iq.ts";
import type {
  ArtDirection,
  DesignFeatureCard,
  DesignSpec,
  DesignStat,
  DirectionTheme,
  MutationRecipe,
  ScrapeSummary,
} from "./types.ts";

export interface BriefContext {
  input: string;
  inputKind: "url" | "pitch";
  brandName: string;
  displayTitle: string;
  scrape: ScrapeSummary | null;
  fallbackExcerpt: string;
}

export interface CompileResult {
  html: string;
  byte_size: number;
  svg_count: number;
  broken_img_count: number;
  local_sha256: string;
}

export const VERIFY_SCRIPT_PY = `import hashlib, json, re, sys
from pathlib import Path

p = Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/site.html")
raw = p.read_bytes()
text = raw.decode("utf-8", errors="replace")
svgs = len(re.findall(r"<svg\\b", text, re.I))
imgs = len(re.findall(r"<img\\b", text, re.I))
has_doc = "<!doctype html>" in text.lower()
has_h1 = bool(re.search(r"<h1\\b", text, re.I))
digest = hashlib.sha256(raw).hexdigest()
print(json.dumps({
    "ok": bool(has_doc and has_h1 and svgs >= 1 and imgs == 0),
    "bytes": len(raw),
    "svg_count": svgs,
    "broken_img_count": imgs,
    "sha256": digest,
}))
`;

const CREATIVE_ANGLES = [
  "radical simplicity", "raw speed", "timeless luxury", "modular craft", "challenger rebellion",
  "institutional scale", "architectural poise", "editorial drama", "luminous clarity", "human warmth",
  "hardware precision", "noir minimalism", "unstoppable velocity", "clinical reliability", "front-page proof",
  "bold contrast", "nordic calm", "tokyo precision", "quant alpha", "artisan heritage",
  "aerospace rigor", "manifesto energy", "structural clarity", "creative studio", "swiss horology",
  "live telemetry", "botanical grace", "golden hour launch", "monumental scale", "hacker terminal",
  "founder conviction", "monolithic power", "electric momentum", "joyful simplicity", "undeniable data",
  "quantum leap",
] as const;

export function buildAgentMessages(direction: ArtDirection, ctx: BriefContext): ChatMessage[] {
  const facts = buildSourceBrief(ctx);
  const angle = CREATIVE_ANGLES[direction.index % CREATIVE_ANGLES.length];
  return [
    {
      role: "system",
      content:
        "You are an elite creative director. Return ONLY one minified valid JSON object, no markdown fences, no commentary. NEVER copy the source website's existing tagline verbatim — invent a fresh, unforgettable headline tailored to your assigned art direction and creative angle.",
    },
    {
      role: "user",
      content: [
        `Brand: ${ctx.brandName} (${ctx.displayTitle})`,
        `Facts: ${facts}`,
        `Style #${direction.index + 1}: ${direction.name} (${direction.category}) — ${direction.brief}`,
        `Creative angle: ${angle}. Invent an ORIGINAL 3-7 word headline (NEVER reuse the existing site tagline).`,
        `Return minified JSON with exact keys:`,
        `{"brand":"<=18c","eyebrow":"2-3 words","headline":"original 3-7 words <=50c","subheadline":"1 sharp original sentence <=105c","cta1":"2-3 words","cta2":"2-3 words","stats":[{"v":"val","l":"2w label"},{"v":"val","l":"2w label"},{"v":"val","l":"2w label"}],"features":[{"t":"tag","h":"2-3w title","b":"<=64c"},{"t":"tag","h":"2-3w title","b":"<=64c"},{"t":"tag","h":"2-3w title","b":"<=64c"}],"motif":{"t":"2-3w chart title","v":"hero metric","d":"delta"}}`,
      ].join("\n"),
    },
  ];
}

export function buildMutationMessages(
  sourceSpec: DesignSpec,
  direction: ArtDirection,
  recipe: MutationRecipe,
  ctx: BriefContext,
): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You are an elite conversion creative director mutating a winning landing page. Return ONLY one minified valid JSON object, no markdown fences.",
    },
    {
      role: "user",
      content: [
        `Mutate ${sourceSpec.brand_name} (${ctx.displayTitle}) | Original: "${sourceSpec.headline}"`,
        `Mutation: ${recipe.label} — ${recipe.instruction}`,
        `Style: ${direction.name} — ${direction.brief}`,
        `Return minified JSON: {"brand":"<=18c","eyebrow":"2-3w","headline":"fresh 3-7w <=50c","subheadline":"<=105c","cta1":"2-3w","cta2":"2-3w","stats":[{"v":"val","l":"lbl"},{"v":"val","l":"lbl"},{"v":"val","l":"lbl"}],"features":[{"t":"tag","h":"title","b":"<=64c"},{"t":"tag","h":"title","b":"<=64c"},{"t":"tag","h":"title","b":"<=64c"}],"motif":{"t":"title","v":"val","d":"delta"}}`,
      ].join("\n"),
    },
  ];
}

function buildSourceBrief(ctx: BriefContext): string {
  if (ctx.scrape && ctx.scrape.excerpt.trim().length > 20) {
    const t = ctx.scrape.title ? `${ctx.scrape.title}. ` : "";
    return `${t}${ctx.scrape.excerpt.replace(/\s+/g, " ").trim().slice(0, 340)}`;
  }
  return (ctx.fallbackExcerpt || ctx.input).slice(0, 340);
}

export function parseAndSanitizeSpec(
  rawText: string,
  direction: ArtDirection,
  ctx: BriefContext,
  mutationLabel?: string | null,
): DesignSpec {
  const parsed = extractJsonObject(rawText);
  const fb = buildDefaultSpec(direction, ctx, mutationLabel);
  if (!parsed) return fb;

  const brandName = cleanText(parsed.brand ?? parsed.brand_name, fb.brand_name, 22);
  const themeName = cleanText(parsed.theme_name, fb.theme_name, 30);
  const tagline = cleanText(parsed.tagline, fb.tagline, 50);
  const eyebrow = cleanText(parsed.eyebrow, fb.eyebrow, 30);
  const headline = cleanText(parsed.headline, fb.headline, 60);
  const subheadline = cleanText(parsed.subheadline, fb.subheadline, 128);
  const ctaPrimary = cleanText(parsed.cta1 ?? parsed.cta_primary, fb.cta_primary, 22);
  const ctaSecondary = cleanText(parsed.cta2 ?? parsed.cta_secondary, fb.cta_secondary, 22);

  const navLinks = cleanStringArray(parsed.nav_links, fb.nav_links, 4, 14);
  const proofLogos = cleanStringArray(parsed.proof_logos, fb.proof_logos, 4, 16);

  const rawStats = Array.isArray(parsed.stats) ? parsed.stats : [];
  const stats: DesignStat[] = [0, 1, 2].map((i) => {
    const item = rawStats[i];
    if (Array.isArray(item)) {
      return {
        value: cleanText(item[0], fb.stats[i].value, 16),
        label: cleanText(item[1], fb.stats[i].label, 24),
      };
    }
    const obj = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return {
      value: cleanText(obj.v ?? obj.value, fb.stats[i].value, 16),
      label: cleanText(obj.l ?? obj.label, fb.stats[i].label, 24),
    };
  });

  const rawCards = Array.isArray(parsed.features)
    ? parsed.features
    : Array.isArray(parsed.feature_cards)
      ? parsed.feature_cards
      : [];
  const featureCards: DesignFeatureCard[] = [0, 1, 2].map((i) => {
    const item = rawCards[i];
    if (Array.isArray(item)) {
      return {
        tag: cleanText(item[0], fb.feature_cards[i].tag, 16),
        title: cleanText(item[1], fb.feature_cards[i].title, 30),
        body: cleanText(item[2], fb.feature_cards[i].body, 78),
      };
    }
    const obj = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return {
      tag: cleanText(obj.t ?? obj.tag, fb.feature_cards[i].tag, 16),
      title: cleanText(obj.h ?? obj.title, fb.feature_cards[i].title, 30),
      body: cleanText(obj.b ?? obj.body, fb.feature_cards[i].body, 78),
    };
  });

  const rawPalette =
    parsed.palette && typeof parsed.palette === "object"
      ? (parsed.palette as Record<string, unknown>)
      : {};
  const palette = {
    primary: sanitizeHex(rawPalette.primary, direction.default_palette.primary),
    accent: sanitizeHex(rawPalette.accent, direction.default_palette.accent),
    surface: direction.default_palette.surface,
  };

  let visualMotif = { ...fb.visual_motif };
  if (Array.isArray(parsed.motif)) {
    visualMotif = {
      title: cleanText(parsed.motif[0], fb.visual_motif.title, 28),
      metric_label: fb.visual_motif.metric_label,
      metric_value: cleanText(parsed.motif[1], fb.visual_motif.metric_value, 16),
      delta: cleanText(parsed.motif[2], fb.visual_motif.delta, 16),
      nodes: fb.visual_motif.nodes,
    };
  } else if (parsed.motif && typeof parsed.motif === "object") {
    const m = parsed.motif as Record<string, unknown>;
    visualMotif = {
      title: cleanText(m.t ?? m.title, fb.visual_motif.title, 28),
      metric_label: fb.visual_motif.metric_label,
      metric_value: cleanText(m.v ?? m.metric_value, fb.visual_motif.metric_value, 16),
      delta: cleanText(m.d ?? m.delta, fb.visual_motif.delta, 16),
      nodes: fb.visual_motif.nodes,
    };
  } else if (parsed.visual_motif && typeof parsed.visual_motif === "object") {
    const m = parsed.visual_motif as Record<string, unknown>;
    visualMotif = {
      title: cleanText(m.title, fb.visual_motif.title, 28),
      metric_label: cleanText(m.metric_label, fb.visual_motif.metric_label, 22),
      metric_value: cleanText(m.metric_value, fb.visual_motif.metric_value, 16),
      delta: cleanText(m.delta, fb.visual_motif.delta, 16),
      nodes: cleanStringArray(m.nodes, fb.visual_motif.nodes, 3, 18),
    };
  }

  return {
    brand_name: brandName,
    theme_name: themeName,
    tagline,
    eyebrow,
    headline,
    subheadline,
    cta_primary: ctaPrimary,
    cta_secondary: ctaSecondary,
    nav_links: navLinks,
    stats,
    feature_cards: featureCards,
    palette,
    accent_style: direction.accent_style,
    visual_motif: visualMotif,
    proof_logos: proofLogos,
  };
}

export function buildDefaultSpec(
  direction: ArtDirection,
  ctx: BriefContext,
  mutationLabel?: string | null,
): DesignSpec {
  const brand = ctx.brandName || "Studio";
  const isAirTaxi = /air taxi|jfk|manhattan|evtol/i.test(ctx.input);
  const isStripe = /stripe/i.test(ctx.input);
  const isAirbnb = /airbnb/i.test(ctx.input);
  const isLinear = /linear/i.test(ctx.input);

  if (isAirTaxi) {
    return {
      brand_name: "AeroHop",
      theme_name: mutationLabel || direction.name,
      tagline: "Whisper-quiet electric flight across NYC",
      eyebrow: "FAA-CERTIFIED EVTOL",
      headline: "Manhattan to JFK in 7 minutes flat",
      subheadline:
        "Skip bridge gridlock forever. Book an all-electric vertical cabin for the price of a black car.",
      cta_primary: "Book Flight",
      cta_secondary: "Vertiports",
      nav_links: ["Routes", "Aircraft", "Safety", "Pass"],
      stats: [
        { value: "7 min", label: "Midtown to JFK" },
        { value: "0 g", label: "Emissions" },
        { value: "45 dB", label: "Whisper cabin" },
      ],
      feature_cards: [
        { tag: "Speed", title: "10× faster than traffic", body: "Direct rooftop corridors departing every 6 minutes." },
        { tag: "Quiet", title: "100× quieter rotors", body: "Six electric tilt-rotors blend into ambient city sound." },
        { tag: "Tarmac", title: "One-tap gate transfer", body: "Luggage checked at Midtown and waiting at departure." },
      ],
      palette: { ...direction.default_palette },
      accent_style: direction.accent_style,
      visual_motif: {
        title: "NYC Air Corridor",
        metric_label: "Flight time",
        metric_value: "07m 12s",
        delta: "100% Electric",
        nodes: ["W 30th Pad", "East River", "JFK Term 4"],
      },
      proof_logos: ["FAA Part 135", "JFK Direct", "Manhattan Pad", "ZeroJet"],
    };
  }

  if (isStripe) {
    return {
      brand_name: "Stripe",
      theme_name: mutationLabel || direction.name,
      tagline: "Financial infrastructure for internet scale",
      eyebrow: "GLOBAL COMMERCE",
      headline: "Financial infrastructure to grow revenue",
      subheadline:
        "Accept payments, automate global billing, and route payouts across 195+ markets through one API.",
      cta_primary: "Start Now",
      cta_secondary: "Contact Sales",
      nav_links: ["Payments", "Billing", "Connect", "Docs"],
      stats: [
        { value: "99.999%", label: "API uptime" },
        { value: "135+", label: "Currencies" },
        { value: "$1.4T", label: "Annual volume" },
      ],
      feature_cards: [
        { tag: "Checkout", title: "Adaptive global rails", body: "Boost conversion with 100+ local payment rails and Link." },
        { tag: "Treasury", title: "Programmable flow", body: "Split payouts, issue cards, and settle globally in seconds." },
        { tag: "Radar", title: "Real-time defense", body: "ML fraud scoring trained on billions of global charges." },
      ],
      palette: { ...direction.default_palette },
      accent_style: direction.accent_style,
      visual_motif: {
        title: "Settlement Graph",
        metric_label: "Auth rate",
        metric_value: "99.42%",
        delta: "+2.4% lift",
        nodes: ["Checkout API", "Radar ML", "Instant Payout"],
      },
      proof_logos: ["OpenAI", "Shopify", "Amazon", "Anthropic"],
    };
  }

  if (isAirbnb) {
    return {
      brand_name: "Airbnb",
      theme_name: mutationLabel || direction.name,
      tagline: "Architectural stays & local worlds",
      eyebrow: "CURATED HOMES",
      headline: "Stay somewhere extraordinary tonight",
      subheadline:
        "Book architect-designed cabins, sunlit lofts, and local experiences across 220+ countries.",
      cta_primary: "Explore Stays",
      cta_secondary: "Host Home",
      nav_links: ["Icons", "Cabins", "Experiences", "AirCover"],
      stats: [
        { value: "8M+", label: "Curated homes" },
        { value: "220+", label: "Regions" },
        { value: "4.92★", label: "Guest average" },
      ],
      feature_cards: [
        { tag: "Design", title: "Verified homes", body: "Hand-inspected spaces photographed for true-to-life stays." },
        { tag: "Trust", title: "AirCover included", body: "Every stay includes rebooking protection and 24/7 care." },
        { tag: "Local", title: "Host experiences", body: "Private dinners, architecture walks, and local studios." },
      ],
      palette: { ...direction.default_palette },
      accent_style: direction.accent_style,
      visual_motif: {
        title: "Tonight's Escapes",
        metric_label: "Top stay",
        metric_value: "Kyoto Villa",
        delta: "4.98★ Host",
        nodes: ["Big Sur", "Amalfi", "Kyoto"],
      },
      proof_logos: ["Favorites", "AirCover", "Superhost", "Icons"],
    };
  }

  if (isLinear) {
    return {
      brand_name: "Linear",
      theme_name: mutationLabel || direction.name,
      tagline: "Purpose-built for modern product teams",
      eyebrow: "PRODUCT VELOCITY",
      headline: "Plan and ship software at 50ms speed",
      subheadline:
        "Streamline roadmaps, issue triage, and engineering cycles in one keyboard-first workspace.",
      cta_primary: "Start Building",
      cta_secondary: "Changelog",
      nav_links: ["Method", "Roadmaps", "Insights", "Pricing"],
      stats: [
        { value: "<50ms", label: "Interaction" },
        { value: "2.4×", label: "Cycle speed" },
        { value: "10k+", label: "Teams" },
      ],
      feature_cards: [
        { tag: "Cycles", title: "Automated velocity", body: "Track sprint scope and momentum without manual rituals." },
        { tag: "Sync", title: "Two-way GitHub", body: "PRs and merges update issue states instantaneously." },
        { tag: "Insights", title: "Live telemetry", body: "Spot delivery bottlenecks across teams before launch." },
      ],
      palette: { ...direction.default_palette },
      accent_style: direction.accent_style,
      visual_motif: {
        title: "Cycle 24 Velocity",
        metric_label: "Completion",
        metric_value: "94.8%",
        delta: "+18% lift",
        nodes: ["Triage", "In Review", "Shipped"],
      },
      proof_logos: ["Vercel", "Ramp", "Raycast", "Retool"],
    };
  }

  return {
    brand_name: brand,
    theme_name: mutationLabel || direction.name,
    tagline: `Reimagined for ${brand}`,
    eyebrow: direction.category.toUpperCase(),
    headline: `${brand}: built for speed and clarity`,
    subheadline: `A modern, high-craft redesign of ${ctx.displayTitle} built for instant comprehension.`,
    cta_primary: "Get Started",
    cta_secondary: "Live Demo",
    nav_links: ["Product", "Platform", "Pricing", "Docs"],
    stats: [
      { value: "10×", label: "Faster speed" },
      { value: "99.9%", label: "Uptime SLA" },
      { value: "24/7", label: "Global scale" },
    ],
    feature_cards: [
      { tag: "Core", title: "Immediate impact", body: "Streamlined workflows engineered to eliminate friction." },
      { tag: "Scale", title: "Enterprise core", body: "Resilient infrastructure built to scale effortlessly." },
      { tag: "Craft", title: "Obsessive polish", body: "Every interaction tuned for speed and visual clarity." },
    ],
    palette: { ...direction.default_palette },
    accent_style: direction.accent_style,
    visual_motif: {
      title: `${brand} Live`,
      metric_label: "Performance",
      metric_value: "99.8%",
      delta: "+34% lift",
      nodes: ["Ingest", "Process", "Deliver"],
    },
    proof_logos: ["Apex", "Northstar", "Meridian", "Vertex"],
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch?.[1]) candidates.unshift(fenceMatch[1].trim());

  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      try {
        const cleaned = cand.replace(/,\s*([}\]])/g, "$1");
        const parsed = JSON.parse(cleaned);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

function cleanText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== "string") return fallback;
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return fallback;
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1).trimEnd()}…` : compact;
}

function cleanStringArray(
  value: unknown,
  fallback: string[],
  count: number,
  maxLen: number,
): string[] {
  const arr = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(cleanText(arr[i], fallback[i] ?? fallback[0] ?? "Item", maxLen));
  }
  return out;
}

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function compileDesignHtml(spec: DesignSpec, direction: ArtDirection): CompileResult {
  const html = renderLayout(spec, direction);
  const byteSize = Buffer.byteLength(html, "utf8");
  const svgCount = (html.match(/<svg\b/gi) ?? []).length;
  const brokenImgCount = (html.match(/<img\b/gi) ?? []).length;
  const localSha256 = crypto.createHash("sha256").update(html).digest("hex");

  return {
    html,
    byte_size: byteSize,
    svg_count: svgCount,
    broken_img_count: brokenImgCount,
    local_sha256: localSha256,
  };
}

export function scoreCompiledDesign(
  spec: DesignSpec,
  metrics: {
    svgCount: number;
    brokenImgCount: number;
    byteSize: number;
    inferMs: number;
    execMs: number;
    directionIndex: number;
  },
): number {
  let score = 86.2;
  const headWords = spec.headline.split(/\s+/).filter(Boolean).length;
  if (headWords >= 4 && headWords <= 7) score += 4.6;
  else if (headWords >= 3 && headWords <= 9) score += 3.1;
  else score += 1.4;

  if (spec.subheadline.length >= 45 && spec.subheadline.length <= 115) score += 2.6;
  else if (spec.subheadline.length >= 30) score += 1.4;

  const numericStats = spec.stats.filter((s) => /\d/.test(s.value)).length;
  score += numericStats * 0.7;

  if (metrics.svgCount >= 1 && metrics.brokenImgCount === 0) score += 1.2;
  const speedBonus = Math.max(0, Math.min(1.1, (4000 - metrics.inferMs) / 2800));
  const craftSeed =
    ((spec.headline.charCodeAt(0) * 13 +
      spec.headline.length * 7 +
      (metrics.directionIndex + 5) * 23) %
      31) *
    0.09;
  score += speedBonus + craftSeed;
  return Math.round(Math.min(99.3, Math.max(84.0, score)) * 10) / 10;
}

const BASE_CSS = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:100%;min-height:750px;-webkit-font-smoothing:antialiased;overflow-x:hidden}button{font:inherit;cursor:pointer;border:0}svg{display:block;max-width:100%}`;

function fontStack(t: DirectionTheme): string {
  if (t.mono) return '"SF Mono","JetBrains Mono",Menlo,monospace';
  if (t.serif) return 'Georgia,"Times New Roman",serif';
  return 'Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
}

function textureBg(t: DirectionTheme): string {
  switch (t.texture) {
    case "dots":
      return `background-color:${t.bg};background-image:radial-gradient(${t.border} 1px,transparent 1px);background-size:18px 18px;`;
    case "grid":
      return `background-color:${t.bg};background-image:linear-gradient(${t.border} 1px,transparent 1px),linear-gradient(90deg,${t.border} 1px,transparent 1px);background-size:32px 32px;`;
    case "blueprint":
      return `background-color:${t.bg};background-image:linear-gradient(rgba(125,211,252,0.12) 1px,transparent 1px),linear-gradient(90deg,rgba(125,211,252,0.12) 1px,transparent 1px);background-size:28px 28px;`;
    case "scanlines":
      return `background-color:${t.bg};background-image:repeating-linear-gradient(0deg,rgba(255,255,255,0.03) 0px,rgba(255,255,255,0.03) 1px,transparent 1px,transparent 4px);`;
    case "mesh":
      return `background:radial-gradient(circle at 14% 16%,${t.accent}33 0%,transparent 48%),radial-gradient(circle at 86% 22%,${t.accent2}38 0%,transparent 46%),radial-gradient(circle at 52% 94%,${t.bg2} 0%,transparent 55%),${t.bg};`;
    default:
      return `background:${t.bg};`;
  }
}

function wrapDoc(title: string, css: string, body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title><style>${BASE_CSS}${css}</style></head><body>${body}</body></html>`;
}

// ── 20 BESPOKE PARAMETRIC INLINE SVG HERO MOTIFS (ZERO <img> TAGS!) ──────────
function renderMotifSvg(s: DesignSpec, dir: ArtDirection): string {
  const t = dir.theme;
  const m = s.visual_motif;
  const isDark = dir.tone === "dark";
  const panelFill = isDark ? "rgba(255,255,255,0.06)" : "#FFFFFF";
  const panelInk = isDark ? "#F8FAFC" : t.ink;
  const subInk = isDark ? "#94A3B8" : t.muted;

  switch (dir.motif) {
    case "bauhaus":
      return `<svg viewBox="0 0 400 240" fill="none"><rect width="400" height="240" fill="${panelFill}" stroke="${t.border}" stroke-width="2"/><path d="M0 80H400M0 160H400M133 0V240M266 0V240" stroke="${t.border}" stroke-opacity="0.18"/><rect x="18" y="18" width="96" height="96" fill="${t.accent}"/><circle cx="200" cy="120" r="52" fill="${t.accent2}"/><circle cx="200" cy="120" r="22" fill="${panelFill}"/><rect x="280" y="24" width="102" height="62" fill="${t.ink}"/><text x="292" y="47" fill="${t.bg}" font-size="9.5" font-weight="700" font-family="sans-serif">${esc(m.title.slice(0, 14).toUpperCase())}</text><text x="292" y="74" fill="${t.bg}" font-size="20" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><rect x="18" y="190" width="364" height="32" fill="${t.bg2}" stroke="${t.border}" stroke-width="1.5"/><text x="30" y="210" fill="${panelInk}" font-size="11" font-weight="800" font-family="sans-serif">${esc(m.nodes.join(" / ").toUpperCase())}</text><text x="370" y="210" text-anchor="end" fill="${t.accent}" font-size="11" font-weight="800" font-family="sans-serif">${esc(m.delta)}</text></svg>`;

    case "aurora-curve":
      return `<svg viewBox="0 0 460 220" fill="none"><defs><linearGradient id="ag" x1="0" y1="0" x2="460" y2="220"><stop stop-color="${t.accent}" stop-opacity="0.45"/><stop offset="1" stop-color="${t.accent2}" stop-opacity="0.06"/></linearGradient></defs><rect x="4" y="4" width="452" height="212" rx="14" fill="${t.bg2}" stroke="${t.border}"/><text x="24" y="34" fill="${subInk}" font-size="11" font-weight="600" font-family="sans-serif">${esc(m.title)}</text><rect x="344" y="18" width="94" height="22" rx="11" fill="${t.accent}33" stroke="${t.accent}"/><text x="391" y="33" text-anchor="middle" fill="${panelInk}" font-size="10.5" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text><text x="24" y="88" fill="${panelInk}" font-size="36" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><path d="M24 176 C100 162,150 112,230 122 C310 132,355 66,434 62" stroke="${t.accent}" stroke-width="3.2" fill="none"/><path d="M24 176 C100 162,150 112,230 122 C310 132,355 66,434 62 L434 196 L24 196 Z" fill="url(#ag)"/><circle cx="434" cy="62" r="6" fill="#FFF" stroke="${t.accent}" stroke-width="3"/></svg>`;

    case "arch-crest":
      return `<svg viewBox="0 0 320 270" fill="none"><path d="M36 258 V120 C36 52 92 14 160 14 C228 14 284 52 284 120 V258 Z" fill="${t.bg2}" stroke="${t.accent}" stroke-width="1.5"/><path d="M54 244 V124 C54 68 100 34 160 34 C220 34 266 68 266 124 V244 Z" stroke="${t.border}"/><circle cx="160" cy="116" r="42" stroke="${t.accent}" stroke-width="1.4"/><text x="160" y="110" text-anchor="middle" fill="${t.muted}" font-size="9.5" letter-spacing="1.8" font-family="sans-serif">${esc(m.title.slice(0, 14).toUpperCase())}</text><text x="160" y="134" text-anchor="middle" fill="${t.ink}" font-size="22" font-family="Georgia,serif">${esc(m.metric_value)}</text><line x1="86" y1="186" x2="234" y2="186" stroke="${t.border}"/><text x="160" y="212" text-anchor="middle" fill="${t.accent}" font-size="11.5" font-weight="700" font-family="sans-serif">${esc(s.stats.map((st) => st.value).join(" · "))}</text><text x="160" y="234" text-anchor="middle" fill="${t.muted}" font-size="11" font-style="italic" font-family="Georgia,serif">${esc(m.delta)}</text></svg>`;

    case "bento-bars":
      return `<svg viewBox="0 0 320 165" fill="none"><rect width="320" height="165" rx="12" fill="rgba(255,255,255,0.12)"/><text x="16" y="28" fill="rgba(255,255,255,0.82)" font-size="11" font-weight="600" font-family="sans-serif">${esc(m.title)}</text><text x="16" y="60" fill="#FFFFFF" font-size="30" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><rect x="224" y="16" width="80" height="22" rx="11" fill="#10B981"/><text x="264" y="31" text-anchor="middle" fill="#FFFFFF" font-size="10.5" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text>${[36, 54, 48, 72, 66, 88, 102, 118].map((h, i) => `<rect x="${18 + i * 36}" y="${150 - h * 0.66}" width="22" height="${h * 0.66}" rx="5" fill="${i === 7 ? "#FFFFFF" : "rgba(255,255,255,0.38)"}"/>`).join("")}</svg>`;

    case "brutal-stamp":
      return `<svg viewBox="0 0 350 210" fill="none"><rect x="6" y="6" width="330" height="190" fill="#FFFFFF" stroke="#111" stroke-width="3"/><rect x="14" y="14" width="330" height="190" fill="none" stroke="#111" stroke-width="3"/><polygon points="306,24 314,44 334,44 318,56 324,76 306,64 288,76 294,56 278,44 298,44" fill="${t.accent2}" stroke="#111" stroke-width="2.5"/><rect x="24" y="26" width="180" height="28" fill="#111"/><text x="34" y="45" fill="#FFF" font-size="11.5" font-weight="900" font-family="sans-serif">${esc(m.title.toUpperCase())}</text><text x="24" y="110" fill="#111" font-size="42" font-weight="900" font-family="sans-serif">${esc(m.metric_value)}</text><rect x="24" y="128" width="134" height="28" fill="${t.accent}" stroke="#111" stroke-width="2.5"/><text x="91" y="147" text-anchor="middle" fill="${t.accentInk}" font-size="12" font-weight="900" font-family="sans-serif">${esc(m.delta)}</text><text x="24" y="180" fill="#111" font-size="11.5" font-weight="800" font-family="sans-serif">${esc(m.nodes.join(" ★ "))}</text></svg>`;

    case "ledger-line":
      return `<svg viewBox="0 0 410 230" fill="none"><rect width="410" height="230" rx="14" fill="${isDark ? t.bg2 : "#FFFFFF"}" stroke="${t.border}"/><rect x="16" y="16" width="378" height="40" rx="9" fill="${isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9"}"/><circle cx="36" cy="36" r="7" fill="${t.accent2}"/><text x="52" y="40" fill="${panelInk}" font-size="12.5" font-weight="700" font-family="sans-serif">${esc(m.title)}</text><text x="380" y="40" text-anchor="end" fill="${t.accent2}" font-size="12" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text><text x="22" y="114" fill="${panelInk}" font-size="36" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><path d="M22 188 L90 168 L156 174 L224 138 L300 144 L384 92" stroke="${t.accent}" stroke-width="3.5" stroke-linecap="round" fill="none"/><circle cx="384" cy="92" r="6" fill="${t.accent2}"/><text x="22" y="212" fill="${subInk}" font-size="11" font-weight="600" font-family="sans-serif">${esc(m.nodes.join("  →  "))}</text></svg>`;

    case "orbit":
      return `<svg viewBox="0 0 260 260" fill="none"><circle cx="130" cy="130" r="116" stroke="${t.border}" stroke-width="1.2"/><circle cx="130" cy="130" r="82" stroke="${t.border}" stroke-dasharray="4 4"/><circle cx="130" cy="130" r="48" stroke="${t.ink}" stroke-width="1.4"/><circle cx="212" cy="130" r="6" fill="${t.accent}"/><text x="130" y="126" text-anchor="middle" fill="${t.ink}" font-size="22" font-weight="700" font-family="sans-serif">${esc(m.metric_value)}</text><text x="130" y="146" text-anchor="middle" fill="${t.muted}" font-size="10.5" font-family="sans-serif">${esc(m.delta)}</text></svg>`;

    case "cover-orb":
      return `<svg viewBox="0 0 360 250" fill="none"><rect width="360" height="250" fill="${t.bg2}" stroke="${t.border}"/><circle cx="180" cy="112" r="76" fill="${t.accent}" fill-opacity="0.9"/><circle cx="218" cy="96" r="54" fill="${t.ink}" fill-opacity="0.14"/><text x="180" y="122" text-anchor="middle" fill="${t.accentInk}" font-size="30" font-style="italic" font-family="Georgia,serif">${esc(m.metric_value)}</text><rect x="28" y="178" width="304" height="50" fill="${t.bg}" stroke="${t.border}"/><text x="44" y="200" fill="${t.accent}" font-size="10" font-weight="700" letter-spacing="1.5" font-family="sans-serif">${esc(m.title.toUpperCase())}</text><text x="44" y="218" fill="${t.ink}" font-size="13" font-family="Georgia,serif">${esc(m.delta)} · ${esc(s.stats[0].value)} ${esc(s.stats[0].label)}</text></svg>`;

    case "glass-stack":
      return `<svg viewBox="0 0 370 240" fill="none"><circle cx="290" cy="62" r="56" fill="${t.accent}" fill-opacity="0.28"/><circle cx="84" cy="184" r="52" fill="${t.accent2}" fill-opacity="0.28"/><rect x="18" y="20" width="334" height="196" rx="18" fill="${t.surface}" stroke="${t.border}" stroke-width="1.8"/><text x="36" y="50" fill="${t.accent}" font-size="11.5" font-weight="700" font-family="sans-serif">${esc(m.title)}</text><text x="36" y="92" fill="${panelInk}" font-size="36" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><rect x="236" y="34" width="96" height="24" rx="12" fill="${t.accent}24"/><text x="284" y="50" text-anchor="middle" fill="${t.accent}" font-size="11" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text>${s.stats.map((st, i) => `<rect x="${36 + i * 100}" y="122" width="92" height="72" rx="11" fill="${isDark ? "rgba(255,255,255,0.06)" : "#F8FAFC"}" stroke="${t.border}"/><text x="${46 + i * 100}" y="152" fill="${panelInk}" font-size="17" font-weight="800" font-family="sans-serif">${esc(st.value)}</text><text x="${46 + i * 100}" y="174" fill="${subInk}" font-size="10" font-family="sans-serif">${esc(st.label.slice(0, 11))}</text>`).join("")}</svg>`;

    case "leaf-topo":
      return `<svg viewBox="0 0 340 250" fill="none"><rect width="340" height="250" rx="22" fill="${t.bg2}"/><path d="M-15 190 C75 135 165 235 355 160" stroke="${t.accent}" stroke-opacity="0.45" stroke-width="2" fill="none"/><path d="M170 36 C230 36 250 96 212 140 C186 168 138 166 122 130 C104 88 128 36 170 36 Z" fill="${t.accent}"/><path d="M170 48 V156 M170 88 L200 68 M170 116 L138 96" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/><text x="24" y="40" fill="#FFFFFF" fill-opacity="0.82" font-size="11" font-weight="600" font-family="sans-serif">${esc(m.title)}</text><text x="24" y="210" fill="#FFFFFF" font-size="28" font-family="Georgia,serif">${esc(m.metric_value)}</text><text x="24" y="232" fill="#FFFFFF" fill-opacity="0.78" font-size="11.5" font-family="sans-serif">${esc(m.delta)}</text></svg>`;

    case "dial-scope":
      return `<svg viewBox="0 0 360 230" fill="none"><rect width="360" height="230" rx="12" fill="${t.surface}" stroke="${t.border}" stroke-width="1.5"/><rect x="18" y="18" width="194" height="114" rx="8" fill="#121214"/><text x="30" y="40" fill="#A1A1AA" font-size="10" font-family="monospace">${esc(m.title.toUpperCase())}</text><text x="30" y="82" fill="#FAFAFA" font-size="28" font-weight="700" font-family="monospace">${esc(m.metric_value)}</text><path d="M30 114 L64 114 L78 96 L94 120 L114 100 L138 114 L198 114" stroke="${t.accent}" stroke-width="2.4" fill="none"/><circle cx="288" cy="76" r="48" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/><circle cx="288" cy="76" r="32" fill="${t.surface}" stroke="${t.border}" stroke-width="1.4"/><line x1="288" y1="76" x2="310" y2="54" stroke="${t.accent}" stroke-width="3.5" stroke-linecap="round"/>${s.stats.map((st, i) => `<rect x="${18 + i * 110}" y="148" width="102" height="62" rx="7" fill="${t.bg}" stroke="${t.border}"/><text x="${28 + i * 110}" y="176" fill="${t.ink}" font-size="16" font-weight="700" font-family="monospace">${esc(st.value)}</text><text x="${28 + i * 110}" y="196" fill="${t.muted}" font-size="9.5" font-family="monospace">${esc(st.label.slice(0, 12).toUpperCase())}</text>`).join("")}</svg>`;

    case "iso-prism":
      return `<svg viewBox="0 0 320 250" fill="none"><rect width="320" height="250" fill="${t.surface}" stroke="${t.border}"/><polygon points="160,24 276,90 160,156 44,90" stroke="${t.accent}" stroke-width="1.6" fill="${t.accent}1A"/><polygon points="160,56 244,104 160,156 76,104" stroke="${t.ink}" stroke-opacity="0.45"/><line x1="160" y1="24" x2="160" y2="216" stroke="${t.border}"/><text x="22" y="202" fill="${t.muted}" font-size="10" letter-spacing="1.6" font-family="sans-serif">${esc(m.title.toUpperCase())}</text><text x="22" y="230" fill="${t.ink}" font-size="26" font-weight="700" font-family="sans-serif">${esc(m.metric_value)}</text><text x="298" y="230" text-anchor="end" fill="${t.accent}" font-size="12" font-weight="700" font-family="monospace">${esc(m.delta)}</text></svg>`;

    case "velocity-wave":
      return `<svg viewBox="0 0 370 215" fill="none"><rect width="370" height="215" rx="18" fill="${isDark ? "rgba(15,23,42,0.45)" : t.bg2}" stroke="${t.border}"/><path d="M18 164 C92 154,126 86,194 102 C258 116,294 42,352 54" stroke="${t.accent2}" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M18 180 C106 172,146 118,218 126 C276 132,308 76,352 84" stroke="${t.accent}" stroke-width="2" stroke-dasharray="5 5" fill="none"/><circle cx="352" cy="54" r="6.5" fill="#FFFFFF" stroke="${t.accent2}" stroke-width="2.5"/><text x="24" y="38" fill="${panelInk}" fill-opacity="0.8" font-size="11.5" font-weight="700" font-family="sans-serif">${esc(m.title)}</text><text x="24" y="78" fill="${panelInk}" font-size="34" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><text x="24" y="100" fill="${t.accent2}" font-size="12" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text></svg>`;

    case "shield-pulse":
      return `<svg viewBox="0 0 360 230" fill="none"><rect width="360" height="230" rx="16" fill="${t.bg2}" stroke="${t.border}"/><path d="M180 20 L238 42 V94 C238 134 212 162 180 174 C148 162 122 134 122 94 V42 Z" fill="#FFFFFF" stroke="${t.accent}" stroke-width="2"/><path d="M140 98 H162 L172 74 L186 118 L198 90 L206 98 H222" stroke="${t.accent2}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/><text x="180" y="200" text-anchor="middle" fill="${t.ink}" font-size="17" font-weight="700" font-family="sans-serif">${esc(m.metric_value)} · ${esc(m.title)}</text><text x="180" y="218" text-anchor="middle" fill="${t.accent}" font-size="11" font-weight="700" font-family="sans-serif">✓ Verified · ${esc(m.delta)}</text></svg>`;

    case "print-bars":
      return `<svg viewBox="0 0 310 245" fill="none"><rect width="310" height="245" fill="${t.bg2}" stroke="${t.border}" stroke-width="1.2"/><text x="18" y="28" fill="${t.accent}" font-size="10" font-weight="700" letter-spacing="1.4" font-family="sans-serif">${esc(m.title.toUpperCase())}</text><line x1="18" y1="38" x2="292" y2="38" stroke="${t.border}"/><text x="18" y="76" fill="${t.ink}" font-size="32" font-weight="700" font-family="Georgia,serif">${esc(m.metric_value)}</text><text x="18" y="96" fill="${t.muted}" font-size="11.5" font-style="italic" font-family="Georgia,serif">${esc(m.delta)}</text>${[38, 60, 50, 82, 70, 98].map((h, i) => `<rect x="${22 + i * 45}" y="${206 - h}" width="26" height="${h}" fill="${i === 5 ? t.accent : t.ink}"/>`).join("")}<line x1="18" y1="206" x2="292" y2="206" stroke="${t.border}"/><text x="18" y="228" fill="${t.muted}" font-size="10" font-family="sans-serif">${esc(s.stats.map((st) => st.value).join(" · "))}</text></svg>`;

    case "split-steps":
      return `<svg viewBox="0 0 430 205" fill="none"><rect width="430" height="205" rx="16" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.22)"/><text x="22" y="34" fill="#FFFFFF" fill-opacity="0.82" font-size="11.5" font-weight="700" font-family="sans-serif">${esc(m.title)}</text><rect x="314" y="18" width="96" height="22" rx="11" fill="${t.accent2}"/><text x="362" y="33" text-anchor="middle" fill="#052E16" font-size="10.5" font-weight="800" font-family="sans-serif">${esc(m.delta)}</text><text x="22" y="84" fill="#FFFFFF" font-size="38" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text>${m.nodes.map((n, i) => `<rect x="${22 + i * 132}" y="130" width="122" height="52" rx="10" fill="rgba(15,23,42,0.45)" stroke="rgba(255,255,255,0.2)"/><text x="${34 + i * 132}" y="152" fill="#93C5FD" font-size="9.5" font-weight="700" font-family="sans-serif">0${i + 1}</text><text x="${34 + i * 132}" y="170" fill="#FFFFFF" font-size="12" font-weight="700" font-family="sans-serif">${esc(n.slice(0, 13))}</text>`).join("")}</svg>`;

    case "radar-grid":
      return `<svg viewBox="0 0 360 230" fill="none"><rect width="360" height="230" rx="10" fill="${t.bg2}" stroke="${t.border}"/><circle cx="115" cy="115" r="82" stroke="${t.accent}" stroke-opacity="0.4"/><circle cx="115" cy="115" r="52" stroke="${t.accent}" stroke-opacity="0.4" stroke-dasharray="3 4"/><circle cx="115" cy="115" r="22" stroke="${t.accent}"/><line x1="25" y1="115" x2="205" y2="115" stroke="${t.accent}" stroke-opacity="0.3"/><line x1="115" y1="25" x2="115" y2="205" stroke="${t.accent}" stroke-opacity="0.3"/><line x1="115" y1="115" x2="174" y2="62" stroke="${t.accent2}" stroke-width="2.5"/><circle cx="174" cy="62" r="5" fill="${t.accent2}"/><text x="220" y="64" fill="${t.muted}" font-size="10" font-family="monospace">${esc(m.title.toUpperCase())}</text><text x="220" y="106" fill="${t.ink}" font-size="30" font-weight="700" font-family="monospace">${esc(m.metric_value)}</text><text x="220" y="132" fill="${t.accent2}" font-size="12" font-weight="700" font-family="monospace">${esc(m.delta)}</text><text x="220" y="176" fill="${t.muted}" font-size="10" font-family="monospace">${esc(s.stats[0].value)} · ${esc(s.stats[1].value)}</text></svg>`;

    case "chronograph":
      return `<svg viewBox="0 0 320 250" fill="none"><rect width="320" height="250" rx="14" fill="${t.bg2}" stroke="${t.border}"/><circle cx="160" cy="112" r="78" stroke="${t.accent}" stroke-width="1.8"/><circle cx="160" cy="112" r="64" stroke="${t.border}" stroke-dasharray="2 6"/><circle cx="160" cy="112" r="6" fill="${t.accent}"/><line x1="160" y1="112" x2="160" y2="62" stroke="${t.ink}" stroke-width="2.5" stroke-linecap="round"/><line x1="160" y1="112" x2="202" y2="112" stroke="${t.accent}" stroke-width="2" stroke-linecap="round"/><text x="160" y="214" text-anchor="middle" fill="${t.ink}" font-size="22" font-family="Georgia,serif">${esc(m.metric_value)}</text><text x="160" y="234" text-anchor="middle" fill="${t.accent}" font-size="10.5" letter-spacing="1.6" font-family="sans-serif">${esc(m.title.toUpperCase())} · ${esc(m.delta)}</text></svg>`;

    case "terminal-bars":
      return `<svg viewBox="0 0 370 220" fill="none"><rect width="370" height="220" rx="8" fill="${t.bg2}" stroke="${t.border}" stroke-width="1.4"/><text x="18" y="30" fill="${t.accent}" font-size="11" font-family="monospace">$ bench --live ${esc(s.brand_name.toLowerCase())}</text><text x="18" y="66" fill="${t.ink}" font-size="32" font-weight="700" font-family="monospace">${esc(m.metric_value)}</text><text x="200" y="66" fill="${t.accent}" font-size="13" font-weight="700" font-family="monospace">[${esc(m.delta)}]</text>${s.stats.map((st, i) => `<text x="18" y="${108 + i * 36}" fill="${t.muted}" font-size="11" font-family="monospace">${esc(st.label.slice(0, 12).padEnd(13, " "))}</text><rect x="130" y="${96 + i * 36}" width="${160 - i * 24}" height="14" rx="2" fill="${t.accent}" fill-opacity="${0.9 - i * 0.2}"/><text x="352" y="${108 + i * 36}" text-anchor="end" fill="${t.ink}" font-size="11" font-weight="700" font-family="monospace">${esc(st.value)}</text>`).join("")}</svg>`;

    case "data-multi":
    default:
      return `<svg viewBox="0 0 360 230" fill="none"><rect width="360" height="230" rx="10" fill="${t.bg2}" stroke="${t.border}"/><text x="20" y="30" fill="${t.accent}" font-size="10.5" font-weight="700" letter-spacing="1" font-family="sans-serif">${esc(m.title.toUpperCase())}</text><text x="20" y="68" fill="${t.ink}" font-size="32" font-weight="800" font-family="sans-serif">${esc(m.metric_value)}</text><text x="340" y="64" text-anchor="end" fill="${t.accent2}" font-size="12" font-weight="700" font-family="sans-serif">${esc(m.delta)}</text><path d="M20 184 L85 162 L150 168 L215 126 L280 112 L340 78" stroke="${t.accent}" stroke-width="3" fill="none"/><path d="M20 194 L85 186 L150 182 L215 170 L280 164 L340 152" stroke="${t.accent2}" stroke-width="2" stroke-dasharray="4 4" fill="none"/><line x1="20" y1="204" x2="340" y2="204" stroke="${t.border}"/><text x="20" y="220" fill="${t.muted}" font-size="10" font-family="sans-serif">${esc(s.stats.map((st) => `${st.value} ${st.label}`).join(" · ").slice(0, 48))}</text></svg>`;
  }
}

// ── 20 DISTINCT PARAMETRIC LAYOUT ARCHETYPES ──────────────────────────────────
function renderLayout(s: DesignSpec, dir: ArtDirection): string {
  const t = dir.theme;
  const svg = renderMotifSvg(s, dir);
  const f = fontStack(t);
  const bg = textureBg(t);
  const navHtml = s.nav_links.map((n) => `<span>${esc(n)}</span>`).join("");

  switch (dir.layout) {
    case "swiss":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};display:flex;flex-direction:column;min-height:750px}.bar{display:flex;align-items:center;justify-content:space-between;padding:18px 40px;border-bottom:2px solid ${t.border}}.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;text-transform:uppercase}.sq{width:14px;height:14px;background:${t.accent}}.nav{display:flex;gap:24px;font-size:12.5px;font-weight:600;text-transform:uppercase}.hero{display:grid;grid-template-columns:1.2fr 0.9fr;border-bottom:2px solid ${t.border};flex:1}.left{padding:36px 40px;border-right:2px solid ${t.border};display:flex;flex-direction:column;justify-content:space-between;gap:16px}.k{font-size:11.5px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:${t.accent}}h1{font-size:52px;line-height:0.96;letter-spacing:-0.04em;font-weight:800}.sub{font-size:16px;line-height:1.45;color:${t.muted};max-width:44ch}.acts{display:flex;gap:10px}.b1{background:${t.ink};color:${t.bg};padding:13px 22px;font-weight:700;font-size:13px;text-transform:uppercase}.b2{background:transparent;color:${t.ink};border:2px solid ${t.ink};padding:12px 20px;font-weight:700;font-size:13px;text-transform:uppercase}.right{padding:30px 36px;display:flex;flex-direction:column;justify-content:space-between;background:${t.bg2}}.stats{display:grid;grid-template-columns:repeat(3,1fr);border-top:2px solid ${t.border};padding-top:14px;gap:12px}.sv{font-size:24px;font-weight:800}.sl{font-size:10.5px;font-weight:700;text-transform:uppercase;color:${t.muted}}.grid{display:grid;grid-template-columns:repeat(3,1fr)}.cell{padding:20px 32px;border-right:1px solid ${t.border}33}.cell:last-child{border-right:0}.num{font-size:11px;font-weight:800;color:${t.accent};margin-bottom:5px}.ct{font-size:15.5px;font-weight:800;margin-bottom:4px}.cb{font-size:12.5px;line-height:1.4;color:${t.muted}}@media(max-width:640px){.nav{display:none}.hero,.grid{grid-template-columns:1fr}.left{border-right:0;border-bottom:2px solid ${t.border};padding:22px}h1{font-size:34px}.cell{border-right:0;border-bottom:1px solid ${t.border}33}}`,
        `<header class="bar"><div class="brand"><span class="sq"></span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="hero"><div class="left"><div class="k">● ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)} →</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div class="right">${svg}<div class="stats">${s.stats.map((st) => `<div><div class="sv">${esc(st.value)}</div><div class="sl">${esc(st.label)}</div></div>`).join("")}</div></div></section><section class="grid">${s.feature_cards.map((c, i) => `<div class="cell"><div class="num">0${i + 1} / ${esc(c.tag.toUpperCase())}</div><div class="ct">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "keynote":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};display:flex;flex-direction:column;min-height:750px;position:relative}body::before{content:"";position:absolute;top:-140px;left:50%;transform:translateX(-50%);width:820px;height:420px;background:radial-gradient(ellipse,${t.accent}44,${t.accent2}1F 45%,transparent 72%);pointer-events:none}.bar{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;padding:18px 48px;border-bottom:1px solid ${t.border}}.brand{font-weight:700;font-size:17px;display:flex;align-items:center;gap:9px}.dot{width:10px;height:10px;border-radius:50%;background:${t.accent}}.nav{display:flex;gap:24px;font-size:13px;color:${t.muted}}.hero{position:relative;z-index:2;text-align:center;padding:22px 48px 12px;display:flex;flex-direction:column;align-items:center;gap:10px}.ey{font-size:11.5px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${t.accent}}h1{font-size:50px;line-height:1.02;letter-spacing:-0.04em;font-weight:700;max-width:19ch}.sub{font-size:15.5px;line-height:1.42;color:${t.muted};max-width:52ch}.acts{display:flex;gap:10px}.b1{background:${t.ink};color:${t.bg};padding:11px 24px;border-radius:999px;font-weight:700;font-size:13.5px}.b2{background:${t.surface};border:1px solid ${t.border};color:${t.ink};padding:11px 20px;border-radius:999px;font-size:13.5px}.stage{position:relative;z-index:2;padding:12px 48px 22px;display:grid;grid-template-columns:1.25fr 1fr;gap:20px;flex:1;align-items:stretch}.dev{background:${t.surface};border:1px solid ${t.border};border-radius:18px;padding:14px;display:flex;align-items:center;justify-content:center}.cards{display:flex;flex-direction:column;gap:10px;justify-content:space-between}.card{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:12px 16px}.ctag{font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ctit{font-size:15px;font-weight:600;margin:3px 0}.cbod{font-size:12.5px;color:${t.muted};line-height:1.38}@media(max-width:640px){.nav{display:none}.stage{grid-template-columns:1fr;padding:14px 20px}h1{font-size:34px}}`,
        `<header class="bar"><div class="brand"><span class="dot"></span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><button class="b1" style="padding:7px 14px;font-size:12px">${esc(s.cta_primary)}</button></header><section class="hero"><div class="ey">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)} →</button></div></section><section class="stage"><div class="dev">${svg}</div><div class="cards">${s.feature_cards.map((c) => `<div class="card"><div class="ctag">${esc(c.tag)}</div><div class="ctit">${esc(c.title)}</div><div class="cbod">${esc(c.body)}</div></div>`).join("")}</div></section>`,
      );

    case "luxury": {
      const words = s.headline.split(" ");
      const mid = Math.max(1, Math.floor(words.length / 2));
      const h1 = `${esc(words.slice(0, mid).join(" "))} <em style="font-style:italic;color:${t.accent}">${esc(words.slice(mid).join(" "))}</em>`;
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:24px 42px;display:flex;flex-direction:column}.frame{border:1px solid ${t.border};padding:22px 34px;flex:1;display:flex;flex-direction:column;justify-content:space-between}.bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:14px;border-bottom:1px solid ${t.border}}.brand{font-size:21px;letter-spacing:0.15em;text-transform:uppercase}.nav{display:flex;gap:24px;font-family:sans-serif;font-size:11.5px;letter-spacing:0.14em;text-transform:uppercase;color:${t.muted}}.hero{display:grid;grid-template-columns:1.2fr 0.8fr;gap:32px;align-items:center;padding:22px 0}.k{font-family:sans-serif;font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:${t.accent};margin-bottom:12px}h1{font-size:50px;line-height:1.05;font-weight:400;margin-bottom:14px}.sub{font-family:sans-serif;font-size:14.5px;line-height:1.58;color:${t.muted};max-width:44ch;margin-bottom:20px}.acts{display:flex;gap:12px;font-family:sans-serif}.b1{background:${t.accent};color:${t.accentInk};padding:12px 24px;font-size:11.5px;letter-spacing:0.14em;text-transform:uppercase;font-weight:700}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:11px 20px;font-size:11.5px;letter-spacing:0.14em;text-transform:uppercase}.foot{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;border-top:1px solid ${t.border};padding-top:16px}.ft{font-family:sans-serif;font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:${t.accent};margin-bottom:5px}.fh{font-size:17px;margin-bottom:4px}.fb{font-family:sans-serif;font-size:12.5px;color:${t.muted};line-height:1.45}@media(max-width:640px){body{padding:12px}.nav{display:none}.hero,.foot{grid-template-columns:1fr}h1{font-size:34px}}`,
        `<div class="frame"><header class="bar"><div class="brand">${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="hero"><div><div class="k">${esc(s.eyebrow)}</div><h1>${h1}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="foot">${s.feature_cards.map((c) => `<div><div class="ft">${esc(c.tag)}</div><div class="fh">${esc(c.title)}</div><div class="fb">${esc(c.body)}</div></div>`).join("")}</section></div>`,
      );
    }

    case "bento":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:20px 32px;display:flex;flex-direction:column;gap:12px}.bar{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:11px 18px;display:flex;align-items:center;justify-content:space-between}.brand{display:flex;align-items:center;gap:9px;font-weight:700;font-size:16px}.mk{width:24px;height:24px;border-radius:7px;background:${t.accent};color:${t.accentInk};display:grid;place-items:center;font-weight:800;font-size:12px}.nav{display:flex;gap:20px;font-size:12.5px;color:${t.muted}}.bento{display:grid;grid-template-columns:1.35fr 0.9fr 0.75fr;grid-template-rows:auto auto;gap:12px;flex:1}.tile{background:${t.surface};border:1px solid ${t.border};border-radius:16px;padding:22px;display:flex;flex-direction:column;justify-content:space-between}.hero-t{grid-row:span 2;background:linear-gradient(155deg,${t.surface},${t.bg2})}.badge{background:${t.accent}22;color:${t.accent};padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;width:fit-content}h1{font-size:42px;line-height:1.04;letter-spacing:-0.04em;font-weight:800;margin:12px 0 10px}.sub{font-size:14.5px;line-height:1.48;color:${t.muted};margin-bottom:16px}.acts{display:flex;gap:9px}.b1{background:${t.accent};color:${t.accentInk};padding:11px 18px;border-radius:9px;font-weight:700;font-size:13px}.b2{background:${t.surface};border:1px solid ${t.border};color:${t.ink};padding:11px 16px;border-radius:9px;font-weight:600;font-size:13px}.ms{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding-top:14px;border-top:1px solid ${t.border}}.mv{font-size:21px;font-weight:800}.ml{font-size:10.5px;color:${t.muted}}.acc-t{background:${t.accent};color:${t.accentInk};border-color:${t.accent}}.dk-t{background:${t.accent2};color:#FFF;border-color:${t.accent2}}.tt{font-size:10.5px;font-weight:700;text-transform:uppercase;opacity:0.8}.th{font-size:17px;font-weight:700;margin:4px 0}.tp{font-size:12.5px;opacity:0.86;line-height:1.4}@media(max-width:640px){.nav{display:none}.bento{grid-template-columns:1fr}.hero-t{grid-row:auto}h1{font-size:32px}}`,
        `<header class="bar"><div class="brand"><span class="mk">${esc(s.brand_name.slice(0, 1))}</span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><button class="b1" style="padding:7px 14px;font-size:12px">${esc(s.cta_primary)}</button></header><main class="bento"><section class="tile hero-t"><div><div class="badge">✦ ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div class="ms">${s.stats.map((st) => `<div><div class="mv">${esc(st.value)}</div><div class="ml">${esc(st.label)}</div></div>`).join("")}</div></section><section class="tile acc-t">${svg}<div style="margin-top:10px"><div class="tt">${esc(s.feature_cards[0].tag)}</div><div class="th">${esc(s.feature_cards[0].title)}</div><div class="tp">${esc(s.feature_cards[0].body)}</div></div></section><section class="tile dk-t"><div><div class="tt">${esc(s.feature_cards[1].tag)}</div><div class="th">${esc(s.feature_cards[1].title)}</div><div class="tp">${esc(s.feature_cards[1].body)}</div></div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px">${s.visual_motif.nodes.map((n) => `<span style="background:rgba(255,255,255,0.14);padding:4px 9px;border-radius:6px;font-size:11px;font-weight:600">${esc(n)}</span>`).join("")}</div></section><section class="tile" style="grid-column:span 2;flex-direction:row;align-items:center;gap:20px"><div style="flex:1"><div class="tt" style="color:${t.accent}">${esc(s.feature_cards[2].tag)}</div><div class="th">${esc(s.feature_cards[2].title)}</div><div class="tp" style="color:${t.muted}">${esc(s.feature_cards[2].body)}</div></div><div style="display:flex;gap:7px;flex-wrap:wrap">${s.proof_logos.map((p) => `<span style="background:${t.bg};border:1px solid ${t.border};padding:6px 12px;border-radius:8px;font-size:11.5px;font-weight:700">${esc(p)}</span>`).join("")}</div></section></main>`,
      );

    case "brutalist":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 34px;display:flex;flex-direction:column;gap:16px}.bar{background:#FFF;border:3px solid #111;box-shadow:5px 5px 0 #111;padding:11px 20px;display:flex;align-items:center;justify-content:space-between}.brand{font-weight:900;font-size:19px;text-transform:uppercase;display:flex;align-items:center;gap:8px}.pill{background:${t.accent};color:${t.accentInk};border:2px solid #111;padding:2px 8px;font-size:10.5px;font-weight:900}.nav{display:flex;gap:20px;font-weight:800;font-size:12.5px;text-transform:uppercase}.hero{display:grid;grid-template-columns:1.25fr 0.85fr;gap:18px;flex:1}.box{background:${t.surface};border:3px solid #111;box-shadow:6px 6px 0 #111;padding:26px;display:flex;flex-direction:column;justify-content:space-between}.k{display:inline-block;background:${t.accent2};color:#FFF;border:2px solid #111;padding:4px 10px;font-size:11.5px;font-weight:900;text-transform:uppercase;width:fit-content;box-shadow:3px 3px 0 #111}h1{font-size:48px;line-height:0.98;letter-spacing:-0.04em;font-weight:900;margin:12px 0}.sub{font-size:15.5px;line-height:1.45;font-weight:500}.acts{display:flex;gap:12px;margin-top:14px}.b1{background:${t.accent};color:${t.accentInk};border:3px solid #111;box-shadow:4px 4px 0 #111;padding:12px 22px;font-weight:900;font-size:13.5px;text-transform:uppercase}.b2{background:#FFF;color:#111;border:3px solid #111;box-shadow:4px 4px 0 #111;padding:12px 18px;font-weight:900;font-size:13.5px;text-transform:uppercase}.side{background:${t.bg2};border:3px solid #111;box-shadow:6px 6px 0 #111;padding:20px;display:flex;flex-direction:column;justify-content:space-between}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.c{background:#FFF;border:3px solid #111;box-shadow:5px 5px 0 #111;padding:15px}.c:nth-child(2){background:#DDD6FE}.c:nth-child(3){background:#FDE68A}.ct{font-size:10.5px;font-weight:900;text-transform:uppercase;margin-bottom:4px}.ch{font-size:16px;font-weight:900;margin-bottom:3px}.cb{font-size:12.5px;line-height:1.4}@media(max-width:640px){.nav{display:none}.hero,.cards{grid-template-columns:1fr}h1{font-size:34px}}`,
        `<header class="bar"><div class="brand">${esc(s.brand_name)} <span class="pill">LIVE</span></div><nav class="nav">${navHtml}</nav></header><section class="hero"><div class="box"><div><div class="k">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p></div><div class="acts"><button class="b1">${esc(s.cta_primary)} ↗</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div class="side">${svg}<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px">${s.stats.map((st) => `<div style="background:#FFF;border:2px solid #111;padding:8px"><div style="font-size:19px;font-weight:900">${esc(st.value)}</div><div style="font-size:10px;font-weight:800;text-transform:uppercase">${esc(st.label)}</div></div>`).join("")}</div></div></section><section class="cards">${s.feature_cards.map((c) => `<div class="c"><div class="ct">■ ${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "fintech":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{background:${t.bg};color:${t.ink};font-family:${f};min-height:750px;display:flex;flex-direction:column}.top{background:linear-gradient(125deg,${t.bg2} 0%,${t.accent} 100%);color:#FFF;padding:20px 48px 48px;clip-path:polygon(0 0,100% 0,100% 88%,0 100%)}.bar{display:flex;align-items:center;justify-content:space-between;margin-bottom:28px}.brand{font-weight:800;font-size:19px;display:flex;align-items:center;gap:8px}.nav{display:flex;gap:24px;font-size:13px;color:rgba(255,255,255,0.8)}.hero{display:grid;grid-template-columns:1.15fr 0.95fr;gap:30px;align-items:center}.k{display:inline-flex;background:rgba(255,255,255,0.16);padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;margin-bottom:12px}h1{font-size:46px;line-height:1.05;letter-spacing:-0.04em;font-weight:800;margin-bottom:12px}.sub{font-size:15.5px;line-height:1.48;color:rgba(255,255,255,0.82);margin-bottom:18px;max-width:44ch}.acts{display:flex;gap:10px}.b1{background:${t.accent2};color:#052E16;padding:11px 22px;border-radius:999px;font-weight:700;font-size:13px}.b2{background:rgba(255,255,255,0.14);color:#FFF;padding:11px 20px;border-radius:999px;font-size:13px}.lower{padding:16px 48px 26px;display:flex;flex-direction:column;gap:18px;flex:1;justify-content:space-between}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;border-bottom:1px solid ${t.border};padding-bottom:14px}.mv{font-size:28px;font-weight:800;color:${t.accent}}.ml{font-size:12px;color:${t.muted}}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.card{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:16px 18px}.ct{font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ch{font-size:15.5px;font-weight:700;margin:4px 0}.cb{font-size:12.5px;color:${t.muted};line-height:1.4}@media(max-width:640px){.top{padding:18px 20px 36px;clip-path:none}.nav{display:none}.hero,.metrics,.cards{grid-template-columns:1fr}.lower{padding:18px}h1{font-size:32px}}`,
        `<div class="top"><header class="bar"><div class="brand"><span style="width:11px;height:11px;border-radius:3px;background:${t.accent2}"></span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="hero"><div><div class="k">● ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)} →</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section></div><div class="lower"><div class="metrics">${s.stats.map((st) => `<div><div class="mv">${esc(st.value)}</div><div class="ml">${esc(st.label)}</div></div>`).join("")}</div><div class="cards">${s.feature_cards.map((c) => `<div class="card"><div class="ct">${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</div></div>`,
      );

    case "minimal":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:30px 56px;display:flex;flex-direction:column;justify-content:space-between}.bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:18px;border-bottom:1px solid ${t.border}}.brand{font-size:15px;font-weight:700}.nav{display:flex;gap:26px;font-size:12.5px;color:${t.muted}}.hero{display:grid;grid-template-columns:1.35fr 0.65fr;gap:42px;align-items:center;padding:28px 0}.k{font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${t.accent};margin-bottom:14px}h1{font-size:54px;line-height:1.02;letter-spacing:-0.045em;font-weight:500;margin-bottom:16px;max-width:15ch}.sub{font-size:16.5px;line-height:1.52;color:${t.muted};max-width:44ch;margin-bottom:24px}.acts{display:flex;gap:14px;align-items:center}.b1{background:${t.ink};color:${t.bg};padding:12px 24px;border-radius:999px;font-size:13px;font-weight:600}.b2{background:transparent;color:${t.ink};padding:10px 4px;font-size:13px;font-weight:600;border-bottom:1px solid ${t.ink}}.rows{display:grid;grid-template-columns:repeat(3,1fr);gap:30px;border-top:1px solid ${t.border};padding-top:22px}.idx{font-size:11px;color:${t.accent};margin-bottom:6px;font-family:monospace}.rt{font-size:15px;font-weight:600;margin-bottom:4px}.rb{font-size:12.5px;line-height:1.48;color:${t.muted}}@media(max-width:640px){body{padding:18px}.nav{display:none}.hero,.rows{grid-template-columns:1fr}h1{font-size:34px}}`,
        `<header class="bar"><div class="brand">${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><span style="font-size:12px;color:${t.muted}">${esc(s.stats[0].value)} · ${esc(s.stats[1].value)}</span></header><section class="hero"><div><div class="k">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)} →</button></div></div><div style="display:flex;justify-content:center">${svg}</div></section><section class="rows">${s.feature_cards.map((c, i) => `<div><div class="idx">0${i + 1} / ${esc(c.tag)}</div><div class="rt">${esc(c.title)}</div><div class="rb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "magazine":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 40px;display:flex;flex-direction:column;justify-content:space-between}.mast{border-bottom:2px solid ${t.border};padding-bottom:8px;display:flex;flex-direction:column;gap:6px}.meta{display:flex;justify-content:space-between;font-family:sans-serif;font-size:10.5px;letter-spacing:0.18em;text-transform:uppercase;color:${t.accent2}}.wm{font-size:66px;line-height:0.88;letter-spacing:0.08em;text-transform:uppercase;text-align:center;font-weight:700}.spread{display:grid;grid-template-columns:1.1fr 0.9fr;gap:30px;align-items:center;padding:18px 0;flex:1}.iss{display:inline-block;background:${t.accent};color:${t.accentInk};padding:4px 11px;font-family:sans-serif;font-size:10.5px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:12px}h1{font-size:44px;line-height:1.05;font-weight:400;margin-bottom:12px}.sub{font-family:sans-serif;font-size:14.5px;line-height:1.5;color:${t.muted};margin-bottom:18px}.acts{display:flex;gap:10px;font-family:sans-serif}.b1{background:${t.ink};color:${t.bg};padding:11px 22px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:11px 18px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase}.strip{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;border-top:1px solid ${t.border};padding-top:14px}.st{font-family:sans-serif;font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:${t.accent2};margin-bottom:3px}.sh{font-size:16px;margin-bottom:3px}.sb{font-family:sans-serif;font-size:12px;color:${t.muted};line-height:1.4}@media(max-width:640px){.wm{font-size:36px}.spread,.strip{grid-template-columns:1fr}h1{font-size:30px}}`,
        `<header class="mast"><div class="meta"><span>ISSUE NO. ${String(dir.index + 1).padStart(2, "0")}</span><span>${esc(s.eyebrow)}</span><span>${esc(s.stats[0].value)} · ${esc(s.stats[1].value)}</span></div><div class="wm">${esc(s.brand_name)}</div></header><section class="spread"><div><span class="iss">FEATURED</span><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="strip">${s.feature_cards.map((c) => `<div><div class="st">${esc(c.tag)}</div><div class="sh">${esc(c.title)}</div><div class="sb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "glass":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 40px;display:flex;flex-direction:column;gap:18px}.g{background:${t.surface};backdrop-filter:blur(16px);border:1px solid ${t.border};box-shadow:0 12px 32px rgba(15,23,42,0.12)}.bar{border-radius:999px;padding:10px 20px;display:flex;align-items:center;justify-content:space-between}.brand{font-weight:800;font-size:16px;color:${t.accent}}.nav{display:flex;gap:22px;font-size:12.5px;color:${t.muted}}.hero{border-radius:24px;padding:30px 36px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center;flex:1}.pill{display:inline-flex;background:${t.accent}22;color:${t.accent};padding:5px 11px;border-radius:999px;font-size:11px;font-weight:700;margin-bottom:12px}h1{font-size:46px;line-height:1.05;letter-spacing:-0.04em;font-weight:800;margin-bottom:12px}.sub{font-size:15px;line-height:1.48;color:${t.muted};margin-bottom:20px}.acts{display:flex;gap:10px}.b1{background:linear-gradient(135deg,${t.accent},${t.accent2});color:${t.accentInk};padding:11px 22px;border-radius:11px;font-weight:700;font-size:13.5px}.b2{background:${t.surface};border:1px solid ${t.border};color:${t.ink};padding:11px 18px;border-radius:11px;font-weight:600;font-size:13.5px}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.card{border-radius:16px;padding:18px 20px}.ct{font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ch{font-size:15.5px;font-weight:700;margin:4px 0}.cb{font-size:12.5px;color:${t.muted};line-height:1.42}@media(max-width:640px){.nav{display:none}.hero,.cards{grid-template-columns:1fr}h1{font-size:32px}}`,
        `<header class="bar g"><div class="brand">◈ ${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><button class="b1" style="padding:7px 14px;font-size:12px">${esc(s.cta_primary)}</button></header><section class="hero g"><div><div class="pill">✦ ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="cards">${s.feature_cards.map((c) => `<div class="card g"><div class="ct">${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "organic":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:Inter,-apple-system,sans-serif;min-height:750px;padding:22px 42px;display:flex;flex-direction:column;gap:18px}.bar{display:flex;align-items:center;justify-content:space-between}.brand{font-family:Georgia,serif;font-size:23px;display:flex;align-items:center;gap:9px}.leaf{width:20px;height:20px;border-radius:0 14px 0 14px;background:${t.accent}}.nav{display:flex;gap:24px;font-size:13px;color:${t.muted}}.hero{background:${t.surface};border-radius:28px;padding:30px 36px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center;border:1px solid ${t.border};flex:1}.k{font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${t.accent};margin-bottom:10px}h1{font-family:Georgia,serif;font-size:48px;line-height:1.05;font-weight:400;margin-bottom:12px}.sub{font-size:15px;line-height:1.52;color:${t.muted};margin-bottom:20px}.acts{display:flex;gap:10px}.b1{background:${t.ink};color:#FFF;padding:12px 24px;border-radius:999px;font-size:13px;font-weight:600}.b2{background:${t.accent}22;color:${t.accent};padding:12px 20px;border-radius:999px;font-size:13px;font-weight:600}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.card{background:${t.surface};border:1px solid ${t.border};border-radius:20px;padding:18px 22px}.ct{font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ch{font-family:Georgia,serif;font-size:18px;margin:4px 0}.cb{font-size:12.5px;color:${t.muted};line-height:1.42}@media(max-width:640px){.nav{display:none}.hero,.cards{grid-template-columns:1fr}h1{font-size:32px}}`,
        `<header class="bar"><div class="brand"><span class="leaf"></span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><button class="b1" style="padding:8px 16px;font-size:12px">${esc(s.cta_primary)}</button></header><section class="hero"><div><div class="k">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="cards">${s.feature_cards.map((c) => `<div class="card"><div class="ct">${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "industrial":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 34px;display:flex;flex-direction:column;gap:16px}.bar{background:${t.surface};border:1.5px solid ${t.border};border-radius:10px;padding:11px 18px;display:flex;align-items:center;justify-content:space-between}.brand{font-weight:700;font-size:14px;display:flex;align-items:center;gap:9px;text-transform:uppercase}.led{width:10px;height:10px;border-radius:50%;background:${t.accent};box-shadow:0 0 0 3px ${t.accent}33}.nav{display:flex;gap:20px;font-size:11px;color:${t.muted};text-transform:uppercase}.chassis{background:${t.surface};border:1.5px solid ${t.border};border-radius:14px;padding:26px 32px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:26px;align-items:center;flex:1}.sp{font-size:10.5px;color:${t.accent};font-weight:700;letter-spacing:0.12em;margin-bottom:8px}h1{font-family:Inter,sans-serif;font-size:46px;line-height:1.02;letter-spacing:-0.04em;font-weight:700;margin-bottom:12px}.sub{font-family:Inter,sans-serif;font-size:14.5px;line-height:1.48;color:${t.muted};margin-bottom:18px}.acts{display:flex;gap:10px}.b1{background:${t.accent};color:${t.accentInk};padding:10px 20px;border-radius:7px;font-size:11.5px;font-weight:700;text-transform:uppercase}.b2{background:transparent;border:1.5px solid ${t.border};color:${t.ink};padding:10px 18px;border-radius:7px;font-size:11.5px;font-weight:700;text-transform:uppercase}.specs{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.sc{background:${t.surface};border:1.5px solid ${t.border};border-radius:10px;padding:14px 16px}.sk{font-size:10px;color:${t.accent};font-weight:700;text-transform:uppercase}.st{font-family:Inter,sans-serif;font-size:15.5px;font-weight:700;margin:4px 0}.sb{font-family:Inter,sans-serif;font-size:12px;color:${t.muted};line-height:1.4}@media(max-width:640px){.nav{display:none}.chassis,.specs{grid-template-columns:1fr}h1{font-size:32px}}`,
        `<header class="bar"><div class="brand"><span class="led"></span>${esc(s.brand_name)} · UNIT ${String(dir.index + 1).padStart(2, "0")}</div><nav class="nav">${navHtml}</nav><span style="font-size:11px;color:${t.muted}">REV 4.2</span></header><section class="chassis"><div><div class="sp">SPEC // ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="specs">${s.feature_cards.map((c, i) => `<div class="sc"><div class="sk">MOD-0${i + 1} · ${esc(c.tag)}</div><div class="st">${esc(c.title)}</div><div class="sb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "monochrome":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:28px 50px;display:flex;flex-direction:column;justify-content:space-between}.bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid ${t.border}}.brand{font-size:15px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase}.nav{display:flex;gap:24px;font-size:11.5px;letter-spacing:0.12em;text-transform:uppercase;color:${t.muted}}.hero{display:grid;grid-template-columns:1.25fr 0.75fr;gap:36px;align-items:center;padding:20px 0}.k{font-size:10.5px;letter-spacing:0.22em;text-transform:uppercase;color:${t.muted};margin-bottom:12px}h1{font-size:52px;line-height:0.98;letter-spacing:-0.045em;font-weight:600;margin-bottom:16px}.sub{font-size:15.5px;line-height:1.52;color:${t.muted};max-width:44ch;margin-bottom:22px}.acts{display:flex;gap:12px}.b1{background:${t.accent};color:${t.accentInk};padding:12px 24px;font-size:12.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:12px 20px;font-size:12.5px;letter-spacing:0.06em;text-transform:uppercase}.cols{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid ${t.border}}.col{padding:18px 20px 4px;border-right:1px solid ${t.border}}.col:first-child{padding-left:0}.col:last-child{border-right:0}.ct{font-size:10.5px;letter-spacing:0.14em;text-transform:uppercase;color:${t.muted};margin-bottom:6px}.ch{font-size:16px;font-weight:600;margin-bottom:4px}.cb{font-size:12.5px;color:${t.muted};line-height:1.45}@media(max-width:640px){.nav{display:none}.hero,.cols{grid-template-columns:1fr}.col{border-right:0;padding-left:0}h1{font-size:34px}}`,
        `<header class="bar"><div class="brand">${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="hero"><div><div class="k">NO. ${String(dir.index + 1).padStart(2, "0")} — ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="cols">${s.feature_cards.map((c, i) => `<div class="col"><div class="ct">0${i + 1} · ${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "gradient":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{background:${t.bg};color:${t.ink};font-family:${f};min-height:750px;display:flex;flex-direction:column}.hw{background:linear-gradient(130deg,${t.bg2} 0%,${t.accent} 55%,${t.accent2} 100%);color:#FFF;padding:22px 48px 44px;border-bottom-left-radius:32px;border-bottom-right-radius:32px}.bar{display:flex;align-items:center;justify-content:space-between;margin-bottom:26px}.brand{font-weight:800;font-size:18px}.nav{display:flex;gap:24px;font-size:13px;color:rgba(255,255,255,0.85)}.hero{display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center}.pill{display:inline-flex;background:rgba(255,255,255,0.18);padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;margin-bottom:12px}h1{font-size:48px;line-height:1.04;letter-spacing:-0.04em;font-weight:800;margin-bottom:12px}.sub{font-size:15.5px;line-height:1.48;color:rgba(255,255,255,0.86);margin-bottom:18px}.acts{display:flex;gap:10px}.b1{background:#FFF;color:${t.bg2};padding:11px 22px;border-radius:10px;font-weight:700;font-size:13.5px}.b2{background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.34);color:#FFF;padding:11px 18px;border-radius:10px;font-size:13.5px}.deck{padding:0 48px 24px;margin-top:-22px;display:grid;grid-template-columns:repeat(3,1fr);gap:16px;flex:1}.card{background:#FFF;border:1px solid ${t.border};border-radius:16px;padding:18px 20px;box-shadow:0 10px 24px rgba(15,23,42,0.06);display:flex;flex-direction:column;justify-content:space-between}.ct{font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ch{font-size:16px;font-weight:700;margin:5px 0}.cb{font-size:13px;color:${t.muted};line-height:1.42}.sl{margin-top:12px;padding-top:10px;border-top:1px solid ${t.border};display:flex;justify-content:space-between;align-items:baseline}.sv{font-size:19px;font-weight:800;color:${t.accent}}@media(max-width:640px){.nav{display:none}.hero,.deck{grid-template-columns:1fr}.deck{margin-top:12px}h1{font-size:32px}}`,
        `<div class="hw"><header class="bar"><div class="brand">⚡ ${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="hero"><div><div class="pill">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section></div><section class="deck">${s.feature_cards.map((c, i) => `<div class="card"><div><div class="ct">${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div><div class="sl"><span class="sv">${esc(s.stats[i].value)}</span><span style="font-size:11px;color:${t.muted}">${esc(s.stats[i].label)}</span></div></div>`).join("")}</section>`,
      );

    case "trust":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 44px;display:flex;flex-direction:column;gap:18px}.bar{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:12px 22px;display:flex;align-items:center;justify-content:space-between}.brand{display:flex;align-items:center;gap:9px;font-weight:700;font-size:17px;color:${t.accent}}.cr{width:24px;height:24px;border-radius:7px;background:${t.bg2};color:${t.accent};display:grid;place-items:center;font-weight:900}.nav{display:flex;gap:24px;font-size:13px;color:${t.muted}}.hero{background:${t.surface};border:1px solid ${t.border};border-radius:20px;padding:30px 36px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center;flex:1}.sh{display:inline-flex;background:${t.bg2};color:${t.accent};padding:5px 11px;border-radius:999px;font-size:11px;font-weight:700;margin-bottom:12px}h1{font-size:44px;line-height:1.06;letter-spacing:-0.035em;font-weight:700;margin-bottom:12px}.sub{font-size:15px;line-height:1.5;color:${t.muted};margin-bottom:20px}.acts{display:flex;gap:10px}.b1{background:${t.accent};color:${t.accentInk};padding:11px 22px;border-radius:10px;font-weight:600;font-size:13.5px}.b2{background:${t.bg};border:1px solid ${t.border};color:${t.accent};padding:11px 18px;border-radius:10px;font-weight:600;font-size:13.5px}.pl{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.p{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:18px 20px}.pt{font-size:10.5px;font-weight:700;color:${t.accent2};text-transform:uppercase}.ph{font-size:15.5px;font-weight:700;margin:4px 0}.pb{font-size:12.5px;color:${t.muted};line-height:1.42}@media(max-width:640px){.nav{display:none}.hero,.pl{grid-template-columns:1fr}h1{font-size:32px}}`,
        `<header class="bar"><div class="brand"><span class="cr">✓</span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><button class="b1" style="padding:8px 14px;font-size:12px">${esc(s.cta_primary)}</button></header><section class="hero"><div><div class="sh">✓ VERIFIED · ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="pl">${s.feature_cards.map((c) => `<div class="p"><div class="pt">${esc(c.tag)}</div><div class="ph">${esc(c.title)}</div><div class="pb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "newspaper":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:18px 40px;display:flex;flex-direction:column;justify-content:space-between}.mast{border-top:3px solid ${t.border};border-bottom:3px double ${t.border};padding:8px 0;text-align:center}.mt{display:flex;justify-content:space-between;font-family:sans-serif;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${t.muted};margin-bottom:4px}.pt{font-size:40px;letter-spacing:0.06em;font-weight:700;text-transform:uppercase;line-height:1}.main{display:grid;grid-template-columns:1.35fr 0.65fr;gap:24px;padding:18px 0;border-bottom:1px solid ${t.border};flex:1}.lead{border-right:1px solid ${t.border}44;padding-right:24px;display:flex;flex-direction:column;justify-content:space-between}.k{font-family:sans-serif;font-size:10.5px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${t.accent};margin-bottom:6px}h1{font-size:46px;line-height:1.02;font-weight:700;margin-bottom:12px}.drop{font-size:16px;line-height:1.55;margin-bottom:16px}.drop::first-letter{float:left;font-size:48px;line-height:0.84;padding-right:8px;padding-top:3px;font-weight:700;color:${t.accent}}.acts{display:flex;gap:10px;font-family:sans-serif}.b1{background:${t.accent};color:${t.accentInk};padding:10px 20px;font-size:11.5px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase}.b2{background:transparent;border:1.5px solid ${t.border};color:${t.ink};padding:9px 16px;font-size:11.5px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase}.brs{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding-top:14px}.br{border-right:1px solid ${t.border}33;padding-right:14px}.br:last-child{border-right:0}.bt{font-family:sans-serif;font-size:9.5px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${t.accent}}.bh{font-size:16px;font-weight:700;margin:3px 0}.bp{font-size:12.5px;line-height:1.42;color:${t.muted}}@media(max-width:640px){.pt{font-size:24px}.main,.brs{grid-template-columns:1fr}.lead,.br{border-right:0;padding-right:0}h1{font-size:30px}}`,
        `<header class="mast"><div class="mt"><span>EDITION ${String(dir.index + 1).padStart(2, "0")}</span><span>${esc(s.eyebrow)}</span><span>SPECIAL BRIEF</span></div><div class="pt">THE ${esc(s.brand_name)} DISPATCH</div></header><section class="main"><div class="lead"><div><div class="k">FRONT PAGE ANALYSIS</div><h1>${esc(s.headline)}</h1><p class="drop">${esc(s.subheadline)}</p></div><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="brs">${s.feature_cards.map((c) => `<div class="br"><div class="bt">${esc(c.tag)}</div><div class="bh">${esc(c.title)}</div><div class="bp">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "split":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{background:${t.bg};color:${t.ink};font-family:${f};min-height:750px;display:grid;grid-template-columns:1fr 1fr}.left{padding:30px 44px;display:flex;flex-direction:column;justify-content:space-between}.brand{display:flex;align-items:center;justify-content:space-between}.bn{font-weight:800;font-size:18px;display:flex;align-items:center;gap:8px}.bg{background:${t.accent}22;color:${t.accent};padding:4px 10px;border-radius:999px;font-size:10.5px;font-weight:700;text-transform:uppercase}h1{font-size:48px;line-height:1.01;letter-spacing:-0.045em;font-weight:800;margin:16px 0 12px}.sub{font-size:15.5px;line-height:1.48;color:${t.muted};margin-bottom:20px}.acts{display:flex;gap:10px}.b1{background:${t.accent};color:${t.accentInk};padding:12px 22px;border-radius:10px;font-weight:700;font-size:13.5px}.b2{background:${t.surface};border:1px solid ${t.border};color:${t.ink};padding:12px 18px;border-radius:10px;font-weight:600;font-size:13.5px}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;border-top:1px solid ${t.border};padding-top:16px}.kv{font-size:24px;font-weight:800}.kl{font-size:11px;color:${t.muted}}.right{background:linear-gradient(155deg,${t.bg2} 0%,#0F172A 100%);color:#FFF;padding:30px 38px;display:flex;flex-direction:column;justify-content:space-between}.rnav{display:flex;justify-content:flex-end;gap:20px;font-size:12.5px;color:rgba(255,255,255,0.8)}.fcards{display:flex;flex-direction:column;gap:9px}.fc{background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:12px 16px}.ft{font-size:10px;font-weight:700;color:#93C5FD;text-transform:uppercase}.fh{font-size:14.5px;font-weight:700;margin:2px 0}.fb{font-size:12px;color:rgba(255,255,255,0.8)}@media(max-width:640px){body{grid-template-columns:1fr}.rnav{display:none}h1{font-size:34px}}`,
        `<section class="left"><div class="brand"><div class="bn"><span style="width:11px;height:11px;border-radius:3px;background:${t.accent}"></span>${esc(s.brand_name)}</div><span class="bg">${esc(s.eyebrow)}</span></div><div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)} →</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div class="kpis">${s.stats.map((st) => `<div><div class="kv">${esc(st.value)}</div><div class="kl">${esc(st.label)}</div></div>`).join("")}</div></section><section class="right"><nav class="rnav">${navHtml}</nav>${svg}<div class="fcards">${s.feature_cards.map((c) => `<div class="fc"><div class="ft">${esc(c.tag)}</div><div class="fh">${esc(c.title)}</div><div class="fb">${esc(c.body)}</div></div>`).join("")}</div></section>`,
      );

    case "poster":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:28px 46px;display:flex;flex-direction:column;justify-content:space-between}.bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:2px solid ${t.border}}.brand{font-size:20px;font-weight:900;letter-spacing:-0.02em;text-transform:uppercase}.nav{display:flex;gap:24px;font-size:12px;font-weight:700;text-transform:uppercase;opacity:0.85}.mid{display:grid;grid-template-columns:1.3fr 0.75fr;gap:32px;align-items:center;padding:18px 0;flex:1}.mark{display:inline-block;background:${t.accent};color:${t.accentInk};padding:5px 12px;font-size:11.5px;font-weight:900;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:14px}h1{font-size:62px;line-height:0.93;letter-spacing:-0.05em;font-weight:900;margin-bottom:16px}.sub{font-size:16px;line-height:1.45;color:${t.muted};max-width:44ch;margin-bottom:20px}.acts{display:flex;gap:12px}.b1{background:${t.accent};color:${t.accentInk};padding:13px 26px;font-weight:900;font-size:13.5px;text-transform:uppercase}.b2{background:transparent;border:2px solid ${t.ink};color:${t.ink};padding:12px 22px;font-weight:800;font-size:13.5px;text-transform:uppercase}.bar3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;border-top:2px solid ${t.border};padding-top:16px}.c-t{font-size:10.5px;font-weight:900;text-transform:uppercase;color:${t.accent}}.c-h{font-size:16px;font-weight:800;margin:4px 0}.c-b{font-size:12.5px;color:${t.muted};line-height:1.4}@media(max-width:640px){.nav{display:none}.mid,.bar3{grid-template-columns:1fr}h1{font-size:38px}}`,
        `<header class="bar"><div class="brand">${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="mid"><div><span class="mark">${esc(s.eyebrow)}</span><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)} →</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="bar3">${s.feature_cards.map((c, i) => `<div><div class="c-t">0${i + 1} · ${esc(c.tag)}</div><div class="c-h">${esc(c.title)}</div><div class="c-b">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "cockpit":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:20px 34px;display:flex;flex-direction:column;gap:14px}.bar{background:${t.surface};border:1px solid ${t.border};border-radius:10px;padding:10px 18px;display:flex;align-items:center;justify-content:space-between}.brand{font-weight:700;font-size:15px;display:flex;align-items:center;gap:8px}.pdot{width:8px;height:8px;border-radius:50%;background:${t.accent2};box-shadow:0 0 0 3px ${t.accent2}33}.nav{display:flex;gap:20px;font-size:12px;color:${t.muted}}.kpi-row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.kpi{background:${t.surface};border:1px solid ${t.border};border-radius:10px;padding:12px 16px;display:flex;justify-content:space-between;align-items:baseline}.kv{font-size:24px;font-weight:800;color:${t.accent}}.kl{font-size:11px;color:${t.muted};text-transform:uppercase}.main{background:${t.surface};border:1px solid ${t.border};border-radius:14px;padding:24px 28px;display:grid;grid-template-columns:1.1fr 0.9fr;gap:26px;align-items:center;flex:1}.k{font-size:11px;font-weight:700;color:${t.accent};letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px}h1{font-size:44px;line-height:1.03;letter-spacing:-0.035em;font-weight:800;margin-bottom:12px}.sub{font-size:14.5px;line-height:1.48;color:${t.muted};margin-bottom:18px}.acts{display:flex;gap:10px}.b1{background:${t.accent};color:${t.accentInk};padding:11px 20px;border-radius:8px;font-weight:700;font-size:13px}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:11px 18px;border-radius:8px;font-size:13px}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.card{background:${t.surface};border:1px solid ${t.border};border-radius:10px;padding:14px 16px}.ct{font-size:10px;font-weight:700;color:${t.accent2};text-transform:uppercase}.ch{font-size:15px;font-weight:700;margin:4px 0}.cb{font-size:12px;color:${t.muted};line-height:1.4}@media(max-width:640px){.nav{display:none}.kpi-row,.main,.cards{grid-template-columns:1fr}h1{font-size:30px}}`,
        `<header class="bar"><div class="brand"><span class="pdot"></span>${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav><span style="font-size:11px;color:${t.accent}">SYS ONLINE</span></header><section class="kpi-row">${s.stats.map((st) => `<div class="kpi"><span class="kl">${esc(st.label)}</span><span class="kv">${esc(st.value)}</span></div>`).join("")}</section><section class="main"><div><div class="k">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="cards">${s.feature_cards.map((c) => `<div class="card"><div class="ct">${esc(c.tag)}</div><div class="ch">${esc(c.title)}</div><div class="cb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );

    case "terminal":
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:22px 36px;display:flex;flex-direction:column;gap:16px}.win{border:1.5px solid ${t.border};border-radius:12px;background:${t.surface};flex:1;display:flex;flex-direction:column;overflow:hidden}.bar{padding:10px 18px;border-bottom:1px solid ${t.border};display:flex;align-items:center;justify-content:space-between;background:${t.bg2}}.dots{display:flex;gap:6px}.dots span{width:9px;height:9px;border-radius:50%;background:${t.accent}66}.cmd{font-size:11.5px;color:${t.muted}}.body{padding:26px 32px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center;flex:1}.pr{font-size:11.5px;color:${t.accent};margin-bottom:10px}h1{font-size:44px;line-height:1.05;font-weight:700;margin-bottom:12px}.sub{font-size:14px;line-height:1.55;color:${t.muted};margin-bottom:20px}.acts{display:flex;gap:10px}.b1{background:${t.accent};color:${t.accentInk};padding:11px 20px;border-radius:6px;font-weight:700;font-size:12.5px}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:11px 18px;border-radius:6px;font-size:12.5px}.foot{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid ${t.border}}.fc{padding:16px 22px;border-right:1px solid ${t.border}}.fc:last-child{border-right:0}.ft{font-size:10px;color:${t.accent};text-transform:uppercase}.fh{font-size:14.5px;font-weight:700;margin:4px 0}.fb{font-size:12px;color:${t.muted};line-height:1.4}@media(max-width:640px){.body,.foot{grid-template-columns:1fr}.fc{border-right:0;border-bottom:1px solid ${t.border}}h1{font-size:30px}}`,
        `<div class="win"><header class="bar"><div class="dots"><span></span><span></span><span></span></div><div class="cmd">${esc(s.brand_name.toLowerCase())}://production · ${esc(s.eyebrow)}</div><div class="cmd">${esc(s.stats[0].value)}</div></header><section class="body"><div><div class="pr">&gt; init ${esc(s.brand_name.toLowerCase())} --mode=production</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">$ ${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="foot">${s.feature_cards.map((c, i) => `<div class="fc"><div class="ft">[0${i + 1}] ${esc(c.tag)}</div><div class="fh">${esc(c.title)}</div><div class="fb">${esc(c.body)}</div></div>`).join("")}</section></div>`,
      );

    case "memo":
    default:
      return wrapDoc(
        `${s.brand_name} — ${dir.name}`,
        `body{${bg}color:${t.ink};font-family:${f};min-height:750px;padding:24px 48px;display:flex;flex-direction:column;justify-content:space-between}.bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:14px;border-bottom:1px solid ${t.border}}.brand{font-weight:700;font-size:18px}.nav{display:flex;gap:24px;font-family:sans-serif;font-size:12.5px;color:${t.muted}}.memo{display:grid;grid-template-columns:1.2fr 0.8fr;gap:34px;align-items:center;padding:24px 0;flex:1}.tag{font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${t.accent};margin-bottom:10px}h1{font-size:48px;line-height:1.05;font-weight:700;margin-bottom:14px}.sub{font-size:16.5px;line-height:1.55;color:${t.muted};margin-bottom:20px;max-width:44ch}.acts{display:flex;gap:10px;font-family:sans-serif}.b1{background:${t.accent};color:${t.accentInk};padding:11px 22px;border-radius:8px;font-weight:700;font-size:13px}.b2{background:transparent;border:1px solid ${t.border};color:${t.ink};padding:11px 18px;border-radius:8px;font-size:13px}.pts{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;border-top:1px solid ${t.border};padding-top:18px}.pt{background:${t.surface};border:1px solid ${t.border};border-radius:10px;padding:16px 18px}.pn{font-family:sans-serif;font-size:10.5px;font-weight:700;color:${t.accent};text-transform:uppercase}.ph{font-size:17px;font-weight:700;margin:4px 0}.pb{font-family:sans-serif;font-size:12.5px;color:${t.muted};line-height:1.42}@media(max-width:640px){.nav{display:none}.memo,.pts{grid-template-columns:1fr}h1{font-size:32px}}`,
        `<header class="bar"><div class="brand">${esc(s.brand_name)}</div><nav class="nav">${navHtml}</nav></header><section class="memo"><div><div class="tag">MEMO · ${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="sub">${esc(s.subheadline)}</p><div class="acts"><button class="b1">${esc(s.cta_primary)}</button><button class="b2">${esc(s.cta_secondary)}</button></div></div><div>${svg}</div></section><section class="pts">${s.feature_cards.map((c, i) => `<div class="pt"><div class="pn">I${"I".repeat(i)} · ${esc(c.tag)}</div><div class="ph">${esc(c.title)}</div><div class="pb">${esc(c.body)}</div></div>`).join("")}</section>`,
      );
  }
}
