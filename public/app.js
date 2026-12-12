// Design Swarm Studio v2 — 36-Site 6×6 Cinema Wall, 64-Site 8×8 Mega Wall & 16-Way Fork Winner
// Streams 16 / 36 / 64 live Firecracker microVM designers onto a scaled <iframe> mosaic.

const state = {
  meta: null,
  selectedScale: 36, // 16 | 36 | 64
  densityMode: "cinema", // "cinema" | "detail"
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

function getDisplayedRun() {
  return state.activeView === "forked" && state.forkedRun
    ? state.forkedRun
    : state.originalRun;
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
  const saved = localStorage.getItem("b3-design-swarm-theme") || "light";
  applyTheme(saved);
  els.btnTheme.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("b3-design-swarm-theme", next);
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
    els.btnLaunchLabel.textContent = `Launch ${state.selectedScale} Designers`;
  }
}

function setDensityMode(mode) {
  state.densityMode = mode === "detail" ? "detail" : "cinema";
  const isCinema = state.densityMode === "cinema";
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
function initTileScaling() {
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
  const presets = state.meta?.presets || [];
  els.presetsList.innerHTML = "";
  for (const preset of presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-chip";
    btn.dataset.presetId = preset.id;
    btn.innerHTML = `<span>${escapeHtml(preset.label)}</span><span class="preset-chip-kind">${preset.kind === "url" ? "URL" : "Pitch"}</span>`;
    btn.addEventListener("click", () => {
      els.promptInput.value = preset.input;
      highlightActivePreset(preset.id);
      void startNewRun(preset.input, preset.id, state.selectedScale);
    });
    els.presetsList.appendChild(btn);
  }
}

function highlightActivePreset(presetId) {
  for (const btn of els.presetsList.querySelectorAll(".preset-chip")) {
    btn.classList.toggle("active", btn.dataset.presetId === presetId);
  }
}

// ── Main Render Orchestrator ──────────────────────────────────────────────────
function renderFullView() {
  const run = getDisplayedRun();
  const hasForked = Boolean(state.forkedRun);
  els.viewTabs.hidden = !hasForked;
  if (hasForked && state.originalRun) {
    const isForkTab = state.activeView === "forked";
    els.tabOriginal.classList.toggle("active", !isForkTab);
    els.tabOriginal.setAttribute("aria-selected", String(!isForkTab));
    els.tabOriginal.textContent = `${state.originalRun.target_count} Originals`;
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

  els.wallTitle.textContent = run.display_title;
  if (run.scrape && run.scrape.status_code > 0) {
    els.wallScrapePill.hidden = false;
    els.wallScrapePill.dataset.tone = "success";
    els.wallScrapePill.textContent = `Live Scraped · ${Math.round(run.scrape.latency_ms)}ms`;
  } else if (run.input_kind === "pitch") {
    els.wallScrapePill.hidden = false;
    els.wallScrapePill.dataset.tone = "quiet";
    els.wallScrapePill.textContent = "Startup Pitch Brief";
  } else {
    els.wallScrapePill.hidden = true;
  }

  renderBurstStrip(run);
  renderSpeedRace(run);
  renderWallCards(run);
  renderInfraProof(run);
}

function renderIdleCatalog() {
  const count = state.selectedScale;
  const directions = (state.meta?.directions || []).slice(0, count);
  els.designGrid.dataset.cols = String(resolveGridColumns(count));
  els.wallTitle.textContent = `Ready — pick a website to launch ${count} live AI designers`;
  els.wallProgressPill.textContent = `${count} art directions standing by`;
  els.wallProgressPill.dataset.tone = "quiet";
  els.wallScrapePill.hidden = true;

  els.burstNodes.dataset.scale = String(count);
  els.burstNodes.innerHTML = "";
  for (let i = 0; i < count; i += 1) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "burst-node";
    dot.textContent = String(i + 1).padStart(2, "0");
    dot.dataset.state = "queued";
    dot.addEventListener("click", () => {
      void startNewRun(els.promptInput.value.trim() || "stripe.com", null, state.selectedScale);
    });
    els.burstNodes.appendChild(dot);
  }

  els.designGrid.innerHTML = "";
  for (const dir of directions) {
    const card = document.createElement("div");
    card.className = "design-card";
    card.dataset.ready = "false";
    card.innerHTML = `
      <div class="tile-viewport">
        <div class="tile-skeleton" style="animation:none">
          <div class="skel-top">
            <span class="skel-idx">${String(dir.index + 1).padStart(2, "0")}</span>
            <span class="b3-pill" data-tone="quiet">${escapeHtml(dir.category)}</span>
          </div>
          <div class="skel-dir">${escapeHtml(dir.name)}</div>
          <div class="skel-bottom"><span>MicroVM</span><span class="mono">512 MiB</span></div>
        </div>
      </div>
      <div class="tile-footer">
        <div class="tile-footer-left">
          <span class="tile-num">${String(dir.index + 1).padStart(2, "0")}</span>
          <span class="tile-name">${escapeHtml(dir.short_name || dir.name)}</span>
        </div>
        <span class="tile-time">Ready</span>
      </div>`;
    card.addEventListener("click", () => {
      void startNewRun(els.promptInput.value.trim() || "stripe.com", null, state.selectedScale);
    });
    els.designGrid.appendChild(card);
  }
}

function renderBurstStrip(run) {
  const target = run.target_count;
  const waveCount = run.fork_batches?.length || (target === 64 ? 8 : target === 36 ? 4 : 2);
  const waveSize = target === 36 ? 9 : 8;

  els.burstTitle.textContent =
    run.kind === "fork16" ? "Winner → 16 COW Fork" : `1 → ${target} Fork Burst`;
  els.burstForkPill.textContent =
    run.fork_ms !== null
      ? `${waveCount}×${waveSize} Waves · ${Math.round(run.fork_ms)}ms avg`
      : `${waveCount}×${waveSize} COW Waves`;
  els.burstVmPill.textContent = `${run.vms_spawned || target + 1} Firecracker VMs`;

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
      if (agt.status === "ready" && agt.html) {
        openPreviewModal(agt.agent_index);
      } else {
        const card = els.designGrid.querySelector(`[data-agent-index="${agt.agent_index}"]`);
        card?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    els.burstNodes.appendChild(node);
  }

  const wallSec = run.total_ms ? (run.total_ms / 1000).toFixed(1) : "0.0";
  els.kpiClock.textContent = `${wallSec}s`;
  els.kpiCost.textContent = formatUsd(run.cost_usd);
  els.kpiCleaned.textContent = `${run.vms_cleaned}/${run.vms_spawned || target + 1}`;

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

function renderSpeedRace(run, liveElapsedMs = null) {
  const isRunning = run.status === "booting" || run.status === "forking" || run.status === "running";
  const elapsedMs = isRunning
    ? (liveElapsedMs ?? Math.max(100, performance.now() - state.runStartedPerf))
    : (run.total_ms ?? 0);
  const elapsedSec = elapsedMs / 1000;
  const count = run.target_count;
  const legacyTargetS = run.legacy_est_s || (count >= 64 ? 380 : count >= 36 ? 210 : 95);
  const legacyCost = run.legacy_est_cost_usd || (count >= 64 ? 1.65 : count >= 36 ? 0.95 : 0.45);
  const legacyDurText = formatLegacyEstDuration(legacyTargetS);

  els.raceSubtitle.textContent =
    run.kind === "fork16"
      ? `16 COW-forked mutations · 1 winning microVM`
      : `${count} isolated computers designing simultaneously`;

  if (isRunning) {
    const b3Pct = Math.max(8, Math.min(96, Math.round((run.completed_count / count) * 90 + 8)));
    els.b3RaceBar.style.width = `${b3Pct}%`;
    els.b3RaceBar.classList.remove("is-done");
    const phaseText =
      run.status === "booting"
        ? "Booting parent VM & scraping"
        : `${run.completed_count}/${count} live websites ready`;
    els.b3RaceReadout.textContent = `${count} isolated computers · ${elapsedSec.toFixed(1)}s · ${phaseText}`;

    const legacyPct = Math.min(20, Math.max(3, (elapsedSec / legacyTargetS) * 100));
    const provIdx = Math.min(count, Math.max(1, Math.floor(elapsedSec / 2.8) + 1));
    els.legacyRaceBar.style.width = `${legacyPct}%`;
    els.legacyRaceReadout.textContent = `Booting VM ${provIdx} of ${count}… ${legacyDurText} · $${legacyCost.toFixed(2)} · 4 vendors`;
    els.raceAdvantagePill.textContent = `Streaming ${run.completed_count}/${count} live…`;
    els.raceAdvantagePill.dataset.tone = "brand";
    els.kpiClock.textContent = `${elapsedSec.toFixed(1)}s`;
    return;
  }

  const safeCost = Math.max(0.001, run.cost_usd || 0.007);
  const speedMult = elapsedSec > 0 ? Math.max(2, Math.round(legacyTargetS / elapsedSec)) : 40;
  const costMult = Math.max(2, Math.round(legacyCost / safeCost));

  els.b3RaceBar.style.width = "100%";
  els.b3RaceBar.classList.add("is-done");
  els.b3RaceReadout.textContent = `${count} isolated computers · ${elapsedSec.toFixed(1)}s · ${formatUsd(run.cost_usd)} · 1 platform`;

  const legacyPctAtFinish = Math.max(5, Math.min(18, Math.round((elapsedSec / legacyTargetS) * 100)));
  els.legacyRaceBar.style.width = `${legacyPctAtFinish}%`;
  const provAtFinish = Math.min(count, Math.max(2, Math.floor(elapsedSec / 1.9)));
  els.legacyRaceReadout.textContent = `Still booting VM ${provAtFinish} of ${count} (${legacyDurText} · $${legacyCost.toFixed(2)} · 4 vendors)`;

  els.raceAdvantagePill.textContent = `${speedMult}× faster · ${costMult}× cheaper`;
  els.raceAdvantagePill.dataset.tone = "success";
}

function renderWallCards(run) {
  els.wallProgressPill.textContent = `${run.completed_count} / ${run.target_count} ready`;
  els.wallProgressPill.dataset.tone =
    run.status === "completed" ? "success" : run.status === "failed" ? "error" : "brand";

  if (
    els.designGrid.dataset.runId !== run.id ||
    els.designGrid.children.length !== run.agents.length
  ) {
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
  card.dataset.agentIndex = String(agt.agent_index);
  card.dataset.ready = agt.status === "ready" && agt.html ? "true" : "false";
  card.dataset.topPick = agt.is_top_pick ? "true" : "false";

  const numStr = String(agt.agent_index + 1).padStart(2, "0");
  const fullLabel = agt.mutation_label || agt.direction_name;
  const compactLabel =
    run.target_count >= 36 && !agt.mutation_label
      ? getShortName(agt.direction_id, agt.direction_name)
      : fullLabel;

  card.innerHTML = `
    <div class="tile-viewport">
      <iframe class="tile-iframe" sandbox="allow-same-origin" loading="eager" title="${escapeHtml(fullLabel)}" hidden></iframe>
      <div class="tile-skeleton">
        <div class="skel-top">
          <span class="skel-idx">${numStr}</span>
          <span class="b3-pill skel-phase" data-tone="quiet">${statusLabel(agt.status)}</span>
        </div>
        <div class="skel-dir">${escapeHtml(compactLabel)}</div>
        <div class="skel-bars"><div class="skel-bar w80"></div><div class="skel-bar w55"></div></div>
        <div class="skel-bottom">
          <span class="skel-vm mono">${agt.sandbox_id ? agt.sandbox_id.slice(0, 11) + "…" : "Queued"}</span>
          <span>${escapeHtml(agt.direction_category)}</span>
        </div>
      </div>
      <div class="tile-hover-bar">
        <button type="button" class="tile-hover-chip tile-hover-chip-open">Inspect</button>
        <button type="button" class="tile-hover-chip tile-hover-chip-fork">Fork ×16</button>
      </div>
    </div>
    <div class="tile-footer">
      <div class="tile-footer-left" title="${escapeHtml(fullLabel)}">
        <span class="tile-num">${numStr}</span>
        <span class="tile-name">${escapeHtml(compactLabel)}</span>
      </div>
      <div class="tile-footer-right">
        <span class="tile-pick-pill" hidden></span>
        <span class="tile-time tabular-nums">${agt.total_ms ? (agt.total_ms / 1000).toFixed(1) + "s" : statusLabel(agt.status)}</span>
      </div>
    </div>
  `;

  const vp = card.querySelector(".tile-viewport");
  observeTileViewport(vp);

  card.addEventListener("click", (e) => {
    if (e.target.closest(".tile-hover-chip-fork")) {
      e.stopPropagation();
      void launchForkFromTile(run.id, agt.agent_index);
      return;
    }
    if (card.dataset.ready === "true") {
      openPreviewModal(agt.agent_index);
    }
  });
  card.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && card.dataset.ready === "true") {
      e.preventDefault();
      openPreviewModal(agt.agent_index);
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

  const phaseEl = card.querySelector(".skel-phase");
  const vmEl = card.querySelector(".skel-vm");
  const timeEl = card.querySelector(".tile-time");

  if (phaseEl) {
    phaseEl.textContent = statusLabel(agt.status);
    phaseEl.dataset.tone =
      agt.status === "designing" || agt.status === "verifying"
        ? "brand"
        : agt.status === "vm_booted"
          ? "warning"
          : agt.status === "ready"
            ? "success"
            : "quiet";
  }
  if (vmEl && agt.sandbox_id) {
    vmEl.textContent = `${agt.sandbox_id.slice(0, 11)}…`;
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
  const frame = card.querySelector(".tile-iframe");
  const skel = card.querySelector(".tile-skeleton");
  const vp = card.querySelector(".tile-viewport");
  if (!frame) return;

  frame.srcdoc = agt.html;
  frame.hidden = false;
  if (skel) skel.hidden = true;
  card.dataset.ready = "true";
  if (vp && vp.clientWidth > 0) {
    frame.style.transform = `scale(${vp.clientWidth / 1200})`;
  }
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
  els.infraModelPill.textContent = `${run.model} · 0 keys`;

  els.infraParentId.textContent = run.parent_sandbox_id || "—";
  els.infraParentMs.textContent =
    run.boot_ms !== null
      ? `Boot ${Math.round(run.boot_ms)}ms · Seed ${Math.round(run.seed_ms || 0)}ms`
      : "Warm snapshot parent";

  const batches = run.fork_batches || [];
  els.infraForkMs.textContent =
    run.fork_ms !== null
      ? `${Math.round(run.fork_ms)} ms avg (${batches.length} waves)`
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
    els.infraScrapeSub.textContent = run.scrape?.error || "POST /v1/vision/scrape";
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
        <td class="mono">${idx}</td>
        <td><strong>${escapeHtml(name)}</strong></td>
        <td class="mono">${escapeHtml(agt.sandbox_id || "—")}</td>
        <td class="mono tabular-nums">${agt.infer_ms ? Math.round(agt.infer_ms) + "ms" : "—"}</td>
        <td class="mono tabular-nums">${agt.exec_ms ? Math.round(agt.exec_ms) + "ms" : "—"}</td>
        <td class="mono tabular-nums">${kb}</td>
        <td class="mono">${sha}</td>
        <td class="mono tabular-nums">${agt.is_top_pick ? "★ " : ""}${score}</td>
      </tr>`;
    })
    .join("");
}

// ── Launch & SSE Live Streaming ───────────────────────────────────────────────
async function startNewRun(input, presetId = null, count = state.selectedScale) {
  const trimmed = input.trim();
  if (!trimmed) return;

  stopActiveStream();
  setBusyUi(true, `Launching ${count + 1} VMs…`);

  try {
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: trimmed, preset_id: presetId, count }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Launch failed" }));
      throw new Error(err.detail || "Launch failed");
    }
    const { run } = await res.json();
    state.originalRun = run;
    state.forkedRun = null;
    state.activeView = "original";
    state.runStartedPerf = performance.now();
    renderFullView();
    attachRunStream(run.id, "original");
  } catch (err) {
    setBusyUi(false);
    setLiveStatus("error", err instanceof Error ? err.message : "Failed to launch");
  }
}

async function launchForkFromTile(parentRunId, agentIndex) {
  closePreviewModal();
  stopActiveStream();
  setBusyUi(true, "Forking ×16 VMs…");

  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(parentRunId)}/fork-winner`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent_index: agentIndex }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Fork failed" }));
      throw new Error(err.detail || "Fork failed");
    }
    const { run } = await res.json();
    state.forkedRun = run;
    state.activeView = "forked";
    state.runStartedPerf = performance.now();
    renderFullView();
    attachRunStream(run.id, "forked");
  } catch (err) {
    setBusyUi(false);
    setLiveStatus("error", err instanceof Error ? err.message : "Failed to fork winner");
  }
}

function attachRunStream(runId, slot) {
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

  es.addEventListener("snapshot", (ev) => {
    const data = JSON.parse(ev.data);
    if (data.payload?.run) {
      setSlotRun(data.payload.run);
      renderFullView();
    }
  });

  es.addEventListener("scrape_done", (ev) => {
    const data = JSON.parse(ev.data);
    const run = getSlotRun();
    if (!run) return;
    run.scrape = data.payload.scrape;
    run.scrape_ms = data.payload.scrape_ms;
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
    setLiveStatus("warning", `Parent VM booted · forking ${run.target_count} VMs…`);
    if (getDisplayedRun()?.id === run.id) renderBurstStrip(run);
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
    for (const item of map) {
      const agt = run.agents.find((a) => a.agent_index === item.agent_index);
      if (agt) {
        agt.sandbox_id = item.sandbox_id;
        agt.status = "designing";
      }
    }
    setLiveStatus(
      "live",
      `Wave ${data.payload.wave_index + 1}/${data.payload.total_waves} · ${run.vms_spawned} VMs spawned`,
    );
    if (getDisplayedRun()?.id === run.id) {
      els.burstVmPill.textContent = `${run.vms_spawned} Firecracker VMs`;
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
    if (data.payload.sandbox_id) agt.sandbox_id = data.payload.sandbox_id;
    if (getDisplayedRun()?.id === run.id) {
      const node = els.burstNodes.querySelector(`[data-index="${agt.agent_index}"]`);
      if (node && node.dataset.state !== "ready") node.dataset.state = agt.status;
      updateDesignCardElement(run, agt, false);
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
    setLiveStatus("live", `${run.completed_count}/${run.target_count} websites live`);
    if (getDisplayedRun()?.id === run.id) {
      const node = els.burstNodes.querySelector(`[data-index="${updated.agent_index}"]`);
      if (node) node.dataset.state = "ready";
      els.wallProgressPill.textContent = `${run.completed_count} / ${run.target_count} ready`;
      if (slot === "forked") {
        els.tabForked.textContent = `16 Forked Variations (${run.completed_count}/16)`;
      }
      updateDesignCardElement(run, updated, true);
      renderSpeedRace(run, performance.now() - state.runStartedPerf);
    }
  });

  es.addEventListener("run_done", (ev) => {
    const data = JSON.parse(ev.data);
    if (data.payload?.run) {
      setSlotRun(data.payload.run);
    }
    stopActiveStream();
    setBusyUi(false);
    const finalRun = getSlotRun();
    if (finalRun) {
      const sec = finalRun.total_ms ? (finalRun.total_ms / 1000).toFixed(1) : "0.0";
      setLiveStatus("live", `Done · ${finalRun.completed_count}/${finalRun.target_count} in ${sec}s`);
    }
    renderFullView();
    void refreshHistoryList();
  });

  es.addEventListener("run_error", (ev) => {
    const data = JSON.parse(ev.data);
    stopActiveStream();
    setBusyUi(false);
    setLiveStatus("error", data.payload?.error || "Run failed");
    void refreshHistoryList();
  });

  es.onerror = () => {
    const run = getSlotRun();
    if (run && (run.status === "completed" || run.status === "failed")) {
      stopActiveStream();
    }
  };
}

function stopActiveStream() {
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
  els.btnLaunchLabel.textContent = busy
    ? label || `Launching ${state.selectedScale + 1} VMs…`
    : `Launch ${state.selectedScale} Designers`;
}

function setLiveStatus(tone, text) {
  els.liveStatus.dataset.tone = tone;
  els.liveStatusText.textContent = text;
}

// ── Full-Screen Live Preview Modal ────────────────────────────────────────────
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
  els.modalScorePill.textContent =
    agt.score !== null ? `${agt.is_top_pick ? "★ " : ""}${agt.score.toFixed(1)}` : "Verified";
  els.modalIframe.srcdoc = agt.html;
  els.btnDownloadHtml.href = `/api/runs/${encodeURIComponent(run.id)}/agents/${agt.agent_index}/html?download=1`;
  els.copyHtmlLabel.textContent = "Copy HTML";

  const kb = (agt.byte_size / 1024).toFixed(1);
  els.modalProofLine.textContent = `Verified in Firecracker ${agt.sandbox_id || "microVM"} · ${kb} KB · ${agt.svg_count} inline SVG · ${agt.broken_img_count} broken imgs · SHA ${agt.sha256 ? agt.sha256.slice(0, 12) : "—"}`;

  setModalViewport("desktop");
  els.previewModal.hidden = false;
  document.body.style.overflow = "hidden";
}

function closePreviewModal() {
  els.previewModal.hidden = true;
  document.body.style.overflow = "";
  state.modalAgentIndex = null;
}

function setModalViewport(mode) {
  els.modalIframeWrap.dataset.viewport = mode;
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
async function refreshHistoryList() {
  try {
    const res = await fetch("/api/runs?limit=25");
    if (!res.ok) return;
    const data = await res.json();
    state.runsHistory = data.runs || [];
    els.historyCount.textContent = String(state.runsHistory.length);
    renderHistoryModalList();
  } catch {
    // ignore
  }
}

function renderHistoryModalList() {
  if (state.runsHistory.length === 0) {
    els.historyList.innerHTML = `<div class="b3-well">No saved runs yet. Launch a 36 or 64-designer swarm above!</div>`;
    return;
  }
  els.historyList.innerHTML = "";
  for (const item of state.runsHistory) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "history-item";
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
      if (run.parent_run_id && state.originalRun?.id !== run.parent_run_id) {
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
      els.promptInput.value = run.input;
      highlightActivePreset(run.preset_id);
      if (run.target_count === 16 || run.target_count === 36 || run.target_count === 64) {
        setSelectedScale(run.target_count);
      }
    }
    const sec = run.total_ms ? `${(run.total_ms / 1000).toFixed(1)}s` : run.status;
    setLiveStatus("live", `Loaded · ${run.completed_count}/${run.target_count} in ${sec}`);
    renderFullView();
  } catch {
    // ignore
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
  for (const btn of els.scaleSelector.querySelectorAll("button")) {
    btn.addEventListener("click", () => {
      const next = Number(btn.dataset.scale);
      setSelectedScale(next);
      if (!getDisplayedRun()) renderIdleCatalog();
    });
  }

  els.btnDensityCinema.addEventListener("click", () => setDensityMode("cinema"));
  els.btnDensityDetail.addEventListener("click", () => setDensityMode("detail"));

  els.launchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = els.promptInput.value.trim();
    if (!val) return;
    highlightActivePreset(null);
    void startNewRun(val, null, state.selectedScale);
  });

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
      await navigator.clipboard.writeText(agt.html);
      els.copyHtmlLabel.textContent = "Copied!";
      setTimeout(() => {
        els.copyHtmlLabel.textContent = "Copy HTML";
      }, 1600);
    } catch {
      els.copyHtmlLabel.textContent = "Copy failed";
    }
  });

  els.btnForkWinner.addEventListener("click", () => {
    const run = getDisplayedRun();
    if (!run || state.modalAgentIndex === null) return;
    void launchForkFromTile(run.id, state.modalAgentIndex);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!els.previewModal.hidden) closePreviewModal();
      if (!els.historyModal.hidden) els.historyModal.hidden = true;
    } else if (!els.previewModal.hidden && e.key === "ArrowRight") {
      browseModal(1);
    } else if (!els.previewModal.hidden && e.key === "ArrowLeft") {
      browseModal(-1);
    }
  });
}

async function boot() {
  initTheme();
  initTileScaling();
  bindEvents();
  setSelectedScale(36);

  const [metaRes, runsRes] = await Promise.all([
    fetch("/api/meta"),
    fetch("/api/runs?limit=25"),
  ]);
  if (metaRes.ok) {
    state.meta = await metaRes.json();
    renderPresets();
  }
  if (runsRes.ok) {
    const runsData = await runsRes.json();
    state.runsHistory = runsData.runs || [];
    els.historyCount.textContent = String(state.runsHistory.length);
    renderHistoryModalList();

    // Auto-load the latest completed 36-site Cinema Wall (or 64 Mega / 16 fallback)
    const latestWall =
      state.runsHistory.find((r) => r.kind === "swarm36" && r.status === "completed") ||
      state.runsHistory.find((r) => r.kind === "swarm64" && r.status === "completed") ||
      state.runsHistory.find((r) => r.status === "completed");
    if (latestWall) {
      await loadPersistedRun(latestWall.id);
      return;
    }
  }

  renderIdleCatalog();
}

void boot();
