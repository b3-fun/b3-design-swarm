import type { ArtDirection, MutationRecipe, PresetItem } from "./types.ts";

export const PRESETS: readonly PresetItem[] = [
  {
    id: "stripe",
    label: "stripe.com",
    input: "stripe.com",
    kind: "url",
    hint: "Global payments & financial infrastructure",
    brand_name: "Stripe",
    fallback_excerpt:
      "Financial infrastructure to grow your revenue. Millions of companies of all sizes use Stripe online and in person to accept payments, send payouts, automate financial processes, and grow revenue globally across 195+ countries with 99.999% API uptime.",
  },
  {
    id: "airbnb",
    label: "airbnb.com",
    input: "airbnb.com",
    kind: "url",
    hint: "Stays, experiences & curated homes worldwide",
    brand_name: "Airbnb",
    fallback_excerpt:
      "Belong anywhere. Discover extraordinary homes, architectural cabins, city lofts, and local experiences hosted by millions of verified hosts across 220+ countries with instant booking and AirCover protection.",
  },
  {
    id: "linear",
    label: "linear.app",
    input: "linear.app",
    kind: "url",
    hint: "Purpose-built product & issue tracking for high-velocity teams",
    brand_name: "Linear",
    fallback_excerpt:
      "Linear is a purpose-built tool for planning and building products. Streamline issues, roadmaps, cycles, and engineering workflows at sub-50ms speed with keyboard-first precision and GitHub sync.",
  },
  {
    id: "air-taxi",
    label: "Electric air taxi: Manhattan to JFK in 7 min",
    input: "Electric air taxi: Manhattan to JFK in 7 min",
    kind: "pitch",
    hint: "Zero-emission eVTOL urban aviation startup",
    brand_name: "AeroHop",
    fallback_excerpt:
      "Whisper-quiet electric air taxis flying Manhattan helipads to JFK Airport in 7 minutes flat for the price of a black car. FAA-certified eVTOL fleet, zero tailpipe emissions, 100x quieter than helicopters, bookable in one tap.",
  },
];

