<p align="center">
  <img src="./assets/hero-banner.png" alt="Design Swarm on B3IQ" width="880" />
</p>

<p align="center">
  <a href="https://b3iq.org/deploy?repo=https://github.com/b3-fun/b3-design-swarm">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/deploy-on-b3iq-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="./assets/deploy-on-b3iq-light.svg">
      <img alt="Deploy on B3IQ" src="./assets/deploy-on-b3iq-dark.svg" height="38">
    </picture>
  </a>&nbsp;&nbsp;
  <a href="https://design-swarm.b3iq.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/try-live-demo-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="./assets/try-live-demo-light.svg">
      <img alt="Try Live Demo" src="./assets/try-live-demo-dark.svg" height="38">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://design-swarm.b3iq.app"><b>Live App</b></a> &middot;
  <a href="#live-walkthrough">Demo</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#b3iq-vs-diy-stack">B3IQ vs. DIY</a> &middot;
  <a href="#quickstart">Quickstart</a> &middot;
  <a href="https://b3iq.org/platform/templates">All Templates</a>
</p>

36 live AI designers (`64 Mega` mode runs 65 Firecracker VMs) scrape any website or startup pitch and stream working, standalone HTML/SVG redesigns onto a 6×6 Cinema Wall in ~5 seconds for `$0.005`. Click any tile to inspect desktop/mobile views, download clean HTML, or COW-fork the winner into 16 new variations in ~3 seconds.

<p align="center">
  <img src="./assets/preview.png" alt="Design Swarm on B3IQ — 6×6 Cinema Wall of 36 live AI websites built across 37 Firecracker microVMs" width="880" />
</p>

## Live Walkthrough

<p align="center">
  <img src="./assets/demo.gif" alt="Design Swarm animated walkthrough on design-swarm.b3iq.app" width="880" />
</p>

<p align="center"><em>Streaming 36 live websites, inspecting desktop/mobile previews, and forking a winner 16 ways on design-swarm.b3iq.app.</em></p>

## Architecture

<p align="center">
  <img src="./assets/architecture.png" alt="Design Swarm B3IQ architecture" width="880" />
</p>

<p align="center"><em>Overlaps Vision scraping with 4×9 / 8×8 Firecracker COW waves and 16-wide inference; 100% of VMs tear down in finally.</em></p>

## B3IQ vs. DIY Stack

<p align="center">
  <img src="./assets/stack-comparison.png" alt="B3IQ vs. DIY Stack — Design Swarm" width="880" />
</p>

<p align="center"><em>Live measured timings on <a href="https://design-swarm.b3iq.app"><code>design-swarm.b3iq.app</code></a> vs estimated stitched cloud baselines. Full benchmark suite and raw JSON in <a href="https://github.com/b3-fun/b3-platform-benchmarks">b3-fun/b3-platform-benchmarks</a>.</em></p>

<details>
<summary><strong>View measured swarm vs. legacy cloud breakdown</strong></summary>

<br/>

| Scale & Workload | B3IQ Unified (`1 b3iq.yaml`) | Legacy Cloud Est. (4 vendors · 4 keys) | Advantage |
| :--- | :--- | :--- | :--- |
| **36-Site Cinema Wall (`stripe.com`)** | **`4.6 – 5.6 s` · `$0.0048`** (`37/37` VMs) | ~3.5 min · ~$0.95 | **~38× faster · ~190× cheaper** |
| **64-Site Mega Wall (`linear.app`)** | **`7.9 – 9.2 s` · `$0.0079`** (`65/65` VMs) | ~6.3 min · ~$1.65 | **~44× faster · ~210× cheaper** |
| **Fork Winner -> 16 Variations** | **`1.8 – 3.5 s` · `$0.0022`** (`17/17` VMs) | ~95 s · ~$0.45 | **~30× faster · ~200× cheaper** |

</details>

## Quickstart

```bash
# Deploy directly from GitHub on B3IQ (zero secrets required)
npx b3iq deploy https://github.com/b3-fun/b3-design-swarm

# Local tests & offline demo
npm install && npm run typecheck && npm test
DEMO_MODE=1 npm start   # http://localhost:8000
```

<details>
<summary><strong>Scales, Fork Winner ×16 & API</strong></summary>

<br/>

- **3 scales:** `16` (4×4), **`36 Wall`** (6×6 default, 37 VMs), and **`64 Mega`** (8×8, 65 VMs) spanning 20 distinct layouts, 20 parametric inline SVG motifs, and 64 curated typography/palette systems.
- **Fork Winner ×16:** Click any tile to inspect desktop/mobile previews and fork 16 mutated variations across 17 real Firecracker VMs (`POST /api/runs/:id/fork-winner`) in `~1.8–3.5 s`.
- **Endpoints:** `GET /healthz`, `GET /api/meta`, `POST /api/runs`, `GET /api/runs/:id/events` (SSE), `POST /api/runs/:id/fork-winner`, `GET /api/runs/:id/agents/:index/html`, `POST /api/eval`.
- **Verification & CI evals:** Every generated HTML artifact is kernel-verified with SHA-256 digests inside its Firecracker VM; `b3iq.yaml` runs `evals/cases.jsonl`.

</details>

---

Apache-2.0 · Built on [B3IQ](https://b3iq.org) · [Browse all templates](https://b3iq.org/platform/templates)
