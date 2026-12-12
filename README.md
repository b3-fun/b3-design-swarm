# Design Swarm (`b3-design-swarm`)

**36 to 64 live AI designers redesign any website or startup pitch in ~5–8 seconds** on [B3IQ](https://b3iq.org) — live at **[design-swarm.b3iq.app](https://design-swarm.b3iq.app)**.

One click scrapes the target site via B3IQ Managed Vision (`POST /v1/vision/scrape`), boots a single warm Firecracker parent microVM (`egress: deny`), pipelines copy-on-write fork waves (`4×9` waves = **37 real isolated microVMs** for the default **6×6 Cinema Wall**, or `8×8` waves = **65 real microVMs** for **64 Mega**, keeping ≤19 concurrent VMs active at once), runs all **36 or 64 inferences** through a 16-wide concurrency pool on co-located `b3os/default` (zero external API keys), kernel-verifies every standalone HTML/SVG artifact inside its Firecracker VM, streams every live interactive `<iframe>` onto the wall over SSE, and tears down 100% of VMs automatically. Click any tile to inspect desktop/mobile layouts or trigger **Fork This Winner → 16 Variations** (`17` real Firecracker VMs in ~2–3.5s, expanding the session to **52–80 custom websites**).

<a href="https://b3iq.org/deploy?repo=https://github.com/b3-fun/b3-design-swarm">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/deploy-on-b3iq-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/deploy-on-b3iq-light.svg">
    <img alt="Deploy on B3IQ" src="./assets/deploy-on-b3iq-dark.svg" height="38">
  </picture>
</a>

<br/>

![Design Swarm on B3IQ — 6×6 Cinema Wall of 36 live AI designers redesigning stripe.com in 5.6 seconds across 37 Firecracker microVMs](./assets/preview.png)

### Live Demo — 36-Site Cinema Wall + Desktop/Mobile Inspect + Fork Winner ×16

![Design Swarm live run — streaming 36 live websites, inspecting interactive preview, and COW-forking a winning tile into 16 variations](./assets/demo.gif)

---

## B3IQ vs. Legacy Cloud

Measured live on [`https://design-swarm.b3iq.app`](https://design-swarm.b3iq.app) with real pipelined Firecracker COW microVMs, `b3os/default` co-located FP8 inference (`json_object`), and `POST /v1/vision/scrape`:

| Scale & Workload | B3IQ Unified (`1 b3iq.yaml`) | Legacy Cloud (AWS/Railway + E2B + OpenAI + Firecrawl) | Advantage |
| :--- | :--- | :--- | :--- |
| **36-Site Cinema Wall (`stripe.com`)** | **4.6 – 5.6 s** · **$0.0050** · `37/37` VMs cleaned | ~3.5 min est · ~$0.95 · 4 vendors | **~38× faster · ~190× cheaper** |
| **36-Site Pitch (`Electric air taxi`)** | **4.8 s** · **$0.0043** · `37/37` VMs cleaned | ~3.5 min est · ~$0.95 · 4 vendors | **~44× faster · ~218× cheaper** |
| **64-Site Mega Wall (`linear.app`)** | **7.9 s** · **$0.0078** · `65/65` VMs cleaned | ~6.3 min est · ~$1.65 · 4 vendors | **~48× faster · ~212× cheaper** |
| **Fork Winner → 16 Variations** | **1.8 – 3.5 s** · **$0.0022** · `17/17` VMs cleaned | ~95 s est · ~$0.45 · 4 vendors | **~30× faster · ~200× cheaper** |
| **Vendors, Keys & Isolation** | **1 platform · 0 external keys · `egress: deny`** | 4 vendors · 4 keys · custom egress wiring | Zero key wiring · 0 leaked VMs |

---

## How the pipelined swarm works

1. **Scale Selector (`16` | `36 Wall` default | `64 Mega`):** Choose between 16 (4×4), **36 (6×6 Cinema Wall)**, or **64 (8×8 Mega Wall)** unique art directions spanning 20 distinct layouts, 20 parametric inline SVG hero motifs, and 64 curated palettes & typography systems (zero external assets, zero broken `<img>` tags, responsive down to 390px mobile).
2. **Overlapped Scrape + Warm Parent + 16-Wide Inference Pool:** For URLs, `POST /v1/vision/scrape` runs concurrently with booting 1 warm `forkable: true` Firecracker parent VM (`512 MiB`, `egress: deny`) seeded with `/workspace/verify_site.py`. All 36 or 64 inferences immediately stream through a 16-wide concurrency pool matching org `infer.concurrent=16`.
3. **Pipelined Copy-on-Write Waves (≤19 Active VMs):** Child microVMs fork in pipelined waves (`4×9` for 36 sites, `8×8` for 64 sites, max 2 concurrent waves alive at once). Each VM writes `/workspace/site.html`, executes kernel-side SHA-256 and SVG verification, streams `agent_done` over SSE, and destroys its wave VMs in `finally` before releasing the slot.
4. **Cinema Wall & 4-Col Detail Toggle:** View all 36 or 64 live working websites simultaneously in **Cinema Wall** mode, switch to **4-Col Detail** for larger cards, or click any tile for the full-screen interactive Desktop/Mobile modal, HTML copy/download, and **Fork This Winner → 16 Variations**.
5. **Expandable Infrastructure Proof:** Engineers can expand the bottom drawer to inspect real Firecracker `sbx_...` IDs, per-wave COW `Server-Timing` phases, kernel SHA-256 digests, and exact token/USD metering.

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
- `GET /api/meta` — 4 presets, 64 art directions, 16 mutation recipes, and supported scales (`16`, `36`, `64`).
- `POST /api/runs` — launch a 16, 36 (default), or 64-designer Firecracker swarm (`{ input, preset_id?, count? }`).
- `GET /api/runs/:id/events` — live SSE stream (`scrape_done`, `parent_booted`, `fork_wave`, `agent_state`, `agent_done`, `run_done`).
- `POST /api/runs/:id/fork-winner` — COW-fork any winning tile (`0..63`) into 16 mutated variations (`{ agent_index }`).
- `GET /api/runs/:id/agents/:index/html` — view or download (`?download=1`) standalone HTML.
- `POST /api/eval` — CI eval endpoint wired to `evals/cases.jsonl` in `b3iq.yaml`.

Apache-2.0 · Built on [B3IQ](https://b3iq.org)
