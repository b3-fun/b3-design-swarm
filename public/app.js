B3UI.mount();

// Design Swarm Studio v2 — 36-Site 6×6 Cinema Wall, 64-Site 8×8 Mega Wall & 16-Way Fork Winner
// Streams 16 / 36 / 64 live Firecracker microVM designers onto a scaled <iframe> mosaic.

const demoMode = document.body.dataset.mode === "demo";
const state = {
  meta: null,
  selectedScale: 16, // 16 | 36 | 64
  densityMode: "cinema", // "cinema" | "detail"
  example: null,
  libraryOpen: false,
  originalRun: null,
  forkedRun: null,
  activeView: "original", // "original" | "forked"
  runsHistory: [],
  sse: null,
  timerHandle: null,
  runStartedPerf: 0,
  modalAgentIndex: null,
  tileResizeObserver: null,
};

const els = {
  liveStatus: document.getElementById("live-status"),
  liveStatusText: document.getElementById("live-status-text"),
  btnHistory: document.getElementById("btn-history"),
  historyCount: document.getElementById("history-count"),
  btnInfraJump: document.getElementById("btn-infra-jump"),
  btnTheme: document.getElementById("btn-theme"),
  iconMoon: document.getElementById("icon-moon"),
  iconSun: document.getElementById("icon-sun"),

  presetsList: document.getElementById("presets-list"),
  scaleSelector: document.getElementById("scale-selector"),
  launchForm: document.getElementById("launch-form"),
  promptInput: document.getElementById("prompt-input"),
  btnLaunch: document.getElementById("btn-launch"),
  btnLaunchLabel: document.getElementById("btn-launch-label"),

  raceAdvantagePill: document.getElementById("race-advantage-pill"),
  raceSubtitle: document.getElementById("race-subtitle"),
  b3RaceReadout: document.getElementById("b3-race-readout"),
  b3RaceBar: document.getElementById("b3-race-bar"),
  legacyRaceReadout: document.getElementById("legacy-race-readout"),
  legacyRaceBar: document.getElementById("legacy-race-bar"),

  burstTitle: document.getElementById("burst-title"),
  burstForkPill: document.getElementById("burst-fork-pill"),
  burstVmPill: document.getElementById("burst-vm-pill"),
  burstNodes: document.getElementById("burst-nodes"),
  kpiClock: document.getElementById("kpi-clock"),
  kpiCost: document.getElementById("kpi-cost"),
  kpiCleaned: document.getElementById("kpi-cleaned"),
  topPicksBar: document.getElementById("top-picks-bar"),

  wallTitle: document.getElementById("wall-title"),
  wallScrapePill: document.getElementById("wall-scrape-pill"),
  wallProgressPill: document.getElementById("wall-progress-pill"),
  viewTabs: document.getElementById("view-tabs"),
  tabOriginal: document.getElementById("tab-original"),
  tabForked: document.getElementById("tab-forked"),
  btnDensityCinema: document.getElementById("btn-density-cinema"),
  btnDensityDetail: document.getElementById("btn-density-detail"),
  designGrid: document.getElementById("design-grid"),

  infraDrawer: document.getElementById("infra-drawer"),
  infraModePill: document.getElementById("infra-mode-pill"),
  infraModelPill: document.getElementById("infra-model-pill"),
  infraParentId: document.getElementById("infra-parent-id"),
  infraParentMs: document.getElementById("infra-parent-ms"),
  infraForkMs: document.getElementById("infra-fork-ms"),
  infraForkPhases: document.getElementById("infra-fork-phases"),
  infraScrapeVal: document.getElementById("infra-scrape-val"),
  infraScrapeSub: document.getElementById("infra-scrape-sub"),
  infraCostVal: document.getElementById("infra-cost-val"),
  infraTokensSub: document.getElementById("infra-tokens-sub"),
  infraTableBody: document.getElementById("infra-table-body"),

  previewModal: document.getElementById("preview-modal"),
  modalIndexBadge: document.getElementById("modal-index-badge"),
  modalDirectionName: document.getElementById("modal-direction-name"),
  modalHeadlineSub: document.getElementById("modal-headline-sub"),
  modalScorePill: document.getElementById("modal-score-pill"),
  btnVpDesktop: document.getElementById("btn-vp-desktop"),
  btnVpMobile: document.getElementById("btn-vp-mobile"),
  btnCopyHtml: document.getElementById("btn-copy-html"),
  copyHtmlLabel: document.getElementById("copy-html-label"),
  btnDownloadHtml: document.getElementById("btn-download-html"),
  btnForkWinner: document.getElementById("btn-fork-winner"),
  forkWinnerLabel: document.getElementById("fork-winner-label"),
  btnModalClose: document.getElementById("btn-modal-close"),
  modalIframeWrap: document.getElementById("modal-iframe-wrap"),
  modalIframe: document.getElementById("modal-iframe"),
  modalProofLine: document.getElementById("modal-proof-line"),

  historyModal: document.getElementById("history-modal"),
  btnHistoryClose: document.getElementById("btn-history-close"),
  historyList: document.getElementById("history-list"),
};

const styleToggle = document.getElementById("style-toggle");
styleToggle.addEventListener("click", () => {
  state.libraryOpen = !state.libraryOpen;
  renderFullView();
});

function getDisplayedRun() {
  if (state.forkedRun && state.activeView === "forked") return state.forkedRun;
  return state.originalRun || (state.libraryOpen ? null : state.example);
}

function resolveGridColumns(targetCount) {
  if (state.densityMode === "detail") return 4;
  if (targetCount >= 64) return 8;
  if (targetCount >= 36) return 6;
  return 4;
}

function getShortName(directionId, fallbackName) {
  const found = state.meta?.directions?.find((d) => d.id === directionId);
  return found?.short_name || fallbackName;
}

// ── Theme Toggle ──────────────────────────────────────────────────────────────
function initTheme() {
  let saved;
  try { saved = localStorage.getItem("b3-design-swarm-theme"); } catch { /* Storage may be disabled. */ }
  applyTheme(saved);
  els.btnTheme.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("b3-design-swarm-theme", next); } catch { /* Keep this tab usable. */ }
    applyTheme(next);
  });
}

function applyTheme(theme) {
  if (theme === "dark") {
    document.documentElement.dataset.theme = "dark";
    els.iconMoon.hidden = true;
    els.iconSun.hidden = false;
  } else {
    delete document.documentElement.dataset.theme;
    els.iconMoon.hidden = false;
    els.iconSun.hidden = true;
  }
}

// ── Scale & Density Selectors ─────────────────────────────────────────────────
function setSelectedScale(scale) {
  state.selectedScale = scale === 16 ? 16 : scale === 64 ? 64 : 36;
  for (const btn of els.scaleSelector.querySelectorAll("button")) {
    const active = Number(btn.dataset.scale) === state.selectedScale;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  if (!els.btnLaunch.disabled) {
    els.btnLaunchLabel.textContent = `Generate ${state.selectedScale} designs`;
  }
}

function setDensityMode(mode) {
  state.densityMode = mode === "detail" ? "detail" : "cinema";
  const isCinema = state.densityMode === "cinema";
  els.designGrid.classList.toggle("large", !isCinema);
  els.btnDensityCinema.classList.toggle("active", isCinema);
  els.btnDensityCinema.setAttribute("aria-pressed", String(isCinema));
  els.btnDensityDetail.classList.toggle("active", !isCinema);
  els.btnDensityDetail.setAttribute("aria-pressed", String(!isCinema));

  const run = getDisplayedRun();
  const cols = resolveGridColumns(run ? run.target_count : state.selectedScale);
  els.designGrid.dataset.cols = String(cols);
  requestAnimationFrame(rescaleAllVisibleFrames);
}

// ── Crisp iframe scaling via ResizeObserver (1200x750 -> card 16:10 box) ─────
// Fragment-only links in srcdoc otherwise resolve against the studio URL.
// Leave relative photos and the standalone HTML untouched.
function previewHtml(html) {
  return html.replaceAll('href="#','href="about:srcdoc#');
}
const pendingHtml = new WeakMap();
function initTileScaling() {
  // A 64-way wall should only lay out HTML documents near the viewport.
  state.visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const viewport = entry.target;
      if (!entry.isIntersecting || !viewport.isConnected || !pendingHtml.has(viewport)) continue;
      const frame = document.createElement("iframe");
      frame.className = "tile-iframe";
      frame.title = viewport.dataset.title;
      frame.tabIndex = -1;
      const {html, sample} = pendingHtml.get(viewport);
      // Only the six static, authored examples may share the studio origin.
      // This keeps their viewport in CSS pixels during high-DPI emulation.
      // Scripts remain disabled. Every generated page keeps an opaque origin.
      frame.setAttribute("sandbox", sample ? "allow-same-origin" : "");
      frame.srcdoc = previewHtml(html);
      frame.style.transform = `scale(${viewport.clientWidth / 1200})`;
      // Keep the placeholder until the sandboxed page (and its hero) has loaded.
      frame.addEventListener("load", () => {
        if (!viewport.isConnected) return;
        viewport.querySelector(".tile-skeleton")?.remove();
        viewport.setAttribute("aria-busy", "false");
      }, {once:true});
      viewport.prepend(frame);
      state.visibility.unobserve(viewport);
      pendingHtml.delete(viewport);
    }
  }, {rootMargin:"220px 0px"});
  state.tileResizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const vp = entry.target;
      const frame = vp.querySelector(".tile-iframe");
      if (!frame) continue;
      const width = entry.contentRect.width;
      if (width > 0) {
        frame.style.transform = `scale(${width / 1200})`;
      }
    }
  });
}

function observeTileViewport(vp) {
  if (!state.tileResizeObserver || !vp) return;
  state.tileResizeObserver.observe(vp);
  const frame = vp.querySelector(".tile-iframe");
  if (frame && vp.clientWidth > 0) {
    frame.style.transform = `scale(${vp.clientWidth / 1200})`;
  }
}

function rescaleAllVisibleFrames() {
  for (const vp of els.designGrid.querySelectorAll(".tile-viewport")) {
    const frame = vp.querySelector(".tile-iframe");
    if (frame && vp.clientWidth > 0) {
      frame.style.transform = `scale(${vp.clientWidth / 1200})`;
    }
  }
}

