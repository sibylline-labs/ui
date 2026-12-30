import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FACES } from "../src/fonts/index.ts";
import { cardStyles, faceBlocks, inlineCss } from "../src/inline.ts";

const PACKAGE = join(import.meta.dir, "..");
const SCRATCH = join(PACKAGE, "../../data/scratch");
let room = "";

beforeAll(() => {
  mkdirSync(SCRATCH, { recursive: true });
  room = mkdtempSync(join(SCRATCH, "package-"));
});
afterAll(() => rmSync(room, { recursive: true, force: true }));

function run(cwd: string, ...command: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, stdin: "ignore" });
  if (exitCode !== 0) throw new Error(`${command[0]} exited ${exitCode}: ${stderr.toString()}`);
  return stdout.toString();
}

// admits: boundary-io: a card's sandbox refuses every request, so one leftover import or URL is a style that never arrives.
test("a card's stylesheet is whole, is its one skin, and loads nothing", async () => {
  const css = await cardStyles("govuk");
  expect(css.match(/@import|url\(|\/\*/g)).toBeNull();
  expect(css).not.toContain("data-skin");
  for (const part of ["--radius-sm: 0px", "--color-action: #00703c", ".reg-night", ".type-h2", ":focus-visible"]) expect(css).toContain(part);
});

// admits: boundary-io: a sheet that names a file would inline cleanly and then fail in the sandbox, with nothing said.
test("a stylesheet that still loads something is refused", async () => {
  writeFileSync(join(room, "part.css"), ".a { background: url(data:image/png;base64,AA); }\n");
  writeFileSync(join(room, "good.css"), '@import "./part.css";\n/* note */\n.b { color: red; }\n');
  writeFileSync(join(room, "bad.css"), '.a { background: url("./x.png"); }\n');
  expect(await inlineCss(join(room, "good.css"))).toBe(".a { background: url(data:image/png;base64,AA); }\n.b { color: red; }\n");
  expect(inlineCss(join(room, "bad.css"))).rejects.toThrow("cannot be inlined");
});

// admits: boundary-io: the faces are files that pass through base64 and an inert script block before a browser sees them.
test("each embedded face is a WOFF2 file under its own name", async () => {
  const pattern = /data-face="([^"]+)" data-weight="([^"]+)" data-style="([^"]+)">([^<]+)<\/script>/g;
  const blocks = [...(await faceBlocks("fluid")).matchAll(pattern)];
  expect(blocks.map(([, family, weight, style]) => `${family} ${weight} ${style}`)).toEqual(
    FACES.map(({ family, weight, style }) => `${family} ${weight} ${style}`),
  );
  for (const [, , , , base64 = ""] of blocks) expect(Buffer.from(base64, "base64").toString("latin1", 0, 4)).toBe("wOF2");
  expect(await faceBlocks("govuk")).toBe("");
});

// admits: boundary-io: the published files, unpacked with none of the package's dependencies beside them, under plain Node.
test("the packed inliner runs under Node with no dependency installed", () => {
  run(PACKAGE, "bun", "pm", "pack", "--ignore-scripts", "--destination", room);
  run(room, "tar", "-xzf", [...new Bun.Glob("*.tgz").scanSync(room)][0] ?? "");
  const script = `
    import { cardStyles, faceBlocks } from "@sibylline-labs/ui/inline";
    import { skins } from "@sibylline-labs/ui/tokens";
    const css = await cardStyles("fluid");
    console.log(JSON.stringify([Object.keys(skins), css.includes("--color-action: #8bc540"), (await faceBlocks("fluid")).length > 100000]));
  `;
  expect(JSON.parse(run(join(room, "package"), "node", "--input-type=module", "-e", script))).toEqual([["sibylline", "fluid", "gbr", "govuk"], true, true]);
});
