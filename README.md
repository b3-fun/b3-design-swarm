# Design Swarm (`b3-design-swarm`)

**16 live AI designers redesign any website or startup pitch in ~3 seconds** on [B3IQ](https://b3iq.org) — live at **[design-swarm.b3iq.app](https://design-swarm.b3iq.app)**.

One request scrapes the target site with B3IQ Managed Vision (`POST /v1/vision/scrape`), boots a single warm Firecracker parent microVM (`egress: deny`), forks it via two parallel copy-on-write calls (`fork(count=8) × 2` = **17 real isolated microVMs**), runs **16 simultaneous co-located inferences** (`b3os/default`, zero external API keys), compiles and SHA-256 verifies all 16 standalone HTML/SVG websites inside their microVMs, streams every live interactive `<iframe>` onto a 4×4 wall over SSE, and destroys all 17 VMs in milliseconds. Click any tile to preview desktop/mobile layouts or trigger **Fork This Winner → 8 Variations** (`1 parent + fork(count=8)` = 9 live VMs in ~2.6s).

<a href="https://b3iq.org/deploy?repo=https://github.com/b3-fun/b3-design-swarm">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/deploy-on-b3iq-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/deploy-on-b3iq-light.svg">
    <img alt="Deploy on B3IQ" src="./assets/deploy-on-b3iq-dark.svg" height="38">
  </picture>
</a>

<br/>

![Design Swarm on B3IQ — 16 live AI designers redesigning stripe.com in 2.6 seconds across 17 Firecracker microVMs](./assets/preview.png)

### Live Demo — 16 Designers + Desktop/Mobile Inspect + Fork Winner ×8

![Design Swarm live run — streaming 16 live websites, inspecting mobile preview, and COW-forking a winning tile into 8 variations](./assets/demo.gif)

---

## B3IQ vs. Legacy Cloud

Measured live on [`https://design-swarm.b3iq.app`](https://design-swarm.b3iq.app) (`stripe.com` 16-designer swarm, 17 Firecracker microVMs, `b3os/default` co-located FP8 inference, `POST /v1/vision/scrape`):

| Metric | B3IQ Unified (`1 b3iq.yaml`) | Legacy Cloud (AWS/Railway + E2B + OpenAI + Firecrawl) | Advantage |
| :--- | :--- | :--- | :--- |
| **16-designer wall clock** | **2.6 – 3.2 s** (live measured) | ~95 s est (sequential cold containers + cross-WAN hops) | **30×+ faster** |
| **Cost per 16-site run** | **$0.0035** (`13.1k` tokens + 17 VMs + scrape) | ~$0.45 est | **~125× cheaper** |
| **MicroVM provisioning** | **516 ms** (`2×8` RAM COW fork from warm parent) | Cold container spins per worker | Sub-second burst |
| **Fork Winner → 8 Variations** | **2.6 – 2.8 s** (`157 ms` 1×8 COW fork, `$0.0020`) | ~52 s est (`$0.24`) | **~20× faster** |
| **Vendors & API keys** | **1 platform · 0 external keys** | 4 vendors · 4 keys | Zero key wiring |
| **VM isolation & cleanup** | `egress: deny` · **17/17 destroyed in ~7 ms** | Separate egress/cleanup plumbing | Zero leaked VMs |

---

## What happens on every run

1. **Parallel Scrape + Warm Parent Boot:** For URLs (`stripe.com`, `airbnb.com`, `linear.app`, or any domain), `POST /v1/vision/scrape` runs concurrently with booting one `forkable: true` Firecracker microVM (`512 MiB`, `egress: deny`) seeded with `/workspace/verify_site.py`.
2. **1 → 16 Copy-on-Write Fork Burst:** Two parallel `POST /v1/sandboxes/{id}/fork` calls (`count: 8` each) materialize 16 isolated Firecracker child microVMs (`17` total live VMs).
3. **16 Simultaneous Art Directions:** All 16 agents run in parallel (`infer.concurrent=16`) on `b3os/default` across 16 distinct art directions — *Swiss Editorial, Apple Dark Keynote, Warm Luxury Serif, Bento Product Grid, Bold Neo-Brutalist, Cobalt Fintech, Minimalist Studio, Magazine Cover, Glassmorphic Launch, Botanical Organic, Hardware Industrial, Monochrome Gallery, Kinetic Gradient, Clean Healthcare Trust, Editorial Newspaper,* and *Kinetic Split-Hero*.
4. **Kernel Verification & Live Streaming:** Each agent compiles a self-contained HTML/CSS/SVG webpage (zero external assets, zero broken `<img>` tags, responsive down to 390px mobile), writes `/workspace/site.html` into its isolated microVM, runs kernel-side SHA-256 & SVG verification, and streams live over SSE onto the 4×4 wall.
5. **Fork Winner → 8 Variations:** Click any tile to inspect Desktop/Mobile layouts, copy or download the standalone HTML, or COW-fork the winning spec into 8 mutated sibling directions across 9 live Firecracker microVMs in ~2.6s.
6. **Zero-Leak Teardown:** Every spawned VM (parent + children) is destroyed inside `finally` (`17/17` and `9/9`), and every run is persisted in SQLite for instant replay.

---

## Quickstart

```bash
# Deploy directly to B3IQ (zero external API keys)
npx b3iq deploy https://github.com/b3-fun/b3-design-swarm

# Local verification (Node >= 22.18)
npm install
npm run typecheck
npm test

# Offline local preview with simulated microVM timings
DEMO_MODE=1 npm start   # http://localhost:8000
```

## API & Evals

- `GET /healthz` — readiness probe, SQLite status, active VM count (`0` at rest).
- `GET /api/meta` — 4 presets, 16 art directions, and 8 mutation recipes.
- `POST /api/runs` — launch a 16-designer Firecracker swarm (`{ input, preset_id? }`).
- `GET /api/runs/:id/events` — live SSE stream (`scrape_done`, `parent_booted`, `fork_complete`, `agent_state`, `agent_done`, `run_done`).
- `POST /api/runs/:id/fork-winner` — COW-fork any winning tile into 8 variations (`{ agent_index }`).
- `GET /api/runs/:id/agents/:index/html` — view or download (`?download=1`) standalone HTML.
- `POST /api/eval` — CI eval endpoint wired to `evals/cases.jsonl` in `b3iq.yaml`.

Apache-2.0 · Built on [B3IQ](https://b3iq.org)