// ── Render Presets ────────────────────────────────────────────────────────────
function renderPresets() {
  const presets = [
    { id: "fog-house", label: "Fog House", input: els.promptInput.defaultValue },
    { id: "kiln", label: "Ceramics", input: 'Clay Club: evening pottery classes for beginners. Warm, editorial photography. CTA "Book a class".' },
    { id: "trail", label: "Alpine lodge", input: 'North Pass: a cabin retreat for hikers. Forest green accents, big photos. CTA "Find a cabin".' },
    ...(state.meta?.presets ?? []),
  ];
  els.presetsList.innerHTML = "";
  for (const preset of presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-chip";
    btn.dataset.presetId = preset.id;
    btn.value = preset.input;
    btn.textContent = preset.label;
    btn.addEventListener("click", () => {
      els.promptInput.value = preset.input;
      highlightActivePreset();
      els.promptInput.focus();
    });
    els.presetsList.appendChild(btn);
  }
  highlightActivePreset();
}

function highlightActivePreset() {
  for (const btn of els.presetsList.querySelectorAll(".preset-chip")) {
    const active = btn.value === els.promptInput.value.trim();
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
}

// Only fixed labels and bounded numeric facts go to the shared activity feed.
const metric = n => Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
function beginDesignActivity(fork, count) {
  const feed = window.B3Activity?.start({
    title: fork ? "Creating 16 variations" : `Designing ${count} pages`,
    mode: demoMode ? "demo" : "live",
  });
  feed?.log("Brief", fork ? "Requested variations of one design" : "Requested parallel design directions",
    {detail: `${count} independent layouts`});
  return feed;
}

let exampleRecorded = false;
function noteExample(run) {
  if (run?.mode !== "example" || exampleRecorded || els.btnLaunch.disabled || !window.B3Activity) return;
  exampleRecorded = true;
  const feed = window.B3Activity.start({title:"Exploring example designs", mode:"sample"});
  feed.log("Examples", "Opened a prebuilt gallery", {detail:"Six portable layouts · No live run"});
  feed.end("Examples ready", {tone:"success"});
}

const progress = document.getElementById("design-progress");
const track = document.getElementById("progress-track");
const previewPick = document.getElementById("preview-pick");
previewPick.onclick = () => openPreviewModal(Number(previewPick.dataset.index));
const inspectCurrent = document.getElementById("inspect-current");
inspectCurrent.onclick = () => inspectDesigner(Number(inspectCurrent.dataset.index));

function designResults(run) {
  let ready = 0, checked = 0, unconfirmed = 0, fallback = 0, partial = 0;
  for (const a of run.agents) {
    if (a.status !== "ready") continue;
    ready++;
    if (a.spec?.html_check === "matched") checked++;
    if (a.spec?.html_check === "unconfirmed") unconfirmed++;
    if (a.spec?.headline_source === "template") fallback++;
    else if (a.spec?.copy_truncated) partial++;
  }
  return {ready, checked, unconfirmed, fallback, partial};
}

function paintProgress(run) {
  progress.hidden = !run || run.mode === "example";
  if (progress.hidden) return;
  const { ready, checked, unconfirmed, fallback, partial } = designResults(run);
  const done = run.status === "completed", failed = run.status === "failed";
  const checking = run.agents.filter(a => a.status === "verifying").length;
  const drafting = run.agents.filter(a => a.status === "designing").length;
  const first = run.agents.find(a => a.status === "verifying") ||
    run.agents.find(a => a.status === "designing") || run.agents[0];
  const targetIndex = done ? run.top_pick_indices?.[0] : first?.agent_index;
  previewPick.hidden = !done || !run.agents.some(a=>a.agent_index === targetIndex && a.html);
  if (!previewPick.hidden) previewPick.dataset.index = String(targetIndex);
  inspectCurrent.dataset.index = String(targetIndex ?? 0);
  inspectCurrent.textContent = done && targetIndex != null ? "Inspect top agent" : "Inspect agent";
  progress.dataset.state = run.status;
  let title = "Preparing the brief";
  let detail = "Waiting for the first workspace";
  if (done) {
    title = run.mode === "demo" ? "Simulation complete" : "Designs ready";
    detail = [
      checked + unconfirmed ? `${checked}/${ready} ${run.mode === "demo" ? "simulated checks" : "sandbox checks"} matched` : "",
      unconfirmed ? `${unconfirmed} unconfirmed` : "",
      fallback ? `${fallback} template ${fallback === 1 ? "headline" : "headlines"}` : "",
      partial ? `${partial} partial ${partial === 1 ? "reply" : "replies"}` : "",
      !checked && !unconfirmed ? `${ready} pages` : "",
    ].filter(Boolean).join(" · ");
  } else if (failed) {
    title = "Design run stopped";
    detail = ready ? `${ready} pages still available` : "Try a smaller batch or a shorter brief";
  } else if (ready === run.target_count) {
    title = "Ranking the designs";
    detail = "Finishing cleanup";
  } else if (drafting || checking || ready) {
    title = "Building designs";
    detail = `${drafting} designing · ${checking} checking HTML · ${ready} ready`;
  } else if (run.parent_sandbox_id) {
    title = "Preparing designers";
    detail = "Base workspace ready";
  }
  document.getElementById("progress-title").textContent = title;
  document.getElementById("progress-detail").textContent = detail;
  track.hidden = done;
  if (done) return;
  track.setAttribute("aria-valuemax", String(run.target_count));
  track.setAttribute("aria-valuenow", String(ready));
  if (track.childElementCount !== run.agents.length) {
    track.replaceChildren(...run.agents.map(() => document.createElement("span")));
  }
  run.agents.forEach((a,i) => {
    if (track.children[i].dataset.phase !== a.status) track.children[i].dataset.phase = a.status;
  });
}

function renderContribution(run, agent) {
  const panel = document.getElementById("designer-contribution");
  panel.replaceChildren();
  const line = (label, value, tone = "quiet") => {
    const row = document.createElement("div");
    row.className = "contribution-line";
    const title = document.createElement("strong");
    title.textContent = label;
    const text = document.createElement("span");
    text.textContent = value;
    text.dataset.tone = tone;
    row.append(title,text);
    panel.append(row);
  };
  if (run.mode === "example") {
    line("Source", "Prebuilt example");
    return;
  }
  const { spec } = agent;
  const demo = run.mode === "demo";
  if (!spec) {
    line("Progress", statusLabel(agent.status));
    if (agent.status === "verifying") line("HTML", "Checking the compiled page");
    return;
  }
  if (spec.exact_headline) line("Headline", "Requested wording");
  else if (spec.headline_edit) {
    line("Headline", spec.headline_edit === "duplicate" ? "Studio copy · Repeated headline replaced" : "Studio copy · Editorial revision");
  }
  else if (spec.headline_source) {
    const fallback = spec.headline_source === "template";
    line("Headline", fallback ? "Template fallback" : demo ? "Simulated response" : "Model response", fallback ? "warning" : "quiet");
  }
  if (spec.copy_truncated) line("Copy", "Reply cut short · Templates fill missing fields", "warning");
  if (spec.copy_edits?.length) line("Studio edits", spec.copy_edits.join(" · "));
  if (spec.site_photo) line("Site image", spec.site_photo.source);
  if (spec.html_check) {
    const matched = spec.html_check === "matched";
    line(demo ? "Simulated check" : "Sandbox check", matched ? "HTML and SHA-256 match" : "Unconfirmed · Local metrics", matched ? "success" : "warning");
  } else line("Sandbox check", "Not recorded");
}

// Collapse the editor once, on completion. Never hide an in-progress edit
// or discard a draft when moving between a run and its variations.
const briefPanel = document.getElementById("brief-panel");
const editBrief = document.getElementById("edit-brief");
function showBriefSummary() {
  const run = getDisplayedRun();
  const brief = els.promptInput.value.trim();
  if (run?.status !== "completed" || !brief || briefPanel.contains(document.activeElement)
    || brief !== (state.originalRun || run).input.trim()) return;
  document.getElementById("current-brief").textContent = brief;
  briefPanel.hidden = true;
  editBrief.hidden = false;
}
editBrief.onclick = () => {
  editBrief.hidden = true;
  briefPanel.hidden = false;
  els.promptInput.focus();
};

// ── Main Render Orchestrator ──────────────────────────────────────────────────
function renderFullView() {
  const run = getDisplayedRun();
  if (designer.open && designer.dataset.run !== run?.id) designer.close();
  paintProgress(run);
  const hasForked = Boolean(state.forkedRun);
  const example = run?.mode === "example";
  els.wallProgressPill.hidden = false;
  els.designGrid.classList.toggle("examples", example);
  styleToggle.hidden = !state.example || !state.meta || !!state.originalRun;
  styleToggle.textContent = state.libraryOpen ? "View examples" : "Styles";
  els.infraDrawer.hidden = !run || example;
  els.btnInfraJump.hidden = !run || example;
  els.viewTabs.hidden = !hasForked || !state.originalRun;
  if (hasForked && state.originalRun) {
    const isForkTab = state.activeView === "forked";
    els.tabOriginal.classList.toggle("active", !isForkTab);
    els.tabOriginal.setAttribute("aria-selected", String(!isForkTab));
    els.tabOriginal.textContent = state.originalRun.mode === "example" ? "Examples" : "Previous";
    els.tabForked.classList.toggle("active", isForkTab);
    els.tabForked.setAttribute("aria-selected", String(isForkTab));
    els.tabForked.textContent = `16 Forked Variations (${state.forkedRun.completed_count}/16)`;
  }

  if (!run) {
    renderIdleCatalog();
    return;
  }

  const cols = resolveGridColumns(run.target_count);
  els.designGrid.dataset.cols = String(cols);

  document.querySelector(".wall-hint").textContent = "Select a site to inspect or fork";
  els.wallTitle.textContent = run.input === state.example?.input && run.kind !== "fork16" ? "Fog House" : run.display_title;
  if (example) {
    els.wallScrapePill.hidden = true;
    renderWallCards(run);
    els.wallProgressPill.textContent = "Examples";
    syncComparison(run);
    return;
  }
  if (run.mode === "demo") {
    els.wallScrapePill.hidden = false;
    els.wallScrapePill.dataset.tone = "quiet";
    els.wallScrapePill.textContent = "Simulated";
  } else if (run.scrape && run.scrape.status_code > 0) {
    els.wallScrapePill.hidden = false;
    els.wallScrapePill.dataset.tone = "quiet";
    const n = run.scrape.photos?.length || 0;
    els.wallScrapePill.textContent = n ? `${n} site image${n === 1 ? "" : "s"}` : `Fetched · ${Math.round(run.scrape.latency_ms)}ms`;
  } else if (run.input_kind === "pitch") {
    els.wallScrapePill.hidden = false;
    els.wallScrapePill.dataset.tone = "quiet";
    els.wallScrapePill.textContent = "Pitch";
  } else {
    els.wallScrapePill.hidden = true;
  }

  renderBurstStrip(run);
  renderSpeedRace(run);
  renderWallCards(run);
  refreshDesigner();
  syncComparison(run);
  renderInfraProof(run);
}

function renderIdleCatalog() {
  els.infraDrawer.hidden = true;
  els.btnInfraJump.hidden = true;
  syncComparison(null);
  const count = state.selectedScale;
  const directions = (state.meta?.directions || []).slice(0, count);
  els.designGrid.dataset.cols = String(resolveGridColumns(count));
  els.wallTitle.textContent = `Style library`;
  els.wallProgressPill.textContent = `${count} directions`;
  els.wallProgressPill.dataset.tone = "quiet";
  els.wallScrapePill.hidden = true;

  document.querySelector(".wall-hint").textContent = "Select a style to preview";
  state.visibility.disconnect();
  state.tileResizeObserver.disconnect();
  delete els.designGrid.dataset.runId;
  els.designGrid.replaceChildren();
  for (const dir of directions) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "design-card sample";
    card.innerHTML = `${swatch(dir)}
      <span class="tile-footer"><span class="tile-name">${escapeHtml(dir.name)}</span>
      <span class="tile-num">${String(dir.index + 1).padStart(2, "0")}</span></span>`;
    card.addEventListener("click", () => {
      const dialog = document.createElement("dialog");
      dialog.className = "style-preview";
      dialog.setAttribute("aria-label", dir.name);
      dialog.innerHTML = `${swatch(dir)}<h2>${escapeHtml(dir.name)}</h2>
        <p>${escapeHtml(dir.brief)}</p><form method="dialog"><button class="b3-btn b3-btn-raised">Close</button></form>`;
      dialog.addEventListener("close", () => dialog.remove(), {once:true});
      document.body.appendChild(dialog);
      dialog.showModal();
    });
    els.designGrid.appendChild(card);
  }
}

