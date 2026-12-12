# Design Swarm

**Which homepage fits a coffee subscription for remote teams?** Open **Compare** and choose two Fog House designs. See how the photography, type and layout change the same pitch. **Download both** saves a single HTML comparison you can share.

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
  <img src="./assets/preview.png" alt="Six Fog House example homepages, from a photographic coffee subscription shop to a graphic editorial design" width="1040" />
</p>

## From brief to shortlist

1. Explore the six built-in examples without starting a generation run. Open a design to inspect its desktop and mobile layouts.
2. Enter a short brief or public website URL. Choose **16**, **36** or **64** designs and select **Generate**. Open **Agent** on a generated design to inspect how it was made.
3. Select **Compare** and pick any two ready designs after the run finishes. Use **Inspect** to examine one at full size. Copy or download its HTML.
4. Choose **Fork ×16** on a generated design to explore variations of that direction. Switch between the original designs and the variations to compare them.

## Run locally

From the repository root with Node.js 22.18 or newer, run

```bash
npm ci
npm test
npm run typecheck
HOST=127.0.0.1 DATA_DIR=./data/demo npm run demo
```

Open [localhost:8000](http://127.0.0.1:8000). Demo mode simulates generation and sandbox activity. The resulting HTML previews and downloads work locally. The Fog House gallery is available in both demo and live mode.

## Run live

Deploy [b3iq.yaml](./b3iq.yaml) with B3IQ inference, Vision and sandbox access. URL briefs use Vision to extract page context. If retrieval fails, the run can continue with the available brief. Review the copy and imagery before publishing.

- **Generation** — The service combines model output with built-in layouts and artwork. It prepares a parent sandbox and processes designs in waves. The number you select is the target design count. Available capacity affects completion time.
- **Settings** — `B3IQ_MODEL` defaults to `b3os/default`. `INFER_CONCURRENCY` controls simultaneous model requests, up to 16. Live generation and forking consume credits.
- **Storage** — Runs are shared on the default public service. Its SQLite database lives in `/tmp/design-swarm-data` and can disappear when the service is replaced. Mount a persistent volume and set `DATA_DIR` to its path to retain history. Use public inputs or restrict access.

For a local live run, unset `DEMO_MODE`, configure `B3IQ_API_URL` and supply `B3IQ_API_KEY` as a secret if your gateway requires it. Use `HOST=127.0.0.1 DATA_DIR=./data/live npm start` to keep live history separate.

## API

- Open the built-in gallery with `GET /api/example`.
- Send `{"input":"Coffee subscriptions for remote teams","count":16}` to `POST /api/runs`. Input is limited to 320 characters.
- Follow `GET /api/runs/:id/events` and retrieve a design with `GET /api/runs/:id/agents/:index/html`.

---

[Apache 2.0](./LICENSE) · [B3IQ](https://b3iq.org) · [Browse templates](https://b3iq.org/platform/templates)
