import { createHash } from "node:crypto";
import { buildDefaultSpec, compileDesignHtml } from "./compiler.ts";
import { inlinePhotos } from "./art.ts";
import { ART_DIRECTIONS } from "./directions.ts";

// This wall is compiled once, without inference, a persisted run or a sandbox.
function exampleWall() {
  const input = "Fog House: single-origin coffee subscriptions for remote teams";
  const agents = [2, 4, 1, 9, 7, 0].map((index, agent_index) => {
    const direction = ART_DIRECTIONS[index]!;
    const spec = buildDefaultSpec(direction, {
      input, inputKind: "pitch", brandName: "Fog House", displayTitle: "Fog House",
      scrape: null, fallbackExcerpt: "",
    });
    // One photograph and five original illustrations keep all six samples portable.
    const compiled = compileDesignHtml(index === 2 ? spec : {...spec, art:{image:"graphic"}}, direction);

    return {
      agent_index, direction_id: direction.id, direction_name: direction.name,
      direction_category: direction.category, status: "ready", spec,
      ...compiled,
    };
  });
  return { input_kind:"pitch" as const, normalized_url:null, scrape:null, preset_id:null, id: "example-fog-house", status: "completed", mode: "example", input,
    display_title: "Fog House", target_count: agents.length, completed_count: agents.length, agents };
}
// Previews share the browser photo cache. Keep the original API and exports portable.
export const examplePreview = exampleWall();
export const example = {
  ...examplePreview,
  agents:examplePreview.agents.map(agent => {
    const html = inlinePhotos(agent.html);
    return html === agent.html ? agent : {
      ...agent, html, byte_size:Buffer.byteLength(html),
      local_sha256:createHash("sha256").update(html).digest("hex"),
    };
  }),
};