// Palette studies use the compiler's colors, without running a generation.
function swatch(dir) {
  const {bg, ink, accent, accent2} = dir.theme || {};
  const color = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const primary = color(accent, "#215bff");
  const secondary = color(accent2, "#90bfff");
  const print = ["luxury","newspaper","magazine","memo","organic"].includes(dir.layout);
  let motif;
  switch (dir.layout) {
    case "cockpit": case "terminal": case "fintech": case "industrial":
      motif = Array.from({length:16}, (_,i) => {
        const h = 8 + ((i * 41 + dir.index) % 32) + i * 2;
        return `<rect x="${92+i*6}" y="${92-h}" width="4" height="${h}" fill="${i%4 ? primary : secondary}"/>`;
      }).join("");
      break;
    case "bento": case "split": case "trust": case "brutalist":
      motif = [0,1,2,3].map(i => `<rect x="${102+i%2*44}" y="${18+Math.floor(i/2)*40}" width="40" height="36" rx="${i===dir.index%4?18:5}" fill="${i%3 ? primary : secondary}" opacity="${1-i*.13}"/>`).join("");
      break;
    case "swiss": case "poster": case "monochrome":
      motif = `<circle cx="143" cy="56" r="42" fill="${primary}"/><path d="M98 96L184 10V96Z" fill="${secondary}"/>`;
      break;
    default:
      motif = Array.from({length:15}, (_,i) => `<ellipse cx="144" cy="55" rx="46" ry="22" transform="rotate(${i*8+dir.index*11} 144 55)" fill="none" stroke="${i<9 ? primary : secondary}" stroke-width="1.6"/>`).join("");
  }
  return `<svg viewBox="0 0 200 110" aria-hidden="true" fill="${color(ink,"#16171b")}">
    <rect width="200" height="110" fill="${color(bg,"#f2f3f5")}"/>
    <text x="12" y="65" font-family="${print ? "Georgia" : "Manrope App, sans-serif"}" font-size="46" font-weight="${print?400:800}" letter-spacing="-3">Aa</text>
    <path d="M14 78h62v3H14zm0 8h44v3H14z" opacity=".5"/>${motif}</svg>`;
}



function paintWaves(run) {
  const waves = run.fork_batches?.filter(Boolean).length || 0;
  els.burstForkPill.hidden = !waves;
  els.burstForkPill.textContent = waves === 1 ? "1 fork wave" : `${waves} fork waves`;
}

function renderBurstStrip(run) {
  const target = run.target_count;

  els.burstTitle.textContent =
    run.kind === "fork16" ? "16 variations" : `${target} designers`;
  paintWaves(run);
  els.burstVmPill.textContent = `${run.vms_spawned || 0} ${run.mode === "demo" ? "simulated VMs" : "VMs created"}`;

  els.burstNodes.dataset.scale = String(target >= 64 ? 64 : target >= 36 ? 36 : 16);
  els.burstNodes.innerHTML = "";

  for (const agt of run.agents) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "burst-node";
    node.dataset.index = String(agt.agent_index);
    node.dataset.state = agt.status;
    node.dataset.topPick = agt.is_top_pick ? "true" : "false";
    node.title = `${String(agt.agent_index + 1).padStart(2, "0")} · ${agt.mutation_label || agt.direction_name} (${agt.status})`;
    node.textContent = String(agt.agent_index + 1).padStart(2, "0");
    node.addEventListener("click", () => {
      inspectDesigner(agt.agent_index);
    });
    els.burstNodes.appendChild(node);
  }

  const wallSec = run.total_ms ? (run.total_ms / 1000).toFixed(1) : "0.0";
  els.kpiClock.textContent = `${wallSec}s`;
  els.kpiCost.textContent = formatUsd(run.cost_usd);
  els.kpiCleaned.textContent = `${run.vms_cleaned}/${run.vms_spawned}`;

  if (run.top_pick_indices && run.top_pick_indices.length > 0 && run.status === "completed") {
    els.topPicksBar.hidden = false;
    els.topPicksBar.innerHTML = "";
    run.top_pick_indices.slice(0, 3).forEach((idx, rankIdx) => {
      const agt = run.agents.find((a) => a.agent_index === idx);
      if (!agt) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pick-jump-btn";
      const short = agt.mutation_label
        ? agt.mutation_label.split(" ")[0]
        : getShortName(agt.direction_id, agt.direction_name).split(" ")[0];
      btn.textContent = `#${rankIdx + 1} ${short}`;
      btn.addEventListener("click", () => openPreviewModal(idx));
      els.topPicksBar.appendChild(btn);
    });
  } else {
    els.topPicksBar.hidden = true;
  }
}

function formatLegacyEstDuration(seconds) {
  if (seconds >= 120) return `~${(seconds / 60).toFixed(1)} min est`;
  return `~${seconds}s est`;
}

function renderSpeedRace(run, elapsedMs = null) {
  const comparison = els.b3RaceReadout.closest(".race-card");
  if (elapsedMs != null) els.kpiClock.textContent = `${(elapsedMs / 1000).toFixed(1)}s`;
  const seconds = (run.total_ms || 0) / 1000;
  const estimate = run.legacy_est_s;
  comparison.hidden = run.mode === "demo" || demoMode ||
    run.status !== "completed" || !(seconds > 0) || !(estimate > 0);
  if (comparison.hidden) return;

  // Durations share a zero baseline. No minimum speedup, projected progress or assumed spend.
  const duration = Math.max(seconds, estimate);
  els.b3RaceBar.style.width = `${seconds / duration * 100}%`;
  els.legacyRaceBar.style.width = `${estimate / duration * 100}%`;
  els.b3RaceReadout.textContent = `${seconds.toFixed(2)}s` + (run.cost_usd != null ? ` · ${formatUsd(run.cost_usd)}` : "");
  els.legacyRaceReadout.textContent = formatLegacyEstDuration(estimate) +
    (run.legacy_est_cost_usd != null ? ` · ${formatUsd(run.legacy_est_cost_usd)}` : "");
  els.raceSubtitle.textContent = `${run.target_count} designs`;
  els.raceAdvantagePill.textContent = "Time · shorter is faster";
  els.raceAdvantagePill.dataset.tone = "quiet";
}

// Keep selection tied to a single wall. Original and forked agents share indices.
const compare = document.getElementById("compare-toggle");
const compareExample = document.getElementById("btn-compare-example");
compareExample.addEventListener("click", () => {
  if (getDisplayedRun()?.mode !== "example" || state.modalAgentIndex == null) return;
  const index = state.modalAgentIndex;
  closePreviewModal();
  if (choices.length === 2 && choices.includes(index)) return showPair();
  if (choices.length === 1 && !choices.includes(index)) return togglePin(index);
  choosing = true;
  setChoices([index]);
  compare.scrollIntoView({block:"nearest"});
});
const comparison = document.getElementById("comparison");
const pair = document.getElementById("pair");
const compareHint = document.querySelector(".wall-hint");
let choosing = false;
let choices = [];
let comparisonId;

// Pins belong to the run. The same agent index can exist in both a parent
// and a fork. Keep only IDs in memory, never a copy of the brief or HTML.
const pinnedByRun = new Map();
function setChoices(indices) {
  choices = indices;
  if (comparisonId) {
    if (choices.length) pinnedByRun.set(comparisonId, choices);
    else pinnedByRun.delete(comparisonId);
  }
  paintChoices();
}

function paintChoices() {
  compare.setAttribute("aria-pressed", String(choosing));
  compare.textContent = choosing ? "Cancel" : choices.length === 2 ? "Compare 2" : choices.length ? "Compare +1" : "Compare";
  compareHint.textContent = choosing ? (choices.length ? "Select one more" : "Select two designs") : "";
  els.designGrid.classList.toggle("choosing", choosing);
  document.getElementById("clear-pins").hidden = !choices.length || choosing;
  for (const tile of els.designGrid.querySelectorAll("[data-agent-index]")) {
    const index = Number(tile.dataset.agentIndex);
    const selected = choices.includes(index);
    tile.classList.toggle("selected", selected);
    const pin = tile.querySelector(".tile-pin");
    pin.setAttribute("aria-pressed", String(selected));
    pin.disabled = choices.length === 2 && !selected;
    pin.title = pin.disabled ? "Clear a pin to choose another design" : selected ? "Unpin" : "Pin to compare";
    pin.setAttribute("aria-label", `${pin.title} · ${index+1} ${tile.getAttribute("aria-label")}`);
  }
}

