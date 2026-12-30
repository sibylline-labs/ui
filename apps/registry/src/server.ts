/** The Worker: the shadcn registry under `/r/`, open to any origin, and the showcase everywhere else. */
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { registryResponse } from "./registry.ts";

const showcase = createStartHandler(defaultStreamHandler);

export default {
  fetch: (request: Request) => registryResponse(request) ?? showcase(request),
};
