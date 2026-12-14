export type RunKind = "swarm16" | "swarm36" | "swarm64" | "fork16";
export type RunMode = "live" | "demo";
export type ExecutionMode = "pending" | "cow_fork" | "wave_microvm" | "parallel_create" | "demo";
export type RunStatus = "booting" | "forking" | "running" | "completed" | "failed";
export type AgentStatus = "queued" | "vm_booted" | "designing" | "verifying" | "ready" | "failed";

export interface ServerTimingPhase {
  name: string;
  dur_ms: number;
}

export interface ForkBatchTelemetry {
  batch_index: number;
  count: number;
  duration_ms: number;
  server_timing: ServerTimingPhase[];
  sandbox_ids: string[];
}

export interface SitePhoto {
  source: string;
  alt: string;
  width: number;
  height: number;
}

export interface ScrapeSummary {
  photos?: SitePhoto[];
  categories?: string[];
  url: string;
  final_url: string;
  status_code: number;
  title: string | null;
  tier: string;
  latency_ms: number;
  excerpt: string;
  key_points: string[];
  error: string | null;
}

export interface DesignStat {
  value: string;
  label: string;
}

export interface DesignFeatureCard {
  tag: string;
  title: string;
  body: string;
}

export interface DesignVisualMotif {
  title: string;
  metric_label: string;
  metric_value: string;
  delta: string;
  nodes: string[];
}

export interface DesignPalette {
  primary: string;
  accent: string;
  surface: string;
}

export interface DesignSpec {
  revisions?: string[];
  schedule?: import("./schedule.ts").Schedule;
  image_topic?: string;
  site_photo?: SitePhoto & { file: string; slot: number };
  art?: import("./art.ts").ArtRequest;
  exact_headline?: string;
  exact_cta?: string;
  // Optional for snapshots assembled before per-design evidence was recorded.
  served_model?: string;
  headline_source?: "response" | "template";
  headline_edit?: "editorial" | "duplicate";
  copy_edits?: string[];
  copy_truncated?: boolean;
  html_check?: "matched" | "unconfirmed";
  brand_name: string;
  theme_name: string;
  tagline: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  cta_primary: string;
  cta_secondary: string;
  nav_links: string[];
  stats: DesignStat[];
  feature_cards: DesignFeatureCard[];
  palette: DesignPalette;
  accent_style: string;
  visual_motif: DesignVisualMotif;
  proof_logos: string[];
}

export type LayoutArchetype =
  | "swiss"
  | "keynote"
  | "luxury"
  | "bento"
  | "brutalist"
  | "fintech"
  | "minimal"
  | "magazine"
  | "glass"
  | "organic"
  | "industrial"
  | "monochrome"
  | "gradient"
  | "trust"
  | "newspaper"
  | "split"
  | "poster"
  | "cockpit"
  | "terminal"
  | "memo";

export type MotifVariant =
  | "bauhaus"
  | "aurora-curve"
  | "arch-crest"
  | "bento-bars"
  | "brutal-stamp"
  | "ledger-line"
  | "orbit"
  | "cover-orb"
  | "glass-stack"
  | "leaf-topo"
  | "dial-scope"
  | "iso-prism"
  | "velocity-wave"
  | "shield-pulse"
  | "print-bars"
  | "split-steps"
  | "radar-grid"
  | "chronograph"
  | "terminal-bars"
  | "data-multi";

export interface DirectionTheme {
  bg: string;
  bg2: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accent2: string;
  accentInk: string;
  border: string;
  serif?: boolean;
  mono?: boolean;
  texture?: "none" | "dots" | "grid" | "scanlines" | "mesh" | "blueprint";
}

export interface ArtDirection {
  index: number;
  id: string;
  name: string;
  short_name: string;
  category: string;
  tone: "light" | "dark" | "warm" | "vivid";
  brief: string;
  layout: LayoutArchetype;
  motif: MotifVariant;
  theme: DirectionTheme;
  default_palette: DesignPalette;
  accent_style: string;
}

export interface MutationRecipe {
  index: number;
  id: string;
  label: string;
  subtitle: string;
  instruction: string;
  direction_override_id?: string;
}

export interface AgentDesignRecord {
  id: string;
  run_id: string;
  agent_index: number;
  direction_id: string;
  direction_name: string;
  direction_category: string;
  direction_tone: "light" | "dark" | "warm" | "vivid";
  mutation_label: string | null;
  sandbox_id: string | null;
  status: AgentStatus;
  infer_ms: number | null;
  exec_ms: number | null;
  total_ms: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  spec: DesignSpec | null;
  html: string | null;
  byte_size: number;
  svg_count: number;
  broken_img_count: number;
  sha256: string | null;
  score: number | null;
  rank: number | null;
  is_top_pick: boolean;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface DesignRunRecord {
  id: string;
  kind: RunKind;
  parent_run_id: string | null;
  source_agent_index: number | null;
  source_direction_name: string | null;
  preset_id: string | null;
  input: string;
  input_kind: "url" | "pitch";
  display_title: string;
  normalized_url: string | null;
  scrape: ScrapeSummary | null;
  mode: RunMode;
  execution_mode: ExecutionMode;
  fallback_reason: string | null;
  status: RunStatus;
  model: string;
  target_count: number;
  parent_sandbox_id: string | null;
  boot_ms: number | null;
  seed_ms: number | null;
  scrape_ms: number | null;
  fork_ms: number | null;
  fork_batches: ForkBatchTelemetry[];
  total_ms: number | null;
  cleanup_ms: number | null;
  vms_spawned: number;
  vms_cleaned: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  legacy_est_s: number;
  legacy_est_cost_usd: number;
  completed_count: number;
  top_pick_indices: number[];
  error_message: string | null;
  created_at: string;
  finished_at: string | null;
  agents: AgentDesignRecord[];
}

export interface DesignRunSummary {
  id: string;
  kind: RunKind;
  parent_run_id: string | null;
  display_title: string;
  input: string;
  input_kind: "url" | "pitch";
  mode: RunMode;
  execution_mode: ExecutionMode;
  status: RunStatus;
  target_count: number;
  completed_count: number;
  vms_spawned: number;
  vms_cleaned: number;
  fork_ms: number | null;
  total_ms: number | null;
  cost_usd: number;
  created_at: string;
  finished_at: string | null;
}

export interface PresetItem {
  id: string;
  label: string;
  input: string;
  kind: "url" | "pitch";
  hint: string;
  brand_name: string;
  fallback_excerpt: string;
}

export type RunEventType =
  | "snapshot"
  | "scrape_done"
  | "inference_started"
  | "wave_released"
  | "parent_booted"
  | "fork_wave"
  | "fork_complete"
  | "agent_state"
  | "agent_done"
  | "run_done"
  | "run_error";

export interface RunEvent {
  type: RunEventType;
  run_id: string;
  ts: string;
  payload: Record<string, unknown>;
}
