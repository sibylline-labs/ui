import { expect, test } from "bun:test";
import { basename } from "node:path";
import { CLEARED_NAMESPACES, registerClasses } from "../../../packages/ui/src/tokens/css.ts";
import { INKS, SURFACES } from "../../../packages/ui/src/tokens/proofs.ts";
import { radii, typeRoles } from "../../../packages/ui/src/tokens/scale.ts";
import { REGISTER_NAMES } from "../../../packages/ui/src/tokens/skin.ts";
import { SKIN_NAMES } from "../../../packages/ui/src/tokens/skins/index.ts";
import { LLMS_OUT, llmsTxt } from "../scripts/llms.ts";
import { COMPONENTS, HOME } from "../scripts/registry.ts";
import { llmsResponse } from "../src/llms.ts";

const ask = (path: string, method = "GET") => llmsResponse(new Request(`https://ui.test${path}`, { method }));

// admits: boundary-io: llms.gen.txt is a committed generated text file on disk that drifts silently when tokens, components, or rules change without regenerating.
test("the committed llms.gen.txt is what the tokens, components and rules build", async () => {
  const actual = await Bun.file(LLMS_OUT).text();
  expect({ file: basename(LLMS_OUT), fresh: actual === llmsTxt() }).toEqual({ file: basename(LLMS_OUT), fresh: true });
});

// admits: integration: verifies HTTP status, UTF-8 text/plain content type, open CORS, and derived contract completeness across tokens, components, and rules.
test("GET /llms.txt serves the derived contract as UTF-8 plain text with open CORS", async () => {
  const reply = ask("/llms.txt");
  if (!reply) throw new Error("llmsResponse left /llms.txt unhandled");
  expect(reply.status).toBe(200);
  expect(reply.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(reply.headers.get("access-control-allow-origin")).toBe("*");
  expect(reply.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");
  expect(reply.headers.get("cache-control")).toBe("public, max-age=300");

  const body = await reply.text();
  expect(body).toBe(llmsTxt());
  for (const skin of SKIN_NAMES) expect(body).toContain(`\`${skin}\``);
  for (const register of REGISTER_NAMES) {
    expect(body).toContain(`\`${register}\``);
    for (const className of registerClasses(register)) expect(body).toContain(`\`${className}\``);
  }
  for (const surface of SURFACES) expect(body).toContain(`\`${surface}\``);
  for (const ink of INKS) expect(body).toContain(`\`${ink}\``);
  for (const role of Object.keys(typeRoles)) {
    expect(body).toContain(`\`.type-${role}\``);
    expect(body).toContain(`\`text-${role}\``);
  }
  for (const [radius, value] of Object.entries(radii)) {
    expect(body).toContain(`\`${radius}\` (\`${value}\`)`);
  }
  for (const name of Object.keys(COMPONENTS)) {
    expect(body).toContain(`\`${name}\``);
    expect(body).toContain(`${HOME}/r/${name}.json`);
  }
  for (const namespace of CLEARED_NAMESPACES) expect(body).toContain(`\`${namespace}\``);
  for (const ruleId of ["no-off-system-styles", "no-raw-colors", "no-pill-controls"]) {
    expect(body).toContain(`\`${ruleId}\``);
  }
});

// admits: algorithmic: exact path matching and HTTP method branching decide between 200, empty HEAD body, 204 CORS preflight, 405, and fallthrough.
test("only /llms.txt is handled and method dispatch enforces GET, HEAD, OPTIONS", async () => {
  expect(ask("/")).toBeUndefined();
  expect(ask("/llms")).toBeUndefined();
  expect(ask("/llms.txt/")).toBeUndefined();
  expect(ask("/llms.txt/extra")).toBeUndefined();
  expect(ask("/r/registry.json")).toBeUndefined();

  const head = ask("/llms.txt", "HEAD");
  expect(head?.status).toBe(200);
  expect(head?.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(head?.headers.get("access-control-allow-origin")).toBe("*");
  expect(await head?.text()).toBe("");

  const preflight = ask("/llms.txt", "OPTIONS");
  expect(preflight?.status).toBe(204);
  expect(preflight?.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight?.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");

  const denied = ask("/llms.txt", "POST");
  expect(denied?.status).toBe(405);
  expect(denied?.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  expect(denied?.headers.get("access-control-allow-origin")).toBe("*");
});