export const ART_DIRECTIONS: readonly ArtDirection[] = [
  {
    index: 0,
    id: "swiss-editorial",
    name: "Swiss Editorial",
    category: "Editorial",
    tone: "light",
    brief: "International Typographic Style: crisp grid rules, razor-sharp bold statement, precision numeric clarity.",
    default_palette: { primary: "#111111", accent: "#E63946", surface: "#FAFAFA" },
    accent_style: "vermilion-grid",
  },
  {
    index: 1,
    id: "apple-dark-keynote",
    name: "Apple Dark Keynote",
    category: "Keynote",
    tone: "dark",
    brief: "Obsidian stage lighting, luminous silver-white display typography, effortless flagship hardware confidence.",
    default_palette: { primary: "#F8FAFC", accent: "#3B82F6", surface: "#05070B" },
    accent_style: "luminous-aurora",
  },
  {
    index: 2,
    id: "warm-luxury-serif",
    name: "Warm Luxury Serif",
    category: "Luxury",
    tone: "warm",
    brief: "Alabaster paper, espresso ink, brushed gold hairlines, timeless poetic editorial serenity.",
    default_palette: { primary: "#1C1917", accent: "#A67C46", surface: "#F6F0E6" },
    accent_style: "champagne-crest",
  },
  {
    index: 3,
    id: "bento-product-grid",
    name: "Bento Product Grid",
    category: "Product",
    tone: "light",
    brief: "Modular asymmetric Bento tiles highlighting concrete product features, real-time metrics, and crisp SaaS craft.",
    default_palette: { primary: "#0F172A", accent: "#2563EB", surface: "#F1F5F9" },
    accent_style: "cobalt-bento",
  },
  {
    index: 4,
    id: "neo-brutalist",
    name: "Bold Neo-Brutalist",
    category: "Bold",
    tone: "vivid",
    brief: "High-energy acid yellow & cream, thick black ink borders, hard offset shadows, unapologetic challenger voice.",
    default_palette: { primary: "#111111", accent: "#FF5A36", surface: "#FEF08A" },
    accent_style: "brutalist-stamp",
  },
  {
    index: 5,
    id: "cobalt-fintech",
    name: "Cobalt Fintech",
    category: "Enterprise",
    tone: "dark",
    brief: "Institutional navy & electric cobalt diagonal split with live telemetry precision and enterprise scale trust.",
    default_palette: { primary: "#FFFFFF", accent: "#3B82F6", surface: "#0A1628" },
    accent_style: "diagonal-ledger",
  },
  {
    index: 6,
    id: "minimalist-studio",
    name: "Minimalist Studio",
    category: "Minimal",
    tone: "light",
    brief: "Gallery-white architectural minimalism, abundant breathing room, restrained typography, quiet authority.",
    default_palette: { primary: "#18181B", accent: "#2563EB", surface: "#FFFFFF" },
    accent_style: "hairline-orbit",
  },
  {
    index: 7,
    id: "magazine-cover",
    name: "Magazine Cover",
    category: "Editorial",
    tone: "dark",
    brief: "High-fashion newsstand cover layout with full-bleed masthead, issue stamps, and bold feature callouts.",
    default_palette: { primary: "#FAF5EE", accent: "#E11D48", surface: "#171115" },
    accent_style: "masthead-frame",
  },
  {
    index: 8,
    id: "glassmorphic-launch",
    name: "Glassmorphic Launch",
    category: "Modern",
    tone: "vivid",
    brief: "Luminous sky-indigo-rose atmospheric mesh with translucent frosted glass cards and specular borders.",
    default_palette: { primary: "#0F172A", accent: "#4F46E5", surface: "#EEF2FF" },
    accent_style: "frosted-mesh",
  },
  {
    index: 9,
    id: "botanical-organic",
    name: "Botanical Organic",
    category: "Organic",
    tone: "warm",
    brief: "Sage cream, deep forest pine, warm terracotta accents, soft rounded curves, human-centered sustainability tone.",
    default_palette: { primary: "#153222", accent: "#C76846", surface: "#EFF4EE" },
    accent_style: "topographic-leaf",
  },
  {
    index: 10,
    id: "hardware-industrial",
    name: "Hardware Industrial",
    category: "Industrial",
    tone: "light",
    brief: "Dieter Rams / Teenage Engineering precision: anodized aluminum stone, safety-orange status dots, technical spec clarity.",
    default_palette: { primary: "#1C1917", accent: "#EA580C", surface: "#EAE8E3" },
    accent_style: "anodized-dial",
  },
  {
    index: 11,
    id: "monochrome-gallery",
    name: "Monochrome Gallery",
    category: "Minimal",
    tone: "dark",
    brief: "Pure architectural black-and-white noir contrast, hairline dividers, museum-grade restraint and drama.",
    default_palette: { primary: "#FFFFFF", accent: "#E4E4E7", surface: "#0C0C0E" },
    accent_style: "isometric-beam",
  },
  {
    index: 12,
    id: "kinetic-gradient",
    name: "Kinetic Gradient",
    category: "Launch",
    tone: "vivid",
    brief: "Vibrant indigo-to-cyan kinetic hero wave anchored by clean elevated product cards and crisp velocity copy.",
    default_palette: { primary: "#FFFFFF", accent: "#06B6D4", surface: "#172554" },
    accent_style: "velocity-wave",
  },
  {
    index: 13,
    id: "healthcare-trust",
    name: "Clean Healthcare Trust",
    category: "Trust",
    tone: "light",
    brief: "Serene clinical clarity, deep calming teal, verified trust shield, effortless scannability and reliability.",
    default_palette: { primary: "#0F2F2E", accent: "#0F766E", surface: "#F2F9F9" },
    accent_style: "vitals-shield",
  },
  {
    index: 14,
    id: "editorial-newspaper",
    name: "Editorial Newspaper",
    category: "Print",
    tone: "warm",
    brief: "Classic broadsheet paper in warm cream with double-rule masthead, vertical column rules, and authoritative reporting.",
    default_palette: { primary: "#1C1917", accent: "#9A3412", surface: "#FAF4E8" },
    accent_style: "broadsheet-chart",
  },
  {
    index: 15,
    id: "kinetic-split-hero",
    name: "Kinetic Split-Hero",
    category: "Split",
    tone: "vivid",
    brief: "Dramatic 50/50 split screen contrasting stark white display copy on the left with saturated cobalt showcase on the right.",
    default_palette: { primary: "#0F172A", accent: "#1D4ED8", surface: "#FFFFFF" },
    accent_style: "split-showcase",
  },
];

