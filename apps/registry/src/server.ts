/** The Worker: the design-system contract at `/llms.txt`, the shadcn registry under `/r/`, and the showcase everywhere else. */
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { llmsResponse } from "./llms.ts";
import { registryResponse } from "./registry.ts";

const showcase = createStartHandler(defaultStreamHandler);

export default {
  fetch: (request: Request) => llmsResponse(request) ?? registryResponse(request) ?? showcase(request),
};
