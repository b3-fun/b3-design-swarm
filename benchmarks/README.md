# Design Swarm browser benchmark

Use a local demo server or an approved live studio. Live cases use credits, store public prompts and leave their design runs in history. The suite never publishes a page.

Install Chrome and the UI development dependencies with `npm ci --prefix ui`. An existing `playwright-core` installation on `NODE_PATH` also works. In one terminal start `HOST=127.0.0.1 npm run demo`. In another, run the following command from the repository root.

```sh
node benchmarks/run.mjs --url http://127.0.0.1:8000 --out /tmp/design-results --start 1 --limit 20
```

The runner submits 16 independent briefs and four edits to earlier winners. Each submission requests 16 designs. Runs are sequential in fresh browser contexts. For a partial retry, reuse the URL and output directory and change the one-based start and limit. Cases 17–20 need cases 1, 5, 8 and 16 respectively in that directory and the studio’s latest 25 runs. Missing parents fail without submitting a new job.

Each case appends a row to `results.jsonl` and saves a PNG of the winning desktop preview if available. A pass checks one submission, 16 matching HTML checks, VM cleanup, the requested brand and button, correct parent, desktop and mobile width, and browser errors. Inspect the PNGs for taste and relevance. HTML scores use the app’s structural and copy checks. They cannot measure design quality.

Report demo and live rows separately. `latency_ms` measures submission to the finished wall, `server_ms` measures backend work, and live costs are estimates. The model reply count excludes demo copy. A fallback or partial response is reported separately from workflow success. Two consecutive rate-limited or entirely fallback live results stop the suite, as does an unconfirmed submission. Check the last run before resuming.