export const MUTATION_RECIPES: readonly MutationRecipe[] = [
  {
    index: 0,
    id: "conversion-sprint",
    label: "Conversion Sprint",
    subtitle: "Sharper ROI hook & high-urgency CTA",
    instruction:
      "Keep the exact winning visual aesthetic, but sharpen the headline around immediate measurable ROI, concrete time/cost savings, and a frictionless primary CTA.",
  },
  {
    index: 1,
    id: "dark-keynote-remaster",
    label: "Dark Keynote Remaster",
    subtitle: "Flagship obsidian stage treatment",
    instruction:
      "Remaster the winning messaging into an Apple Dark Keynote flagship reveal: ultra-short punchy headline, sleek hardware-grade confidence.",
    direction_override_id: "apple-dark-keynote",
  },
  {
    index: 2,
    id: "enterprise-boardroom",
    label: "Enterprise Boardroom",
    subtitle: "Scale, trust & CFO-ready proof",
    instruction:
      "Reframe the winning direction for Fortune 500 buyers: highlight SLA reliability, security guarantees, global scale metrics, and executive clarity.",
    direction_override_id: "cobalt-fintech",
  },
  {
    index: 3,
    id: "brutalist-launch",
    label: "Viral Launch Drop",
    subtitle: "High-contrast neo-brutalist energy",
    instruction:
      "Remix the winning concept into an unforgettable Product Hunt / viral social launch with bold challenger copy and punchy social proof.",
    direction_override_id: "neo-brutalist",
  },
  {
    index: 4,
    id: "luxury-editorial",
    label: "Luxury Editorial",
    subtitle: "Warm serif prestige & craft",
    instruction:
      "Elevate the winning brand story into warm timeless luxury prose with calm editorial confidence and bespoke craftsmanship.",
    direction_override_id: "warm-luxury-serif",
  },
  {
    index: 5,
    id: "bento-product-led",
    label: "Product-Led Bento",
    subtitle: "Feature-dense interactive tile grid",
    instruction:
      "Turn the winning concept into a product-led modular Bento showcase emphasizing concrete interactive workflows and live product metrics.",
    direction_override_id: "bento-product-grid",
  },
  {
    index: 6,
    id: "split-spotlight",
    label: "50/50 Split Spotlight",
    subtitle: "Bold asymmetric hero contrast",
    instruction:
      "Contrast an ultra-crisp manifesto headline on the left with a vibrant visual spotlight panel on the right for instant 2-second clarity.",
    direction_override_id: "kinetic-split-hero",
  },
  {
    index: 7,
    id: "minimalist-studio",
    label: "Minimalist Studio",
    subtitle: "Stripped-back gallery clarity",
    instruction:
      "Distill the winning message to its purest essential truth: fewer words, higher conviction, gallery-grade calm.",
    direction_override_id: "minimalist-studio",
  },
];

export function findPreset(inputOrId: string): PresetItem | undefined {
  const needle = inputOrId.trim().toLowerCase();
  return PRESETS.find(
    (p) =>
      p.id === needle ||
      p.label.toLowerCase() === needle ||
      p.input.toLowerCase() === needle ||
      `https://${p.input.toLowerCase()}` === needle,
  );
}

export function findArtDirection(id: string): ArtDirection {
  return ART_DIRECTIONS.find((d) => d.id === id) ?? ART_DIRECTIONS[0];
}

export function classifyInput(raw: string): {
  kind: "url" | "pitch";
  normalizedUrl: string | null;
  displayTitle: string;
  inferredBrand: string;
} {
  const trimmed = raw.trim();
  const urlPattern =
    /^(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?:\/[^\s]*)?$/i;
  const match = urlPattern.exec(trimmed);
  if (match && !trimmed.includes(" ")) {
    const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = match[1].replace(/^www\./i, "");
    const rootName = host.split(".")[0] || host;
    const brand = rootName.charAt(0).toUpperCase() + rootName.slice(1);
    return {
      kind: "url",
      normalizedUrl,
      displayTitle: host,
      inferredBrand: brand,
    };
  }

  const preset = findPreset(trimmed);
  if (preset) {
    return {
      kind: preset.kind,
      normalizedUrl: preset.kind === "url" ? `https://${preset.input}` : null,
      displayTitle: preset.label,
      inferredBrand: preset.brand_name,
    };
  }

  const words = trimmed
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const inferredBrand =
    words.length >= 2
      ? `${capitalize(words[0])}${capitalize(words[1]).slice(0, 5)}`
      : capitalize(words[0] || "Nova");

  return {
    kind: "pitch",
    normalizedUrl: null,
    displayTitle: trimmed.length > 56 ? `${trimmed.slice(0, 53)}…` : trimmed,
    inferredBrand,
  };
}

function capitalize(word: string): string {
  if (!word) return "";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}
