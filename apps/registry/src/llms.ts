/** The machine-generated design-system contract at `/llms.txt`, open to any origin. */
import llmsText from "./llms.gen.txt?raw";

const HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

const TEXT_HEADERS = {
  ...HEADERS,
  "content-type": "text/plain; charset=utf-8",
};

/** The reply to `/llms.txt`, or `undefined` for any other path. */
export function llmsResponse(request: Request): Response | undefined {
  const { pathname } = new URL(request.url);
  if (pathname !== "/llms.txt") return undefined;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed\n", {
      status: 405,
      headers: { ...TEXT_HEADERS, allow: "GET, HEAD, OPTIONS" },
    });
  }
  return new Response(request.method === "HEAD" ? null : llmsText, {
    status: 200,
    headers: TEXT_HEADERS,
  });
}