function syncComparison(run) {
  compare.hidden = !run || run.agents.filter(a=>a.status === "ready" && a.html).length < 2;
  if (comparisonId !== run?.id) {
    comparisonId = run?.id;
    choices = (pinnedByRun.get(comparisonId) || []).filter(index =>
      run.agents.some(a=>a.agent_index === index && a.status === "ready" && a.html));
    choosing = false;
    comparison.close();
  }
  paintChoices();
}

document.getElementById("clear-pins").onclick = () => {
  setChoices([]);
  compare.focus({preventScroll:true});
};
compare.addEventListener("click", () => {
  if (choices.length === 2) return showPair();
  choosing = !choosing;
  paintChoices();
  if (choosing) els.designGrid.querySelector('[data-ready="true"]:not(.selected)')?.focus({preventScroll:true});
});

function togglePin(index) {
  if (choices.includes(index)) setChoices(choices.filter(i=>i!==index));
  else if (choices.length < 2) setChoices([...choices, index]);
  if (choices.length === 2) showPair();
}

function fitPair(viewport) {
  const phone = pair.dataset.viewport === "mobile";
  const frame = viewport.querySelector("iframe");
  const width = phone ? 390 : 1200;
  const scale = viewport.clientWidth / width;
  if (!scale) return;
  frame.style.width = width+"px";
  frame.style.height = Math.ceil(viewport.clientHeight/scale)+"px";
  frame.style.transform = `scale(${scale})`;
}
const pairScale = new ResizeObserver(entries => entries.forEach(({target})=>fitPair(target)));
function pairViewport(mode) {
  pair.dataset.viewport = mode;
  for (const button of comparison.querySelectorAll("[data-pair-mode]")) {
    const active = button.dataset.pairMode === mode;
    button.classList.toggle("active",active);
    button.setAttribute("aria-pressed",String(active));
  }
  pair.querySelectorAll(".pair-frame").forEach(fitPair);
}
comparison.querySelectorAll("[data-pair-mode]").forEach(b => b.onclick = () => pairViewport(b.dataset.pairMode));

function agentTitle(item) {
  const number = String(item.agent_index + 1).padStart(2, "0");
  return `#${number} · ${item.mutation_label || item.direction_name}`;
}

function agentDirection(item) {
  const direction = state.meta?.directions?.find(d => d.id === item.direction_id);
  const recipe = state.meta?.mutations?.find(m => m.label === item.mutation_label);
  return { direction, recipe };
}

