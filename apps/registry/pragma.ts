import { defineDoor, defineService } from "@sibylline-labs/pragma";
import { Bff } from "@sibylline-labs/pragma/arch";

export default defineService("sibylline-ui-registry", {
  archetype: Bff,
  doors: {
    site: defineDoor({
      door: "srn:door:sibylline-ui-registry/site",
      exposure: "public",
      accepts: [],
    }),
  },
});
