# Design Swarm

Turn one brief into a gallery of homepages. Compare two directions, refine a favorite and export the HTML.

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
  <a href="https://design-swarm.b3iq.app"><img src="./assets/preview.png" alt="Six Fog House storefronts with different photography, typography and page layouts" width="1040" /></a>
</p>

## From brief to shortlist

1. Explore the six built-in examples without starting a generation run. Open a design to inspect its desktop and mobile layouts.
2. Enter a short brief or public website URL. Choose **16**, **36** or **64** designs and select **Generate**. Open **Agent** on a generated design to inspect how it was made.
3. Select **Compare** and pick any two ready designs. Use **Inspect** to examine one at full size.
4. In a preview, try `Dark background with coral accents. CTA "Reserve my seat".` Choose **Refine ×16**. The first design keeps the selected direction and the other designers explore alternatives. **Previous** reopens the parent. **Runs** keeps older branches.

## Export a homepage

Open **Export** to copy or save the responsive HTML with its artwork embedded. **Download B3IQ project** also includes a small Node server, a link-access manifest and instructions. The ZIP is a local download. Review the copy and [photography](./public/photos/README.md) and connect the page’s section links to your own booking or checkout service before sharing it.

Unzip to a fresh folder. With the B3IQ CLI installed, run `b3iq manifest validate` and `b3iq apply --dry-run` there. Inspect the new app name and access settings. When ready to start a paid service, run `b3iq apply --yes`, then `b3iq app status`.

## Run locally

From the repository root with Node.js 22.18 or newer, run

```bash
npm ci
npm test
npm run typecheck
HOST=127.0.0.1 DATA_DIR=./data/demo npm run demo
```

Open [localhost:8000](http://127.0.0.1:8000). Demo mode simulates generation and sandbox activity. It supports color, typography, image preferences and quoted CTA or headline changes. Free-form copy revisions use live inference. The resulting HTML previews and downloads work locally. The Fog House gallery is available in both demo and live mode.

## Run live

Deploy [b3iq.yaml](./b3iq.yaml) with B3IQ inference, Vision and sandbox access. URL briefs use Vision to extract page context and up to six images already loaded by the page. Check that you have permission to reuse those images. Image availability depends on the site and browser. If retrieval fails, the run can continue with the available brief. Review the copy and imagery before publishing.

- **Generation** — The service combines model output with built-in layouts and artwork. It prepares a parent sandbox and processes designs in waves. The number you select is the target design count. Available capacity affects completion time.
- **Settings** — `B3IQ_MODEL` defaults to `b3os/default`. `INFER_CONCURRENCY` defaults to 8 simultaneous model requests with a maximum of 16. Remaining designers queue locally. Live generation and forking consume credits.
- **Storage** — Runs are shared on the default public service. SQLite history persists on the studio volume mounted at `/data`. Use public inputs or restrict access.

For a local live run, unset `DEMO_MODE` and set `B3IQ_API_KEY` to a key from [b3iq.org/dashboard/keys](https://b3iq.org/dashboard/keys). Use `HOST=127.0.0.1 DATA_DIR=./data/live npm start` to keep live history separate.

## API

- Open the built-in gallery with `GET /api/example`.
- Send `{"input":"Coffee subscriptions for remote teams","count":16}` to `POST /api/runs`. Input is limited to 320 characters.
- Follow `GET /api/runs/:id/events`. The wall uses site images, illustrations and the bundled catalog. The agent inspector shows the source of a site image, editorial corrections and the model identifier when the provider returns one. `GET /api/runs/:id/agents/:index/html` embeds them for offline use. Use `package.zip` in place of `html` for the B3IQ project.
- Send `{"agent_index":0,"revision":"Use coral accents and a dark background"}` to `POST /api/runs/:id/fork-winner`. The optional revision accepts up to 320 characters. The model receives the latest six edits plus the selected design’s offer. Changes create a separate run.

---

[Apache 2.0](./LICENSE) · [B3IQ](https://b3iq.org) · [Browse templates](https://b3iq.org/platform/templates)