// Generated markup renders only in sandboxed frames. The source is also
// available as escaped, read-only text for handoff without a script or server.
function comparisonDocument(run, agents) {
  const sections = agents.map(item => {
    const { direction, recipe } = agentDirection(item);
    const label = escapeHtml(agentTitle(item));
    const source = escapeHtml(item.html);
    const description = [direction?.brief, recipe?.instruction].filter(Boolean).join(" ");
    const parent = item.mutation_label ? ` · ${item.direction_name}` : "";
    return `<article>
      <h2>${label}${escapeHtml(parent)}</h2>
      <div class="frame"><iframe title="${label}" sandbox="" referrerpolicy="no-referrer" srcdoc="${escapeHtml(previewHtml(item.html))}"></iframe></div>
      <details><summary>Direction &amp; HTML</summary>
        <p>${escapeHtml(description)}</p>
        <pre aria-label="HTML for ${label}" tabindex="0"><code>${source}</code></pre>
      </details>
    </article>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src about:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(run.display_title)} · Design Swarm</title>
<style>
*{box-sizing:border-box} body{margin:0 auto;max-width:1760px;padding:clamp(14px,3vw,40px);font:14px/1.5 system-ui,sans-serif;color:#242429;background:#f5f5f6;overflow-wrap:anywhere}
header{font-weight:600;color:#52525b} h1{margin:6px 0 18px;font-size:clamp(20px,2.2vw,32px);letter-spacing:-.035em;line-height:1.25}
summary{cursor:pointer;font-weight:500;width:fit-content}
summary:hover{color:#0c3eff}
#expand{padding:0}
#expand summary{list-style:none;border:1px solid #dddde1;border-radius:8px;padding:7px 12px;background:white}
#expand summary::-webkit-details-marker{display:none}
#expand summary:active{background:#ececf1}
#expand[open] .wide,#expand:not([open]) .compact{display:none}
pre{margin-bottom:0;max-height:200px;overflow:auto;resize:vertical;white-space:pre-wrap;user-select:all;cursor:text;background:#f5f5f6;border:1px solid #dddde1;border-radius:8px;padding:10px;font:13px/1.5 monospace;color:#242429}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:12px}
article{background:#fff;border-radius:14px;border:1px solid #dddde1;padding:4px;align-self:start}
h2{font-size:16px;letter-spacing:-.02em;margin:10px 12px 14px} details{padding:10px 12px;color:#52525b}
.frame{height:72vh;overflow:hidden;border-radius:10px;container-type:inline-size} iframe{border:0;width:100%;height:100%;display:block}
@media(max-width:820px){main{grid-template-columns:minmax(0,1fr)}}
@supports(transform:scale(calc(100cqi / 1200px))){
  #expand:not([open])~main .frame{height:auto;aspect-ratio:1.6;position:relative}
  #expand:not([open])~main iframe{position:absolute;width:1200px;height:750px;transform-origin:top left;transform:scale(calc(100cqi / 1200px))}
}
#expand[open]~main{grid-template-columns:minmax(0,1fr)}
</style>
</head>
<body>
<header>B3IQ · Design Swarm${run.mode === "demo" ? " · Demo" : ""}</header>
<h1>${escapeHtml(run.input)}</h1>
<details id="expand"><summary><span class="wide">Full-width previews</span><span class="compact">Compact previews</span></summary></details>
<main>${sections.join("")}</main>
</body></html>`;
}

const exportDialog = document.getElementById("export-dialog");
const revisionInput = document.getElementById("revision-input");
const pageURL = (run, item) => `/api/runs/${encodeURIComponent(run.id)}/agents/${item.agent_index}/`;
async function portable(run,item) {
  if (!item.html.includes("url(/photos/")) return item.html;
  const result = await fetch(pageURL(run,item) + "html");
  if (!result.ok) throw Error("Could not load portable HTML");
  return result.text();
}
document.getElementById("download-comparison").addEventListener("click", async (event) => {
  const run = getDisplayedRun();
  if (!run || run.id !== comparisonId || choices.length !== 2) return;
  const agents = choices.map(index => run.agents.find(a => a.agent_index === index));
  if (!agents.every(item => item?.html)) return;
  const button = event.currentTarget;
  button.disabled = true;
  const selected = [...choices];
  let pages;
  try {
    pages = await Promise.all(agents.map(async item=>({...item,html:await portable(run,item)})));
  } catch {
    return B3UI.alert("Could not load both designs. Please retry.");
  } finally {
    button.disabled = false;
  }
  const file = new Blob([comparisonDocument(run, pages)], { type: "text/html;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  const brand = agents[0].spec?.brand_name?.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 36);
  link.download = `${brand || "design"}-comparison-${selected.map(i => i + 1).join("-")}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});

function selectDesign(index) {
  const run = getDisplayedRun();
  if (!choosing) {
    noteExample(run);
    openPreviewModal(index);
    return;
  }
  togglePin(index);
}

function showPair() {
  const run = getDisplayedRun();
  if (run?.id !== comparisonId || choices.length !== 2 || comparison.open) return;
  choosing = false;
  paintChoices();
  noteExample(run);
  document.getElementById("pair-brief").textContent = run.input;
  for (const idx of choices) {
    const item = run.agents.find(a => a.agent_index === idx);
    const name = agentTitle(item);
    const column = document.createElement("article");
    column.innerHTML = `<div class="pair-head"><h3 class="b3-heading">${escapeHtml(name)}</h3>
      <button class="b3-btn b3-btn-raised inspect">Inspect</button>
      <button class="b3-btn b3-btn-raised fork">Fork ×16</button></div>
      <div class="pair-frame"><iframe sandbox="" title="${escapeHtml(name)}"></iframe></div>`;
    column.querySelector("iframe").srcdoc = previewHtml(item.html);
    column.querySelector(".inspect").onclick = () => {
      comparison.close();
      openPreviewModal(idx);
      setModalViewport(pair.dataset.viewport);
    };
    column.querySelector(".fork").hidden = run.mode === "example" || els.btnLaunch.disabled;
    column.querySelector(".fork").onclick = () => {
      comparison.close();
      void launchForkFromTile(run.id, idx);
    };
    pair.append(column);
    pairScale.observe(column.querySelector(".pair-frame"));
  }
  comparison.showModal();
  pairViewport(pair.dataset.viewport || "desktop");
}

comparison.addEventListener("close", () => {
  pairScale.disconnect();
  pair.replaceChildren();
  choosing = false;
  paintChoices();
});

function renderWallCards(run) {
  els.wallProgressPill.textContent = `${run.completed_count} / ${run.target_count} ready`;
  els.wallProgressPill.dataset.tone =
    run.status === "completed" ? "quiet" : run.status === "failed" ? "error" : "brand";

  if (
    els.designGrid.dataset.runId !== run.id ||
    els.designGrid.children.length !== run.agents.length
  ) {
    state.visibility.disconnect();
    state.tileResizeObserver.disconnect();
    els.designGrid.dataset.runId = run.id;
    els.designGrid.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const agt of run.agents) {
      frag.appendChild(buildDesignCardElement(run, agt));
    }
    els.designGrid.appendChild(frag);
    requestAnimationFrame(rescaleAllVisibleFrames);
    return;
  }

  for (const agt of run.agents) {
    updateDesignCardElement(run, agt);
  }
}

function buildDesignCardElement(run, agt) {
  const card = document.createElement("article");
  card.className = "design-card";
  card.tabIndex = 0;
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", agt.mutation_label || agt.direction_name);
  card.dataset.agentIndex = String(agt.agent_index);
  card.dataset.phase = agt.status;
  card.dataset.ready = agt.status === "ready" && agt.html ? "true" : "false";
  card.dataset.topPick = agt.is_top_pick ? "true" : "false";

  const numStr = String(agt.agent_index + 1).padStart(2, "0");
  const fullLabel = agt.mutation_label || agt.direction_name;
  const compactLabel =
    run.target_count >= 36 && !agt.mutation_label
      ? getShortName(agt.direction_id, agt.direction_name)
      : fullLabel;

  card.innerHTML = `
    <div class="tile-viewport" aria-busy="${agt.status !== "failed"}">
      <div class="tile-skeleton">
        <div class="skel-style" aria-hidden="true"></div>
        <span class="b3-pill skel-phase" data-tone="quiet">${agt.status === "ready" ? "Rendering" : statusLabel(agt.status)}</span>
      </div>
      <div class="tile-hover-bar">
        <button type="button" class="tile-hover-chip tile-hover-chip-open">Inspect</button>
        <button type="button" class="tile-hover-chip tile-hover-chip-fork">Fork ×16</button>
      </div>
    </div>
    <div class="tile-footer">
      <div class="tile-footer-left" title="${escapeHtml(fullLabel)}">
        <button class="tile-num agent-link" type="button" aria-haspopup="dialog" aria-label="Inspect agent ${numStr}">${numStr} ↗</button>
        <span class="tile-name">${escapeHtml(compactLabel)}</span>
      </div>
      <div class="tile-footer-right">
        <span class="tile-pick-pill" hidden></span>
        <button type="button" class="b3-btn tile-pin" data-size="sm" data-icon hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/>
          </svg>
        </button>
        <span class="tile-time tabular-nums">${agt.total_ms ? (agt.total_ms / 1000).toFixed(1) + "s" : statusLabel(agt.status)}</span>
      </div>
    </div>
  `;

  if (run.mode === "example") {
    card.querySelector(".tile-hover-chip-fork").remove();
  }
  const vp = card.querySelector(".tile-viewport");
  const dir = agentDirection(agt).direction;
  if (dir) vp.querySelector(".skel-style").innerHTML = swatch(dir);
  observeTileViewport(vp);

  card.addEventListener("click", (e) => {
    if (e.target.closest(".tile-pin")) return togglePin(agt.agent_index);
    if (e.target.closest(".agent-link") || card.dataset.ready !== "true") {
      inspectDesigner(agt.agent_index);
      return;
    }
    if (!choosing && e.target.closest(".tile-hover-chip-fork")) {
      e.stopPropagation();
      void launchForkFromTile(run.id, agt.agent_index);
      return;
    }
    if (card.dataset.ready === "true") {
      selectDesign(agt.agent_index);
    }
  });
  card.addEventListener("keydown", (e) => {
    if (e.target !== card) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      card.click();
    }
  });

  if (agt.status === "ready" && agt.html) {
    hydrateTileIframe(card, agt, false);
  }
  updatePickBadge(card, agt);
  return card;
}

function updateDesignCardElement(run, agt, animateReveal = false) {
  const card = els.designGrid.querySelector(`[data-agent-index="${agt.agent_index}"]`);
  if (!card) return;

  if (designer.open && designer.dataset.index === String(agt.agent_index)) refreshDesigner();
  card.dataset.phase = agt.status;
  const phaseEl = card.querySelector(".skel-phase");
  if (agt.status === "failed") card.querySelector(".tile-viewport").setAttribute("aria-busy","false");
  const timeEl = card.querySelector(".tile-time");

  if (phaseEl) {
    phaseEl.textContent = agt.status === "ready" ? "Rendering" : statusLabel(agt.status);
    phaseEl.dataset.tone =
      agt.status === "designing" || agt.status === "verifying"
        ? "brand"
        : agt.status === "vm_booted"
          ? "warning"
          : agt.status === "ready"
            ? "success"
            : "quiet";
  }
  if (timeEl) {
    timeEl.textContent = agt.total_ms ? `${(agt.total_ms / 1000).toFixed(1)}s` : statusLabel(agt.status);
  }

  if (agt.status === "ready" && agt.html && card.dataset.ready !== "true") {
    hydrateTileIframe(card, agt, animateReveal);
  }
  updatePickBadge(card, agt);
}

function hydrateTileIframe(card, agt, animateReveal) {
  const viewport = card.querySelector(".tile-viewport");
  viewport.dataset.title = agt.mutation_label || agt.direction_name;
  pendingHtml.set(viewport, {html:agt.html, sample:state.example?.agents.includes(agt) === true});
  state.visibility.observe(viewport);
  card.dataset.ready = "true";
  card.querySelector(".tile-pin").hidden = false;
  if (animateReveal) {
    card.classList.add("is-just-ready");
  }
}

function updatePickBadge(card, agt) {
  const badge = card.querySelector(".tile-pick-pill");
  card.dataset.topPick = agt.is_top_pick ? "true" : "false";
  if (!badge) return;
  if (agt.is_top_pick && agt.rank) {
    badge.hidden = false;
    badge.textContent = agt.rank === 1 ? "★ #1" : `#${agt.rank}`;
  } else {
    badge.hidden = true;
  }
}

// ── Infrastructure Proof Drawer ───────────────────────────────────────────────
function renderInfraProof(run) {
  els.infraModePill.textContent =
    run.mode === "demo"
      ? "Offline Demo Mode"
      : `Live COW Fork · ${run.vms_spawned} VMs`;
  els.infraModePill.dataset.tone = run.mode === "live" ? "success" : "warning";
  els.infraModelPill.textContent = run.model;

  els.infraParentId.textContent = run.parent_sandbox_id || "—";
  els.infraParentMs.textContent =
    run.boot_ms !== null
      ? `Boot ${Math.round(run.boot_ms)}ms · Seed ${Math.round(run.seed_ms || 0)}ms`
      : "Awaiting workspace";

  const batches = run.fork_batches || [];
  els.infraForkMs.textContent =
    run.fork_ms !== null
      ? `${Math.round(run.fork_ms)} ms per wave`
      : "—";
  const firstPhases = batches[0]?.server_timing || [];
  els.infraForkPhases.textContent =
    firstPhases.length > 0
      ? `Wave 1: ${firstPhases.map((p) => `${p.name}=${p.dur_ms}ms`).join(" · ")}`
      : `${batches.length} pipelined COW waves (≤19 concurrent VMs)`;

  if (run.scrape && run.scrape.status_code > 0) {
    els.infraScrapeVal.textContent = `HTTP ${run.scrape.status_code} · ${Math.round(run.scrape.latency_ms)}ms`;
    els.infraScrapeSub.textContent = run.scrape.title || run.scrape.final_url;
  } else if (run.input_kind === "pitch") {
    els.infraScrapeVal.textContent = "Direct Pitch";
    els.infraScrapeSub.textContent = "No external URL scrape needed";
  } else {
    els.infraScrapeVal.textContent = run.scrape?.error ? "Fallback Brief" : "—";
    els.infraScrapeSub.textContent = run.scrape?.error ? "Source unavailable" : "Waiting for source";
  }

  const totalTok = (run.prompt_tokens || 0) + (run.completion_tokens || 0);
  els.infraCostVal.textContent = formatUsd(run.cost_usd);
  els.infraTokensSub.textContent =
    totalTok > 0
      ? `${totalTok.toLocaleString()} tok · ${run.vms_cleaned}/${run.vms_spawned} VMs cleaned`
      : `${run.vms_cleaned}/${run.vms_spawned} VMs cleaned`;

  els.infraTableBody.innerHTML = run.agents
    .map((agt) => {
      const idx = String(agt.agent_index + 1).padStart(2, "0");
      const name = agt.mutation_label
        ? `${agt.mutation_label} (${agt.direction_name})`
        : agt.direction_name;
      const kb = agt.byte_size ? `${(agt.byte_size / 1024).toFixed(1)} KB · ${agt.svg_count} SVG` : "—";
      const sha = agt.sha256 ? agt.sha256.slice(0, 12) : "—";
      const score = agt.score !== null ? agt.score.toFixed(1) : "—";
      return `<tr>
        <td><button type="button" class="agent-link" data-designer="${agt.agent_index}" aria-label="Inspect designer ${idx}">${idx} ↗</button></td>
        <td><strong>${escapeHtml(name)}</strong></td>
        <td class="mono">${escapeHtml(agt.sandbox_id || "—")}</td>
        <td class="mono tabular-nums">${agt.infer_ms ? Math.round(agt.infer_ms) + "ms" : "—"}</td>
        <td class="mono tabular-nums">${agt.spec?.html_check === "unconfirmed" ? "Unconfirmed" : agt.exec_ms != null ? Math.round(agt.exec_ms) + "ms" : "—"}</td>
        <td class="mono tabular-nums">${kb}</td>
        <td class="mono">${sha}</td>
        <td class="mono tabular-nums">${agt.is_top_pick ? "★ " : ""}${score}</td>
      </tr>`;
    })
    .join("");
}

// ── Launch & SSE Live Streaming ───────────────────────────────────────────────
async function startNewRun(input, count) {
  const trimmed = input.trim();
  if (!trimmed || els.btnLaunch.disabled) return;

  stopActiveStream();
  const activity = beginDesignActivity(false, count);
  setBusyUi(true, demoMode ? "Simulating…" : "Starting designers…");

  try {
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The server resolves preset inputs. Freeform briefs work even before /api/meta loads.
      body: JSON.stringify({ input: trimmed, count }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Launch failed" }));
      throw new Error(err.detail || "Launch failed");
    }
    const { run } = await res.json();
    closePreviewModal();
    state.originalRun = run;
    state.forkedRun = null;
    state.activeView = "original";
    state.runStartedPerf = performance.now();
    renderFullView();
    if (document.activeElement === els.promptInput && els.promptInput.value.trim() === trimmed) els.promptInput.blur();
    attachRunStream(run.id, "original", activity);
  } catch (err) {
    setBusyUi(false);
    activity?.end("Could not start designers", {tone:"error"});
    setLiveStatus("error", "Could not start. Check the brief and retry.");
  }
}

async function launchForkFromTile(parentRunId, agentIndex, revision = "") {
  const parent = getDisplayedRun();
  if (els.btnLaunch.disabled || parent?.id !== parentRunId) return;
  stopActiveStream();
  const activity = beginDesignActivity(true, 16);
  setBusyUi(true, "Creating variations…");

  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(parentRunId)}/fork-winner`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent_index: agentIndex, revision }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Fork failed" }));
      throw new Error(err.detail || "Fork failed");
    }
    const { run } = await res.json();
    closePreviewModal();
    state.originalRun = parent;
    state.forkedRun = run;
    state.activeView = "forked";
    state.runStartedPerf = performance.now();
    renderFullView();
    attachRunStream(run.id, "forked", activity);
  } catch (err) {
    setBusyUi(false);
    activity?.end("Could not start variations", {tone:"error"});
    setLiveStatus("error", "Could not start variations. Try again.");
    if (!els.previewModal.hidden) document.getElementById("revision-note").textContent = "Could not start variations. Try again.";
  }
}

function attachRunStream(runId, slot, activity) {
  stopActiveStream();

  state.timerHandle = setInterval(() => {
    const run = slot === "forked" ? state.forkedRun : state.originalRun;
    if (!run) return;
    if (run.status === "completed" || run.status === "failed") {
      clearInterval(state.timerHandle);
      state.timerHandle = null;
      return;
    }
    if (
      (slot === "forked" && state.activeView === "forked") ||
      (slot === "original" && state.activeView === "original")
    ) {
      renderSpeedRace(run, performance.now() - state.runStartedPerf);
    }
  }, 100);

  const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  state.sse = es;

  const getSlotRun = () => (slot === "forked" ? state.forkedRun : state.originalRun);
  const setSlotRun = (r) => {
    if (slot === "forked") state.forkedRun = r;
    else state.originalRun = r;
  };

  function snapshot(run) {
    if (!run || !activity?.snapshot || state.sse !== es) return;
    activity.snapshot({
      agents:run.agents.map(a=>({
        key:String(a.agent_index), label:a.direction_name, group:a.direction_category,
        status:a.status, detail:a.spec?.html_check === "matched" ? "HTML matched" : statusLabel(a.status),
        ms:a.total_ms ?? undefined,
        inspect:()=>{
          if (getDisplayedRun()?.id !== run.id) {
            if (state.originalRun?.id !== run.id && state.forkedRun?.id !== run.id) return;
            state.activeView = state.originalRun?.id === run.id ? "original" : "forked";
            renderFullView();
          }
          inspectDesigner(a.agent_index);
        }
      })),
      vms:run.vms_spawned, released:run.vms_cleaned,
      costUsd:run.mode === "live" && run.status === "completed" ? run.cost_usd : undefined,
    });
  }
  const seen = new Set();
  function once(key, section, label, detail, tone = "info") {
    if (seen.has(key) || state.sse !== es) return;
    seen.add(key);
    activity?.log(section, label, {detail,tone});
  }
  function complete(run) {
    if (state.sse !== es || !run) return;
    setSlotRun(run);
    snapshot(run);
    const {ready, checked, unconfirmed, fallback, partial} = designResults(run);
    const demo = run.mode === "demo";
    const incomplete = run.vms_cleaned < run.vms_spawned;
    if (ready) {
      if (!seen.has("wave1") && run.fork_batches?.length) once("waves", "Sandboxes",
        `${run.fork_batches.length} fork waves recorded`, "Restored from the finished run");
      if (run.agents.some(a => a.spec?.headline_source === "response")) once("infer", "Inference",
        "Received design copy", "Compiled headlines, supporting copy and calls to action");
      if (checked || unconfirmed) once("checked", "Validation", `${checked}/${ready} HTML checks matched`,
        unconfirmed ? `${unconfirmed} unconfirmed · Local compiler metrics retained` : "Compared file size, SVG count and SHA-256",
        unconfirmed ? "warning" : "success");
      if (partial) once("partial", "Inference", "Kept partial replies", `${partial} with a complete headline · Templates fill missing fields`, "warning");
      if (fallback) once("fallback","Inference", "Used template headlines", `${fallback} responses needed a fallback`, "warning");
      if (!demo && run.completion_tokens > 0) once("tokens", "Inference","Model usage recorded",
        `${metric(run.prompt_tokens).toLocaleString()} input · ${metric(run.completion_tokens).toLocaleString()} output tokens`);
    }
    if (run.vms_spawned) once("clean", "Cleanup", `${metric(run.vms_cleaned)}/${metric(run.vms_spawned)} workspaces released`,
      incomplete ? "Some releases were not confirmed" : "Run cleanup complete", incomplete ? "warning" : "success");
    const elapsed = run.total_ms != null ? ` in ${(metric(run.total_ms)/1000).toFixed(1)}s` : "";
    activity?.end(`${ready} ${demo ? "simulated " : ""}designs ready${elapsed}`,
      {tone:unconfirmed || fallback || partial || incomplete ? "warning" : "success"});
    stopActiveStream();
    setBusyUi(false);
    setLiveStatus("live", `${demo ? "Simulated" : "Done"}${elapsed}`);
    renderFullView();
    showBriefSummary();
    void refreshHistoryList();
  }
  function fail(disconnected = false) {
    if (state.sse !== es) return;
    const run = getSlotRun();
    if (!disconnected) {
      run.status = "failed";
      for (const agent of run.agents) if (agent.status !== "ready") agent.status = "failed";
    }
    snapshot(run);
    const label = disconnected ? "Updates disconnected" : "Run stopped";
    activity?.end(label, {tone:disconnected ? "warning" : "error"});
    stopActiveStream();
    setBusyUi(false);
    setLiveStatus("error", disconnected ? "Check Runs for the result" : label);
    renderFullView();
    if (disconnected && getDisplayedRun()?.id === run.id) {
      document.getElementById("progress-title").textContent = "Last known progress";
      document.getElementById("progress-detail").textContent = "Open Runs to check for updates.";
    }
    void refreshHistoryList();
  }
  es.addEventListener("snapshot", (ev) => {
    if (state.sse !== es) return;
    const run = JSON.parse(ev.data).payload?.run;
    if (!run) return;
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
    setSlotRun(run);
    if (run.status === "completed") return complete(run);
    if (run.status === "failed") return fail();
    snapshot(run);
    once("snapshot", "Designers", `${metric(run.target_count)} directions assigned`,
      run.kind === "fork16" ? "Reusing the selected design" : run.input_kind === "url" ? "Reading site context" : "Using the supplied brief");
    if (run.parent_sandbox_id) {
      once("parent","Sandbox","Base workspace ready","Shared HTML checker prepared");
      once("infer", "Inference", `${metric(run.target_count)} copy requests queued`, "Headlines, actions and supporting copy");
    }
    if (run.completed_count) setLiveStatus("live", `${run.completed_count}/${run.target_count} designs ready`);
    renderFullView();
  });
  es.addEventListener("inference_started", (ev) => {
    const { count } = JSON.parse(ev.data).payload;
    once("infer","Inference", `${metric(count)} copy requests queued`, "Headlines, actions and supporting copy");
  });
  es.addEventListener("wave_released", (ev) => {
    const { vms_cleaned } = JSON.parse(ev.data).payload;
    const run = getSlotRun();
    run.vms_cleaned = vms_cleaned;
    snapshot(run);
    if (getDisplayedRun()?.id === run.id) els.kpiCleaned.textContent = `${vms_cleaned}/${run.vms_spawned}`;
  });

  es.addEventListener("scrape_done", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    run.scrape = data.payload.scrape;
    run.scrape_ms = data.payload.scrape_ms;
    const ok = run.scrape?.status_code >= 200 && run.scrape.status_code < 400 && !run.scrape.error;
    once("site","Vision", ok ? "Site context received" : "Site unavailable",
      ok ? `${metric(run.scrape_ms)} ms · ${run.scrape.photos?.length || 0} site images` : "Continuing with the brief", ok ? "success" : "warning");
    if (getDisplayedRun()?.id === run.id) renderFullView();
  });

  es.addEventListener("parent_booted", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    run.status = "running";
    run.parent_sandbox_id = data.payload.parent_sandbox_id;
    run.boot_ms = data.payload.boot_ms;
    run.seed_ms = data.payload.seed_ms;
    run.vms_spawned = 1;
    snapshot(run);
    once("parent","Sandbox","Base workspace ready",`${metric(run.boot_ms)} ms to boot · ${metric(run.seed_ms)} ms to seed`);
    setLiveStatus("warning", "Preparing designers…");
    if (getDisplayedRun()?.id === run.id) {
      renderBurstStrip(run);
      paintProgress(run);
    }
  });

  es.addEventListener("fork_wave", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    run.status = "running";
    if (data.payload.fork_ms) run.fork_ms = data.payload.fork_ms;
    run.vms_spawned = data.payload.vms_spawned;
    if (data.payload.batch) {
      run.fork_batches = run.fork_batches || [];
      run.fork_batches[data.payload.wave_index] = data.payload.batch;
    }
    const map = data.payload.sandbox_map || [];
    const wave = metric(data.payload.wave_index) + 1;
    once("wave"+wave,"Sandboxes",`Forked ${map.length} workspaces`,`Wave ${wave} of ${metric(data.payload.total_waves)}`);
    for (const item of map) {
      const agt = run.agents.find((a) => a.agent_index === item.agent_index);
      if (agt) {
        agt.sandbox_id = item.sandbox_id;
        agt.status = "designing";
      }
    }
    snapshot(run);
    setLiveStatus(
      "live",
      `Wave ${data.payload.wave_index + 1}/${data.payload.total_waves} · ${run.vms_spawned} VMs spawned`,
    );
    if (getDisplayedRun()?.id === run.id) {
      paintProgress(run);
      paintWaves(run);
      els.burstVmPill.textContent = `${run.vms_spawned} ${run.mode === "demo" ? "simulated VMs" : "VMs created"}`;
      for (const item of map) {
        const node = els.burstNodes.querySelector(`[data-index="${item.agent_index}"]`);
        if (node && node.dataset.state !== "ready") node.dataset.state = "designing";
        const agt = run.agents.find((a) => a.agent_index === item.agent_index);
        if (agt) updateDesignCardElement(run, agt, false);
      }
    }
  });

  es.addEventListener("agent_state", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    const agt = run.agents.find((a) => a.agent_index === data.payload.agent_index);
    if (!agt) return;
    agt.status = data.payload.status;
    if (agt.status === "verifying") {
      agt.infer_ms = data.payload.infer_ms;
      if (Number.isFinite(agt.infer_ms)) once("infer","Inference","Finished the first copy request",
        `${metric(agt.infer_ms)} ms · Fallbacks are listed in the designer details`);
      once("verify", "Validation", "Checking compiled HTML", "Checking structure, graphics and the file digest");
    }
    if (data.payload.sandbox_id) agt.sandbox_id = data.payload.sandbox_id;
    snapshot(run);
    if (getDisplayedRun()?.id === run.id) {
      const node = els.burstNodes.querySelector(`[data-index="${agt.agent_index}"]`);
      if (node && node.dataset.state !== "ready") node.dataset.state = agt.status;
      updateDesignCardElement(run, agt, false);
      paintProgress(run);
    }
  });

  es.addEventListener("agent_done", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    const updated = data.payload.agent;
    const idx = run.agents.findIndex((a) => a.agent_index === updated.agent_index);
    if (idx !== -1) run.agents[idx] = updated;
    run.completed_count = data.payload.completed_count;
    snapshot(run);
    if (run.completed_count === 1 || run.completed_count === run.target_count / 2) {
      once("ready"+run.completed_count, "Designers", `${metric(run.completed_count)} of ${metric(run.target_count)} ready`,
        "Open a finished page while the others build");
    }
    setLiveStatus("live", `${run.completed_count}/${run.target_count} designs ready`);
    if (getDisplayedRun()?.id === run.id) {
      const node = els.burstNodes.querySelector(`[data-index="${updated.agent_index}"]`);
      if (node) node.dataset.state = "ready";
      els.wallProgressPill.textContent = `${run.completed_count} / ${run.target_count} ready`;
      if (slot === "forked") {
        els.tabForked.textContent = `16 Forked Variations (${run.completed_count}/16)`;
      }
      updateDesignCardElement(run, updated, true);
      syncComparison(run);
      paintProgress(run);
      renderSpeedRace(run, performance.now() - state.runStartedPerf);
    }
  });

  es.addEventListener("run_done", (ev) => {
    const run = JSON.parse(ev.data).payload?.run;
    if (run?.status === "failed") return fail();
    complete(run || getSlotRun());
  });
  es.addEventListener("run_error", () => fail());
  es.onerror = () => {
    if (state.sse !== es) return;
    once("retry","Connection","Reconnecting", "The run may still be working", "warning");
    setLiveStatus("warning", "Reconnecting…");
    if (es.readyState === EventSource.CLOSED) return fail(true);
    state.reconnectTimer ??= setTimeout(() => fail(true), 15000);
  };
}

function stopActiveStream() {
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  if (state.sse) {
    state.sse.close();
    state.sse = null;
  }
  if (state.timerHandle) {
    clearInterval(state.timerHandle);
    state.timerHandle = null;
  }
}

function setBusyUi(busy, label = null) {
  els.btnLaunch.disabled = busy;
  els.btnHistory.disabled = busy;
  els.btnForkWinner.disabled = busy;
  document.body.classList.toggle("running", busy);
  els.btnLaunchLabel.textContent = busy
    ? label || `Launching ${state.selectedScale + 1} VMs…`
    : `Generate ${state.selectedScale} designs`;
}

function setLiveStatus(tone, text) {
  els.liveStatus.dataset.tone = tone;
  els.liveStatusText.textContent = text;
}

// ── Full-Screen Live Preview Modal ────────────────────────────────────────────
// The same inspector is available before an output exists and after verification.
const designer = document.getElementById("designer");
const designerFacts = document.getElementById("designer-facts");
function inspectDesigner(index) {
  const run = getDisplayedRun();
  const agent = run?.agents.find(a => a.agent_index === index);
  if (!agent) return;
  const { direction, recipe } = agentDirection(agent);
  noteExample(run);
  renderContribution(run, agent);
  const spec = agent.spec;
  // The label describes the actual compiled result, including older runs.
  const image = agent.html?.match(/<div class="art" role="img" aria-label="([^"]+)"/)?.[1]
    || agent.html?.match(/<div class="art"><svg[^>]*aria-label="([^"]+)"/)?.[1];
  const demo = run.mode === "demo";
  const ms = n => n == null ? "" : `${Math.round(n)} ms`;
  const rows = [
    ["Request", run.input], ...(spec?.revisions ?? []).map(edit=>["Edit",edit]), ["Direction", direction?.brief], ["Variation", recipe?.instruction],
    ["Status", run.mode === "example" ? "Example · No run" : [demo ? "Simulation" : spec?.served_model || run.model, statusLabel(agent.status), ms(agent.total_ms)].filter(Boolean).join(" · ")],
    ["Artwork", spec?.site_photo?.alt || image || (agent.html && (spec?.art?.image === "none" ? "Text only" : "Abstract graphic"))],
    ["Headline", spec?.headline], ["Supporting copy", spec?.subheadline],
    ["Actions", spec && [spec.cta_primary, spec.cta_secondary].filter(Boolean).join(" · ")],
    ["Requested model", !demo && spec?.served_model && run.model !== spec.served_model ? run.model : ""],
    ["Inference", ms(agent.infer_ms)], ["Check time", ms(agent.exec_ms)],
    ["Tokens", !demo && agent.prompt_tokens ? `${agent.prompt_tokens} in · ${agent.completion_tokens} out` : ""],
    ["Page", agent.byte_size ? `${(agent.byte_size/1024).toFixed(1)} KB HTML · ${agent.svg_count} SVG${agent.html?.includes("url(/photos/") ? " · Photo embedded on export" : ""}` : ""],
    ["Sandbox", agent.sandbox_id], ["SHA-256", agent.sha256],
  ];
  designer.dataset.index = String(index);
  designer.dataset.run = run.id;
  document.getElementById("designer-title").textContent = agentTitle(agent);
  designerFacts.replaceChildren();
  const metrics = document.getElementById("designer-metrics");
  metrics.replaceChildren();
  if (!designer.open) document.getElementById("designer-run").open = false;
  for (const [key, value] of rows) {
    if (!value) continue;
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = key;
    detail.textContent = value;
    const target = ["Requested model", "Inference", "Check time", "Tokens", "Page", "Sandbox", "SHA-256"].includes(key) ? metrics : designerFacts;
    target.append(term, detail);
  }
  document.getElementById("designer-run").hidden = !metrics.childElementCount;
  const preview = document.getElementById("designer-preview");
  preview.hidden = !agent.html || !els.previewModal.hidden;
  preview.onclick = () => { designer.close(); openPreviewModal(index); };
  if (!designer.open) designer.showModal();
}

document.getElementById("btn-designer").onclick = () => inspectDesigner(state.modalAgentIndex);
function refreshDesigner() {
  if (!designer.open) return;
  if (designer.dataset.run !== getDisplayedRun()?.id) designer.close();
  else inspectDesigner(Number(designer.dataset.index));
}

function openPreviewModal(agentIndex) {
  const run = getDisplayedRun();
  if (!run) return;
  const agt = run.agents.find((a) => a.agent_index === agentIndex);
  if (!agt || !agt.html) return;

  state.modalAgentIndex = agentIndex;

  els.modalIndexBadge.textContent = `#${String(agt.agent_index + 1).padStart(2, "0")}`;
  els.modalDirectionName.textContent = agt.mutation_label
    ? `${agt.mutation_label} · ${agt.direction_name}`
    : agt.direction_name;
  els.modalHeadlineSub.textContent = agt.spec?.headline || run.display_title;
  els.modalScorePill.textContent = run.mode === "example" ? "Example" : agt.rank ? `Rank ${agt.rank}` : statusLabel(agt.status);
  const example = run.mode === "example";
  revisionInput.value = "";
  document.getElementById("revision-note").textContent = demoMode ? "Simulation · Try color, type or a quoted CTA" : "16 designs · Uses credits · Public edits only";
  document.getElementById("fork-winner-label").textContent = "Vary ×16";
  const thread = document.getElementById("revision-thread");
  thread.textContent = (agt.spec?.revisions || []).map((edit,i)=>`${i+1}. ${edit}`).join("   ·   ");
  thread.hidden = !thread.textContent;
  document.getElementById("download-bundle").href = pageURL(run,agt)+"package.zip";
  compareExample.hidden = !example;
  document.getElementById("btn-designer").textContent = example ? "Details" : "Agent";
  els.btnDownloadHtml.download = example ? `fog-house-${agt.direction_id}.html` : "";
  els.btnDownloadHtml.href = pageURL(run, agt) + "html?download=1";
  els.copyHtmlLabel.textContent = "Copy HTML";

  const kb = (agt.byte_size / 1024).toFixed(1);
  els.modalProofLine.textContent = example ? `Example design · ${kb} KB`
    : run.mode === "demo" ? `Simulated run · ${kb} KB`
    : `${kb} KB · ${agt.svg_count} inline SVG · SHA ${agt.sha256 ? agt.sha256.slice(0, 12) : "—"}`;

  if (els.previewModal.hidden) setModalViewport(matchMedia("(max-width:640px)").matches ? "mobile" : "desktop");
  if (els.previewModal.hidden) state.returnTo = document.activeElement;
  els.previewModal.hidden = false;
  // A previous in-frame fragment navigation can leave Chromium displaying
  // a blank subframe on reuse. Mount the new document at the visible size.
  const frame = els.modalIframe.cloneNode(false);
  frame.srcdoc = previewHtml(agt.html);
  els.modalIframe.replaceWith(frame);
  els.modalIframe = frame;
  fitPreview();
  document.querySelector(".studio-shell").inert = true;
  els.btnModalClose.focus();
  document.body.style.overflow = "hidden";
}

function closePreviewModal() {
  if (els.previewModal.hidden) return;
  els.previewModal.hidden = true;
  document.querySelector(".studio-shell").inert = false;
  state.returnTo?.focus({preventScroll:true});
  document.body.style.overflow = "";
  state.modalAgentIndex = null;
}

// Keep the desktop layout available on a phone even when the dialog is narrow.
function fitPreview() {
  const wrap = els.modalIframeWrap;
  if (!wrap.clientWidth) return;
  const scale = wrap.dataset.viewport === "desktop" && wrap.clientWidth < 960 ? wrap.clientWidth / 1200 : 1;
  const frame = els.modalIframe;
  wrap.style.maxHeight = scale === 1 ? "" : `${Math.ceil(scale * 855)}px`;
  frame.style.width = scale === 1 ? "100%" : "1200px";
  frame.style.height = scale === 1 ? "100%" : `${100 / scale}%`;
  frame.style.transform = `scale(${scale})`;
}
new ResizeObserver(fitPreview).observe(els.modalIframeWrap);

function setModalViewport(mode) {
  els.modalIframeWrap.dataset.viewport = mode;
  fitPreview();
  const isDesk = mode === "desktop";
  els.btnVpDesktop.classList.toggle("active", isDesk);
  els.btnVpDesktop.setAttribute("aria-pressed", String(isDesk));
  els.btnVpMobile.classList.toggle("active", !isDesk);
  els.btnVpMobile.setAttribute("aria-pressed", String(!isDesk));
}

function browseModal(delta) {
  if (els.previewModal.hidden || state.modalAgentIndex === null) return;
  const run = getDisplayedRun();
  if (!run) return;
  const readyIndices = run.agents
    .filter((a) => a.status === "ready" && a.html)
    .map((a) => a.agent_index);
  if (readyIndices.length === 0) return;
  const pos = readyIndices.indexOf(state.modalAgentIndex);
  const nextPos = (pos + delta + readyIndices.length) % readyIndices.length;
  openPreviewModal(readyIndices[nextPos]);
}

// ── History Loader & Instant Replay ───────────────────────────────────────────
let historyRequest = 0;
async function refreshHistoryList() {
  const request = ++historyRequest;
  try {
    const res = await fetch("/api/runs?limit=25");
    if (!res.ok) return;
    const data = await res.json();
    if (request !== historyRequest || !Array.isArray(data?.runs)) return;
    state.runsHistory = data.runs;
    els.historyCount.textContent = String(state.runsHistory.length);
    renderHistoryModalList();
  } catch {
    // ignore
  }
}

function renderHistoryModalList() {
  if (state.runsHistory.length === 0) {
    els.historyList.innerHTML = `<div class="b3-well">No saved runs yet. Generate designs to save your first run.</div>`;
    return;
  }
  els.historyList.innerHTML = "";
  for (const item of state.runsHistory) {
    const btn = document.createElement("button");
    btn.type = "button";
    const current = item.id === getDisplayedRun()?.id;
    btn.className = B3UI.cn("history-item", current && "active");
    if (current) btn.setAttribute("aria-current", "true");
    const sec = item.total_ms ? `${(item.total_ms / 1000).toFixed(1)}s` : item.status;
    const kindLabel =
      item.kind === "fork16"
        ? "×16 Fork"
        : item.target_count >= 64
          ? "64× Mega"
          : item.target_count >= 36
            ? "36× Wall"
            : "16× Swarm";
    btn.innerHTML = `
      <div>
        <div class="history-item-title">${escapeHtml(item.display_title)}</div>
        <div class="history-item-meta tabular-nums">${item.completed_count}/${item.target_count} designs · ${sec} · ${formatUsd(item.cost_usd)} · ${item.vms_cleaned}/${item.vms_spawned} VMs</div>
      </div>
      <span class="b3-pill" data-tone="${item.status === "completed" ? "success" : "quiet"}">${kindLabel}</span>
    `;
    btn.addEventListener("click", () => {
      els.historyModal.hidden = true;
      void loadPersistedRun(item.id);
    });
    els.historyList.appendChild(btn);
  }
}

async function loadPersistedRun(runId) {
  stopActiveStream();
  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
    if (!res.ok) return;
    const { run } = await res.json();
    if (run.kind === "fork16") {
      state.forkedRun = run;
      state.activeView = "forked";
      if (run.parent_run_id === "example-fog-house") state.originalRun = state.example || await optionalData("/api/example?preview=1");
      else if (run.parent_run_id && state.originalRun?.id !== run.parent_run_id) {
        state.originalRun = null;
        const parentRes = await fetch(`/api/runs/${encodeURIComponent(run.parent_run_id)}`);
        if (parentRes.ok) {
          const parentData = await parentRes.json();
          state.originalRun = parentData.run;
        }
      }
    } else {
      state.originalRun = run;
      state.forkedRun = null;
      state.activeView = "original";
    }
    if (run.status === "failed") {
      for (const agent of run.agents) if (agent.status !== "ready") agent.status = "failed";
    }
    const original = state.originalRun || run;
    briefPanel.hidden = false;
    editBrief.hidden = true;
    els.promptInput.value = original.input;
    highlightActivePreset();
    if ([16, 36, 64].includes(original.target_count)) setSelectedScale(original.target_count);
    const sec = run.total_ms ? `${(run.total_ms / 1000).toFixed(1)}s` : run.status;
    setLiveStatus(run.status === "failed" ? "error" : "live", `Saved · ${sec}`);
    renderFullView();
    showBriefSummary();
    if (run.status !== "completed" && run.status !== "failed") {
      const activity = window.B3Activity?.start({title:"Following a saved run", mode:run.mode === "demo" ? "demo" : "live"});
      setBusyUi(true, "Following run…");
      state.runStartedPerf = performance.now();
      attachRunStream(run.id, state.activeView, activity);
    }
  } catch {
    setBusyUi(false);
    setLiveStatus("error", "Could not load the saved run.");
  }
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function statusLabel(status) {
  switch (status) {
    case "queued":
      return "Queued";
    case "vm_booted":
      return "Booted";
    case "designing":
      return "Designing";
    case "verifying":
      return "Verifying";
    case "ready":
      return "Ready";
    case "failed":
      return "Failed";
    default:
      return status;
  }
}

function formatUsd(val) {
  const num = Number(val || 0);
  if (num === 0) return "$0.000";
  if (num < 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toFixed(3)}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ── Event Wiring & Bootstrap ──────────────────────────────────────────────────
function bindEvents() {
  els.infraTableBody.addEventListener("click", event => {
    const item = event.target.closest("[data-designer]");
    if (item) inspectDesigner(Number(item.dataset.designer));
  });
  for (const btn of els.scaleSelector.querySelectorAll("button")) {
    btn.disabled = false;
    btn.addEventListener("click", () => {
      const next = Number(btn.dataset.scale);
      setSelectedScale(next);
      if (!getDisplayedRun() && state.meta && !els.btnLaunch.disabled) renderIdleCatalog();
    });
  }

  els.btnDensityCinema.addEventListener("click", () => setDensityMode("cinema"));
  els.btnDensityDetail.addEventListener("click", () => setDensityMode("detail"));

  els.promptInput.addEventListener("input", highlightActivePreset);
  els.promptInput.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!els.btnLaunch.disabled) els.launchForm.requestSubmit();
    }
  });

  els.launchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void startNewRun(els.promptInput.value, state.selectedScale);
  });
  els.btnLaunch.disabled = false;

  els.tabOriginal.addEventListener("click", () => {
    state.activeView = "original";
    renderFullView();
  });

  els.tabForked.addEventListener("click", () => {
    if (!state.forkedRun) return;
    state.activeView = "forked";
    renderFullView();
  });

  els.btnInfraJump.addEventListener("click", () => {
    els.infraDrawer.open = true;
    els.infraDrawer.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  els.btnHistory.addEventListener("click", () => {
    void refreshHistoryList();
    els.historyModal.hidden = false;
  });

  els.btnHistoryClose.addEventListener("click", () => {
    els.historyModal.hidden = true;
  });

  els.historyModal.addEventListener("click", (e) => {
    if (e.target === els.historyModal) els.historyModal.hidden = true;
  });

  els.btnModalClose.addEventListener("click", closePreviewModal);
  els.previewModal.addEventListener("click", (e) => {
    if (e.target === els.previewModal) closePreviewModal();
  });

  els.btnVpDesktop.addEventListener("click", () => setModalViewport("desktop"));
  els.btnVpMobile.addEventListener("click", () => setModalViewport("mobile"));

  els.btnCopyHtml.addEventListener("click", async () => {
    const run = getDisplayedRun();
    const agt = run?.agents.find((a) => a.agent_index === state.modalAgentIndex);
    if (!agt?.html) return;
    try {
      await navigator.clipboard.writeText(await portable(run,agt));
      els.copyHtmlLabel.textContent = "Copied!";
      setTimeout(() => {
        els.copyHtmlLabel.textContent = "Copy HTML";
      }, 1600);
    } catch {
      els.copyHtmlLabel.textContent = "Copy failed";
    }
  });

  document.getElementById("btn-export").onclick = () => {
    const agent = getDisplayedRun()?.agents.find(item => item.agent_index === state.modalAgentIndex);
    const photo = agent?.spec?.site_photo;
    const notice = document.getElementById("photo-notice");
    notice.hidden = !photo;
    notice.textContent = photo ? `Includes an image from ${photo.source}. Check reuse rights before publishing.` : "";
    exportDialog.showModal();
  };
  revisionInput.oninput = () => {
    document.getElementById("fork-winner-label").textContent = revisionInput.value.trim() ? "Refine ×16" : "Vary ×16";
  };
  revisionInput.onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      revisionInput.form.requestSubmit();
    }
  };
  document.getElementById("revision-form").onsubmit = event => {
    event.preventDefault();
    const run = getDisplayedRun();
    if (!run || state.modalAgentIndex === null) return;
    void launchForkFromTile(run.id, state.modalAgentIndex,revisionInput.value.trim());
  };

  document.addEventListener("keydown", (e) => {
    if (designer.open || exportDialog.open || e.target === revisionInput && e.key !== "Escape") return;
    if (e.key === "Escape") {
      if (comparison.open) return;
      if (choosing) compare.click();
      if (!els.previewModal.hidden) closePreviewModal();
      if (!els.historyModal.hidden) els.historyModal.hidden = true;
    } else if (!els.previewModal.hidden && e.key === "ArrowRight") {
      browseModal(1);
    } else if (!els.previewModal.hidden && e.key === "ArrowLeft") {
      browseModal(-1);
    }
  });
}

