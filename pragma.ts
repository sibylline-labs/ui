import { defineArchetype, defineEstate } from "@sibylline-labs/pragma";
import { ArchPropertyPack } from "@sibylline-labs/pragma/arch";

export const Library = defineArchetype("Library", {
  summary: "A published package. It deploys nothing, so it owns no domain object and no store.",
  graph: { owns: "none" },
  overrides: { mode: "deny" },
});

export default defineEstate({
  name: "sibylline-ui",
  packs: [ArchPropertyPack],
  archetypes: [Library],
});