// Catalog, gallery and saved runs are independent enhancements. A late response
// must never replace the active wall, selection, brief or run status.
async function optionalData(path) {
  try {
    const res = await fetch(path);
    if (res.ok) return await res.json();
  } catch {
    // Generation still works without these optional resources.
  }
  return null;
}

async function loadCatalog() {
  const data = await optionalData("/api/meta");
  if (![data?.presets, data?.directions, data?.mutations].every(items =>
    Array.isArray(items) && items.every(item => item && typeof item === "object")
  )) return;
  state.meta = data;
  renderPresets();
  if (state.example && !state.originalRun) styleToggle.hidden = false;
  const run = getDisplayedRun();
  for (const pending of els.designGrid.querySelectorAll(".tile-skeleton .skel-style:empty")) {
    const idx = Number(pending.closest("[data-agent-index]").dataset.agentIndex);
    const agent = run?.agents.find(a=>a.agent_index === idx);
    const dir = agent && agentDirection(agent).direction;
    if (dir) pending.innerHTML = swatch(dir);
  }
}

async function loadExamples() {
  const example = await optionalData("/api/example?preview=1");
  if (example?.mode !== "example" || !Array.isArray(example.agents) || !example.agents.length ||
      !example.agents.every(agent => agent?.html && agent.direction_name)) return;
  state.example = example;
  if (!state.originalRun) renderFullView();
}

async function loadStudio() {
  await Promise.all([loadCatalog(), loadExamples()]);
  if (state.originalRun || state.example) return;
  if (state.meta) renderIdleCatalog();
  else {
    els.wallTitle.textContent = "Examples unavailable";
    els.wallProgressPill.hidden = true;
  }
}

function boot() {
  initTheme();
  initTileScaling();
  bindEvents();
  setSelectedScale(16);
  if (!demoMode) document.getElementById("brief-notice").textContent += " · Live runs use credits";
  document.body.classList.toggle("offline", demoMode);
  setLiveStatus("live", demoMode ? "Ready" : "Live mode");
  renderPresets();
  void refreshHistoryList();
  void loadStudio().catch(() => {
    if (!state.originalRun && !els.btnLaunch.disabled) setLiveStatus("warning", "Examples unavailable");
  });
}

boot();
