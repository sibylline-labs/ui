/**
 * `@sibylline-labs/ui/testing`: checks a browser test runs on any page to find what looks broken.
 *
 *   const watched = await watch(page);            // once, before the first `goto`
 *   ...                                           // the journey, written as usual
 *   expect(await watched.found()).toEqual([]);    // every state the journey passed through
 *
 * `checkPage` measures one state. `watch` measures the state left by each tap and key press, and each page before the
 * test leaves it, and reports anything behind a dialog, list or menu that moved or went missing when it opened.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Page } from "playwright-core";

export interface CheckOptions {
  /** The largest corner radius the design allows, in pixels. Without one, only a fully rounded box is reported. */
  readonly maxRadius?: number;
}

export interface WatchOptions extends CheckOptions {
  /**
   * A directory to write a picture of each state to, and at the end of the rest of the page, a screen at a time.
   * Without it, each page gets a directory of its own in `UI_FRAMES` when that is set. Chromium only.
   */
  readonly frames?: string;
}

export interface Watched {
  /** Checks the state as it stands now, then returns every defect found since `watch`, each named once with its page and the step before it. */
  found(): Promise<string[]>;
  /** How many states have been checked. */
  readonly states: () => number;
}

const REPORT = "__sibyllinePageCheck";

interface Result {
  readonly path: string;
  readonly step: string;
  /** When, in milliseconds since the epoch, so a picture can be matched to it. */
  readonly at: number;
  readonly found: readonly string[];
}

/* oxlint-disable unicorn/consistent-function-scoping */

/** What is wrong with the page as it stands. It runs in the page, so its helpers live inside it. */
function pageDefects({ maxRadius }: CheckOptions, landing: readonly Element[] = []): string[] {
  const found = new Set<string>();
  const width = document.documentElement.clientWidth;
  const squash = (text: string | null | undefined) => (text ?? "").trim().replaceAll(/\s+/g, " ");
  const name = (el: Element) => `<${el.tagName.toLowerCase()}> "${squash(el.getAttribute("aria-label") ?? el.textContent).slice(0, 40)}"`;
  const up = (el: Element, is: (style: CSSStyleDeclaration) => boolean): Element | null => {
    for (let at: Element | null = el; at; at = at.parentElement) if (is(getComputedStyle(at))) return at;
    return null;
  };
  // What is open over the page, or pinned to the screen, lies over the rest on purpose. Each is judged by itself.
  const layer = (el: Element) => el.closest(":popover-open, :modal") ?? up(el, ({ position }) => position === "fixed" || position === "sticky") ?? document.body;
  // What is on its way somewhere is judged when it arrives. Everything else is judged now.
  // An animation tied to a scroll position is not on its way: it runs for as long as it exists.
  const PLACE = /^(opacity|transform|translate|scale|rotate|top|right|bottom|left|inset|width|height|margin|padding|max|min|flex|grid|gap)/;
  const moving = [...landing, ...document.getAnimations().flatMap(({ playState, effect, timeline }) =>
    playState === "running" && timeline === document.timeline && effect instanceof KeyframeEffect && effect.target && effect.getTiming().iterations !== Number.POSITIVE_INFINITY && effect.getKeyframes().some((frame) => Object.keys(frame).some((key) => PLACE.test(key))) ? [effect.target] : [],
  )];
  // What is on its way out keeps `data-ending-style` until the framework removes it, even after its animation stops.
  const seen = (el: Element) =>
    !el.closest("[data-ending-style]") &&
    !moving.some((at) => at.contains(el)) &&
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    // Chrome calls a part of a drawing visible while an animation runs on it, even one that is not displayed.
    !up(el, ({ display, clipPath, clip, position }) => display === "none" || clipPath.startsWith("inset(50%") || clipPath.startsWith("inset(100%") || (position === "absolute" && /^rect\((0px,? ?){4}\)$|^rect\((1px,? ?){4}\)$/.test(clip)));
  // What shows of a box, once every box around it has cut it: text cut short in a row is also cut by the list the row
  // scrolls in. A line cut through its height is not read, so it does not show. Nothing cuts what is fixed.
  const shows = (el: Element, box: DOMRect): DOMRect | undefined => {
    let { left, right } = box;
    for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
      const { overflowX, overflowY, position } = getComputedStyle(at);
      if (/auto|scroll|hidden|clip/.test(overflowY + overflowX)) {
        const view = at.getBoundingClientRect();
        if (box.bottom > view.bottom + 1 || box.top < view.top - 1) return undefined;
        [left, right] = [Math.max(left, view.left), Math.min(right, view.right)];
        if (right < left) return undefined;
      }
      if (position === "fixed") break;
    }
    return new DOMRect(left, box.top, right - left, box.height);
  };

  if (document.documentElement.scrollWidth > width) found.add(`the page scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`);

  const outside = (box: DOMRect) => box.right > width + 1 || box.left < -1;
  let foot = 0;
  for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || !seen(el)) continue;
    const style = getComputedStyle(el);
    // What holds something off the screen is off it too, so only the outermost is named.
    if (outside(box) && !(el instanceof SVGElement) && !(el.parentElement && el.parentElement !== document.body && outside(el.parentElement.getBoundingClientRect())) && !el.closest("[aria-hidden=true]") && !up(el, ({ overflowX, textOverflow }) => /auto|scroll/.test(overflowX) || textOverflow === "ellipsis")) found.add(`off the screen: ${name(el)}`);
    const corner = style.borderTopLeftRadius;
    const radius = corner.endsWith("%") ? (Number.parseFloat(corner) / 100) * Math.min(box.width, box.height) : Number.parseFloat(corner);
    const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
    // A corner given in per cent is how a round mark is drawn, and it is round only on a square.
    const rounded = maxRadius === undefined ? short >= 14 && long - short > 1 && radius >= short / 2 - 0.5 : corner.endsWith("%") ? radius > 0 && long - short > 1 : radius > maxRadius;
    if (rounded) found.add(`a pill (${corner}): ${name(el)}`);
    // Typed text may run past its field. A label may not.
    if (style.textOverflow !== "ellipsis" && (el.matches("select") || (el instanceof HTMLInputElement && el.value === "" && el.placeholder !== "")) && el.scrollWidth > el.clientWidth + 1) found.add(`its label is wider than it: ${name(el)}`);
    // Only text that stands in the box itself is given an ellipsis. A box inside it is cut mid-letter.
    if (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.firstElementChild && el.firstElementChild === el.firstChild && !["inline", "contents"].includes(getComputedStyle(el.firstElementChild).display) && el.firstElementChild.getBoundingClientRect().right > box.right + 1) found.add(`cut short with no ellipsis: ${name(el)}`);
    if (el instanceof HTMLTableElement && el.parentElement && el.offsetWidth > el.parentElement.clientWidth + 1 && !/auto|scroll/.test(getComputedStyle(el.parentElement).overflowX)) found.add(`a table is wider than its box: ${name(el)}`);
    const painted = el.matches("img, svg, canvas, video, button, input, select, textarea, footer") || style.backgroundImage !== "none";
    if (painted && layer(el) === document.body && shows(el, box)) foot = Math.max(foot, box.bottom + scrollY);
    // A bar that keeps to the foot of the screen comes to rest at the foot of what holds it.
    if (style.position === "sticky" && style.bottom !== "auto") foot = Math.max(foot, (el.parentElement ?? el).getBoundingClientRect().bottom + scrollY);
  }

  for (const el of document.querySelectorAll("[role=dialog], [role=listbox], [data-slot=toast]")) {
    if (!seen(el) || !up(el, ({ position }) => position === "fixed" || position === "absolute")) continue;
    const box = el.getBoundingClientRect();
    // A list with nothing in it has no height, and stands beside the message that says so.
    if (squash(el.textContent) !== "" && (box.top < -1 || box.bottom > innerHeight + 1 || box.height < 2)) found.add(`opened off the screen: ${name(el)} at ${Math.round(box.left)}, ${Math.round(box.top)}, ${Math.round(box.width)} by ${Math.round(box.height)}px`);
  }

  // Controls, and each run of text, must not lie across one another.
  const boxes: { el: Element; box: DOMRect; layer: Element }[] = [];
  const add = (el: Element, box: DOMRect) => {
    const part = shows(el, box);
    if (part && part.width > 1 && part.height > 1) boxes.push({ el, box: part, layer: layer(el) });
  };
  // A control with no edge or ground of its own shows only what it holds. The room around that is for a finger.
  const drawn = ({ backgroundColor, backgroundImage, borderTopWidth, borderLeftWidth, borderTopColor, boxShadow }: CSSStyleDeclaration) =>
    !/^rgba\(.*, 0\)$|^transparent$/.test(backgroundColor) || backgroundImage !== "none" || boxShadow !== "none" || (Number.parseFloat(borderTopWidth) > 0 && Number.parseFloat(borderLeftWidth) > 0 && !/^rgba\(.*, 0\)$|^transparent$/.test(borderTopColor));
  for (const el of document.body.querySelectorAll("a, button, input:not([aria-hidden]), textarea, [role=option]")) {
    if (!seen(el)) continue;
    if (el.matches("input, textarea") || drawn(getComputedStyle(el))) add(el, el.getBoundingClientRect());
    else for (const mark of el.querySelectorAll("svg, img")) add(el, mark.getBoundingClientRect());
  }
  const repeats = new Map<string, number[]>();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { currentNode: node } = texts;
    const el = node.parentElement;
    if (!el || !node.textContent?.trim() || el.closest("script, style, noscript") || !seen(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    // Line by line, as the box around a run that wraps also holds what comes before and after it.
    // Its box has room for the tallest letter and the lowest tail there could be, so a sixth at each end is no part of it.
    for (const { x, y, width: across, height } of range.getClientRects()) add(el, new DOMRect(x, y + height / 6, across, (height * 2) / 3));
    const control = el.closest("button, [role=option], [role=tab], [role=radio]");
    const edge = control?.getBoundingClientRect();
    if (control && edge && !up(el, ({ textOverflow }) => textOverflow === "ellipsis") && (box.right > edge.right + 1 || box.left < edge.left - 1)) found.add(`its label is wider than it: ${name(control)}`);
    if (layer(el) === document.body && shows(el, box)) foot = Math.max(foot, box.bottom + scrollY);

    // A word that is cut across two lines has a client rect on each. Only a space or a hyphen may end a line.
    if (!el.closest("h1, h2, h3, h4, button, a, label, th, [role=tab], [role=radio]") || getComputedStyle(el).hyphens === "auto") continue;
    for (const { 0: word, index } of node.textContent.matchAll(/(?<![^\s(])[\p{L}'’]{3,24}(?=$|[\s.,;:!?)-])/gu)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) found.add(`a word is broken across lines: "${word}" in ${name(el)}`);
    }
  }
  // In a drawing, a card laid over another hides the words under it.
  const hidden = (under: Element, over: Element) =>
    [...(under.closest("svg")?.querySelectorAll("rect") ?? [])].some((card) => {
      const [inner, outer] = [under.getBoundingClientRect(), card.getBoundingClientRect()];
      const after = Boolean(under.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(card.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING);
      return after && getComputedStyle(card).fill !== "none" && outer.left <= inner.left && outer.right >= inner.right && outer.top <= inner.top && outer.bottom >= inner.bottom;
    });
  // What a panel with a ground of its own covers whole is not on show. A control is no panel: what it covers is cut off by it.
  // An element with `pointer-events: none` (such as a disabled control) is left out of `elementsFromPoint`, so re-probe it
  // with hit-testing restored when an opaque panel covers its box, letting the browser's stacking order decide.
  const buried = ({ el, box }: { el: Element; box: DOMRect }) => {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const covers = (at: Element) => {
      const { backgroundColor, display, opacity } = getComputedStyle(at);
      if (at.contains(el) || at.closest("a, button, input, textarea, [role=option], [data-ending-style]") || display.startsWith("inline") || opacity !== "1" || /^rgba|\/|^transparent/.test(backgroundColor)) return false;
      const edge = at.getBoundingClientRect();
      return edge.left <= box.left && edge.right >= box.right && edge.top <= box.top && edge.bottom >= box.bottom;
    };
    const stack = document.elementsFromPoint(x, y);
    const index = stack.indexOf(el);
    if (index >= 0) return stack.slice(0, index).some(covers);
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || getComputedStyle(el).pointerEvents !== "none" || !stack.some(covers)) return false;
    const had = el.hasAttribute("style");
    const [before, priority] = [el.style.getPropertyValue("pointer-events"), el.style.getPropertyPriority("pointer-events")];
    el.style.setProperty("pointer-events", el instanceof SVGElement ? "all" : "auto", "important");
    try {
      const probed = document.elementsFromPoint(x, y);
      const pos = probed.indexOf(el);
      return pos >= 0 && probed.slice(0, pos).some(covers);
    } finally {
      if (before) el.style.setProperty("pointer-events", before, priority);
      else {
        el.style.removeProperty("pointer-events");
        // Blink lazily materializes the `style` attribute from CSSOM; reading it synchronizes before removal.
        if (!had && el.getAttribute("style") === "") el.removeAttribute("style");
      }
    }
  };
  boxes.sort((a, b) => a.box.top - b.box.top);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      if (b.box.top >= a.box.bottom) break;
      const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const down = Math.min(a.box.bottom, b.box.bottom) - b.box.top;
      if (across <= 2 || down <= Math.min(a.box.height, b.box.height) * 0.25) continue;
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el) || hidden(a.el, b.el) || hidden(b.el, a.el)) continue;
      // The arrow of a combobox lies in the end of its field, which keeps that room clear.
      const field = [a, b].find(({ el }) => el.matches("[data-slot=combobox-input]"));
      if (field?.el.parentElement?.contains(a.el) && field.el.parentElement.contains(b.el)) continue;
      // Runs of one paragraph share its lines.
      if (a.el.closest("p, dt, dd, li, h1, h2, h3, h4, code, pre, label, button, a")?.contains(b.el) || b.el.closest("p, dt, dd, li, h1, h2, h3, h4, code, pre, label, button, a")?.contains(a.el)) continue;
      if (buried(a) || buried(b)) continue;
      found.add(`overlap: ${name(a.el)} and ${name(b.el)}`);
    }
  });

  // One message said once for each row it applies to, so that they are read together. A page may say where its figures
  // come from under each one, a screen or more apart.
  for (const el of document.querySelectorAll("p, [role=alert], [role=status]")) {
    const text = squash(el.textContent);
    if (text.length > 60 && seen(el) && !el.querySelector("p")) repeats.set(text, [...(repeats.get(text) ?? []), el.getBoundingClientRect().top]);
  }
  for (const [text, tops] of repeats) {
    const times = Math.max(...tops.map((top) => tops.filter((other) => other >= top && other < top + innerHeight).length));
    if (times > 2) found.add(`the same sentence ${times} times: "${text.slice(0, 40)}"`);
  }

  const past = Math.round(document.documentElement.scrollHeight - Math.max(foot, innerHeight));
  if (foot > 0 && past > 160) found.add(`the page runs ${past}px past its last content`);

  // An inline-block of no height sits on the baseline, so its foot is where the figures stand.
  const baseline = (el: Element) => {
    const mark = el.appendChild(document.createElement("span"));
    mark.style.display = "inline-block";
    const { bottom } = mark.getBoundingClientRect();
    mark.remove();
    return bottom;
  };
  for (const strip of document.querySelectorAll("dl:has([data-metric])")) {
    const rows = new Map<number, number[]>();
    for (const value of strip.querySelectorAll("[data-metric]")) {
      if (!seen(value)) continue;
      const top = Math.round(value.parentElement?.getBoundingClientRect().top ?? 0);
      rows.set(top, [...(rows.get(top) ?? []), baseline(value)]);
    }
    for (const row of rows.values()) if (Math.max(...row) - Math.min(...row) > 0.5) found.add(`figures off one baseline: ${row.join(", ")}`);
  }

  // Cells of one row start their text at one distance from their edge. The first may sit flush, and a centred cell has no such edge.
  for (const row of document.querySelectorAll("dl, ul, ol, div")) {
    if (row.childElementCount < 3 || row.childElementCount > 8) continue;
    const cells = [...row.children].filter(seen).map((el) => ({ el, box: el.getBoundingClientRect() }));
    const [first, second] = cells;
    if (!first || !second || cells.length < 4 || cells.some(({ box }) => Math.abs(box.top - first.box.top) > 2 || box.width < 60 || Math.abs(box.width - second.box.width) > 3)) continue;
    const insets = cells.slice(1).map(({ el, box }) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const runs = [...range.getClientRects()].filter(({ width: run }) => run > 1 && run < box.width - 1);
      if (runs.length === 0) return Number.NaN;
      const [left, right] = [Math.min(...runs.map((run) => run.left)) - box.left, box.right - Math.max(...runs.map((run) => run.right))];
      return Math.abs(left - right) < 3 ? Number.NaN : left;
    });
    if (insets.some(Number.isNaN)) continue;
    if (Math.max(...insets) - Math.min(...insets) > 4) found.add(`uneven inset across a row: ${insets.map(Math.round).join(", ")}px from ${name(second.el)}`);
  }

  // Fields side by side keep their labels on one line and their controls on another, whatever is said between or below them.
  const fields: { label: Element; title: DOMRect; control: DOMRect; el: Element }[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("input:not([type=checkbox], [type=radio], [type=range]), select, textarea, button[role=combobox]")) {
    const label = "labels" in el && el.labels instanceof NodeList ? el.labels[0] : undefined;
    const named = label ?? document.getElementById(el.getAttribute("aria-labelledby")?.split(" ")[0] ?? "");
    if (!(named instanceof Element) || !seen(el) || !seen(named)) continue;
    const [title, control] = [named.getBoundingClientRect(), el.getBoundingClientRect()];
    if (title.height > 2 && control.height > 2 && title.bottom <= control.top + 1) fields.push({ label: named, title, control, el });
  }
  for (const [at, one] of fields.entries()) {
    for (const other of fields.slice(at + 1)) {
      let row = one.el.parentElement;
      while (row && !row.contains(other.el)) row = row.parentElement;
      if (!row || !/grid|flex/.test(getComputedStyle(row).display)) continue;
      // A part of the page that holds more than its one field, as a panel does, keeps lines of its own.
      const cells = [...row.children].filter((cell) => cell.contains(one.el) || cell.contains(other.el));
      if (cells.some((cell) => cell.querySelector("h1, h2, h3, h4, legend") || fields.filter(({ el }) => cell.contains(el)).length > 1)) continue;
      const beside = one.control.right <= other.control.left + 1 || other.control.right <= one.control.left + 1;
      if (!beside || one.title.top >= other.control.bottom || other.title.top >= one.control.bottom) continue;
      const [labels, controls] = [Math.abs(one.title.top - other.title.top), Math.abs(one.control.top - other.control.top)];
      if (Math.max(labels, controls) > 2) found.add(`fields off one line: ${name(one.label)} and ${name(other.label)}, labels ${Math.round(labels)}px apart, controls ${Math.round(controls)}px`);
    }
  }

  // A button that stands beside a field, with nothing else in its cell, is level with the control.
  for (const button of document.querySelectorAll("button:not([role=combobox])")) {
    if (!seen(button)) continue;
    const box = button.getBoundingClientRect();
    let cell = button;
    while (cell.parentElement && squash(cell.parentElement.textContent) === squash(button.textContent) && !cell.parentElement.querySelector("input, select, textarea")) cell = cell.parentElement;
    const row = cell.parentElement;
    if (!row || !/grid|flex/.test(getComputedStyle(row).display)) continue;
    const field = fields.find(({ el, title, control }) => {
      const holder = [...row.children].find((child) => child.contains(el));
      return holder && holder !== cell && !el.matches("textarea") && !holder.querySelector("h1, h2, h3, h4, legend") && fields.filter((other) => holder.contains(other.el)).length === 1 && (box.left >= control.right - 1 || box.right <= control.left + 1) && box.bottom > title.top && box.top < control.bottom + 40;
    });
    if (!field) continue;
    const off = Math.abs((box.top + box.bottom - field.control.top - field.control.bottom) / 2);
    if (off > 2) found.add(`a button off the line of its field: ${name(button)} and ${name(field.label)}, ${Math.round(off)}px apart`);
  }

  // In a table, a heading stands on the edge of what is below it, and no one gap swallows the spare width.
  const extent = (cell: Element): readonly [left: number, right: number] | undefined => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const runs = [...range.getClientRects()].filter((run) => run.width > 1 && run.height > 1);
    return runs.length === 0 ? undefined : [Math.min(...runs.map((run) => run.left)), Math.max(...runs.map((run) => run.right))];
  };
  for (const table of document.querySelectorAll("table")) {
    const heads = [...(table.tHead?.rows[0]?.cells ?? [])];
    if (heads.length < 2 || !heads.every((head) => seen(head) && head.getBoundingClientRect().height > 8)) continue;
    const lines = [...table.tBodies].flatMap((body) => [...body.rows]).filter((line) => line.cells.length === heads.length && seen(line)).map((line) => [...line.cells].map(extent));
    if (lines.length === 0) continue;
    const words = heads.map((head) => {
      const written = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
      for (let text = written.nextNode(); text; text = written.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const box = range.getBoundingClientRect();
        // A word for a screen reader alone is held in a box of one pixel.
        if (box.width > 2 && box.height > 2 && (text.parentElement?.getBoundingClientRect().width ?? 0) > 2) return box;
      }
      return undefined;
    });
    for (const [at, word] of words.entries()) {
      const cells = lines.flatMap((line) => line[at] ? [line[at]] : []);
      if (!word || cells.length === 0) continue;
      const off = Math.min(...cells.map(([left, right]) => Math.min(Math.abs(left - word.left), Math.abs(right - word.right), Math.abs(left + right - word.left - word.right) / 2)));
      if (off > 4) found.add(`a heading off its column: ${name(heads[at] ?? table)}, ${Math.round(off)}px`);
    }
    if (heads.length < 4) continue;
    const gaps = heads.slice(1).map((_, at) => {
      const between = lines.flatMap((line) => { const [here, next] = [line[at], line[at + 1]]; return here && next ? [next[0] - here[1]] : []; });
      return between.length === 0 ? 0 : Math.min(...between);
    });
    const [widest = 0, second = 0] = gaps.toSorted((a, b) => b - a);
    if (widest > 240 && widest > second * 2.5) found.add(`one gap takes the spare width of a table: ${Math.round(widest)}px after ${name(heads[gaps.indexOf(widest)] ?? table)}`);
  }

  for (const group of document.querySelectorAll("[role=radiogroup], [role=tablist]")) {
    const cells = [...group.querySelectorAll("[role=radio], [role=tab]")].filter(seen).map((cell) => cell.getBoundingClientRect());
    if (cells.length < 2) continue;
    const widths = cells.map((cell) => cell.width);
    if ((group.matches("[role=radiogroup]") || getComputedStyle(group).display === "grid") && Math.max(...widths) - Math.min(...widths) > 1.5) found.add(`unequal segments: ${name(group)}`);
    const [tops, lefts] = [new Set(cells.map(({ top }) => Math.round(top))), new Set(cells.map(({ left }) => Math.round(left)))];
    // Separate buttons may wrap. The parts of one control, drawn in a frame, may not.
    if (tops.size > 1 && lefts.size > 1 && drawn(getComputedStyle(group))) found.add(`the segments wrapped: ${name(group)}`);
  }
  return [...found];
}

/** Listens for each tap and key press, and reports the state the one before it left. It runs in the page. */
function observe(defects: typeof pageDefects, settings: CheckOptions, report: string): void {
  const page = window as unknown as Record<string, unknown> & { [key: string]: (result: unknown) => void };
  const flag = `${report}Check`;
  if (page[flag]) return;
  const LAYER = ":popover-open, :modal, [role=dialog], [role=alertdialog], [role=listbox], [role=menu]";
  const over = (el: Element) => {
    if (el.matches(":popover-open, :modal")) return true;
    for (let at: Element | null = el; at; at = at.parentElement) if (/fixed|absolute/.test(getComputedStyle(at).position)) return true;
    return false;
  };
  const open = () => [...document.querySelectorAll(LAYER)].filter((el) => !el.closest("[data-ending-style]") && el.checkVisibility() && el.getBoundingClientRect().height > 1 && over(el));
  const label = (el: Element) => (el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent ?? "").trim().replaceAll(/\s+/g, " ").slice(0, 40);
  const title = (el: Element) => `<${el.tagName.toLowerCase()}> "${label(el)}"`;
  interface Place { el: Element; title: string; x: number; y: number; w: number; h: number; scrolled: { x: number; y: number } }
  interface Mark { step: string; layers: Set<Element>; places: Place[]; view: string }
  /** How far everything that holds `el` has been scrolled: the page, and each list or sheet inside it. */
  const scrolled = (el: Element) => {
    const by = { x: 0, y: 0 };
    for (let at = el.parentElement; at; at = at.parentElement) [by.x, by.y] = [by.x + at.scrollLeft, by.y + at.scrollTop];
    return by;
  };
  const places = (layers: Element[]): Place[] =>
    [...document.querySelectorAll("button, a, input, select, textarea, label, h1, h2, h3, h4, p, img")]
      .filter((el) => !el.closest("[data-ending-style]") && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !layers.some((at) => at.contains(el)))
      .map((el) => ({ el, title: title(el), box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1)
      .map(({ el, title: named, box }) => ({ el, title: named, x: box.x, y: box.y, w: box.width, h: box.height, scrolled: scrolled(el) }));
  const mark = (step: string): Mark => {
    const layers = open();
    return { step, layers: new Set(layers), places: places(layers), view: `${innerWidth}x${innerHeight}` };
  };
  const OPENED = "the page opened";
  let last = mark(OPENED);

  /** Nothing behind what has just opened may move, go missing, or be taken into it. */
  const disturbed = (): string[] => {
    const layers = open();
    const opened = layers.filter((el) => !last.layers.has(el));
    // A page still loading moves by itself, and one that a keyboard has shortened may lay out again.
    if (opened.length === 0 || last.step === OPENED || last.view !== `${innerWidth}x${innerHeight}`) return [];
    const now = places(layers);
    const near = (a: number, b: number) => Math.abs(a - b) <= 2;
    // What has just been added to the page pushes down what comes after it. The page did that, and not what opened.
    const known = new Set(last.places.map(({ el }) => el));
    const added = now.filter(({ el }) => !known.has(el)).map(({ y }) => y);
    const lost: string[] = [];
    let moved: string | undefined;
    for (const was of last.places) {
      const box = was.el.getBoundingClientRect();
      const there = was.el.isConnected && was.el.checkVisibility() && box.width > 1 && box.height > 1;
      if (there && !opened.some((at) => at.contains(was.el))) {
        // Still on the screen, or still on the page after a scroll: either way it has not moved.
        const by = scrolled(was.el);
        const still = (near(box.x, was.x) && near(box.y, was.y)) || (near(box.x + by.x, was.x + was.scrolled.x) && near(box.y + by.y, was.y + was.scrolled.y));
        // What says something else now, such as a count that goes up, has made its own room.
        if (!still && title(was.el) === was.title && !added.some((y) => y < box.y)) moved ??= `${was.title} by ${Math.round(box.x - was.x)}, ${Math.round(box.y - was.y)}px`;
      } else if (!now.some(({ el, x, y, w, h }) => el.tagName === was.el.tagName && near(x, was.x) && near(y, was.y) && near(w, was.w) && near(h, was.h))) {
        lost.push(was.title);
      }
    }
    const what = title(opened.find((el) => el.hasAttribute("aria-label")) ?? (opened[0] as Element));
    return [...lost.slice(0, 3).map((it) => `opening ${what} took away ${it}`), ...(moved ? [`opening ${what} moved ${moved}`] : [])];
  };
  // What opens is laid out somewhere off the screen before it is put in its place, and nobody sees it there.
  const landed = new Map<Element, { box: string; frames: number; since: number }>();
  const track = () => {
    const layers = open();
    for (const el of landed.keys()) if (!layers.includes(el)) landed.delete(el);
    for (const el of layers) {
      const { x, y, width, height } = el.getBoundingClientRect();
      const box = `${x} ${y} ${width} ${height}`;
      const was = landed.get(el);
      landed.set(el, was?.box === box ? { ...was, frames: was.frames + 1 } : { box, frames: 0, since: was?.since ?? Date.now() });
    }
    requestAnimationFrame(track);
  };
  track();
  const landing = () =>
    open().filter((el) => {
      const { frames, since } = landed.get(el) ?? { frames: 0, since: Date.now() };
      const { top, bottom } = el.getBoundingClientRect();
      return frames < 2 || ((bottom <= 0 || top >= innerHeight) && Date.now() - since < 500);
    });
  const check = (next: string): Result => {
    const result = { path: location.pathname, step: last.step, at: Date.now(), found: [...disturbed(), ...defects(settings, landing())] };
    last = mark(next);
    return result;
  };
  page[flag] = check as never;

  let typed = 0;
  window.addEventListener("pointerdown", ({ target }) => page[report]?.(check(target instanceof Element ? `a tap on ${title(target.closest("button, a, input, label, [role]") ?? target)}` : "a tap")), { capture: true });
  window.addEventListener("keydown", ({ key }) => {
    // Letters of one word are one step.
    const run = key.length === 1 && Date.now() - typed < 400;
    typed = key.length === 1 ? Date.now() : 0;
    if (!run) page[report]?.(check(key.length === 1 ? "typing" : `pressing ${key}`));
  }, { capture: true });
  window.addEventListener("keydown", (event) => {
    if (/^[\p{L}\d]$/u.test(event.key) && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.altKey && document.activeElement === document.body) {
      page[report]?.({ path: location.pathname, step: last.step, at: Date.now(), found: [`"${event.key}" was typed with nothing focused`] });
    }
  });
}
/* oxlint-enable unicorn/consistent-function-scoping */

/** Everything that looks broken on the page once it is still. An empty list is a pass. */
export async function checkPage(page: Pick<Page, "evaluate">, options: CheckOptions = {}): Promise<string[]> {
  await settled(page);
  return page.evaluate(`(${pageDefects.toString()})(${JSON.stringify(options)})`);
}

/** One block of a PNG: its length, what it is, what it holds, and a checksum. */
function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
}

/** The top left of a PNG. A row of pixels is written in terms of what is left of it and above it, so its end may be cut off. */
function crop(png: Buffer, width: number, height: number): Buffer {
  const [wide, high, depth, colour] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24] ?? 8, png[25] ?? 6];
  if (width >= wide && height >= high) return png;
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const size = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const pixel = ((colour === 6 ? 4 : 3) * depth) / 8;
  const rows = inflateSync(Buffer.concat(parts));
  const [across, down] = [Math.min(width, wide), Math.min(height, high)];
  const kept = Array.from({ length: down }, (_, y) => rows.subarray(y * (wide * pixel + 1), y * (wide * pixel + 1) + across * pixel + 1));
  const head = Buffer.from(png.subarray(16, 29));
  head.writeUInt32BE(across, 0);
  head.writeUInt32BE(down, 4);
  return Buffer.concat([png.subarray(0, 8), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(kept))), chunk("IEND", new Uint8Array())]);
}

/** Keeps the last picture the browser painted. A screenshot taken during a scroll shows a gap that is not on the page. */
async function film(page: Page, directory: string): Promise<(step: string, at: number) => void> {
  mkdirSync(directory, { recursive: true });
  const session = await page.context().newCDPSession(page);
  let painted: { data: string; at: number; window: number }[] = [];
  session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    painted.push({ data, at: (metadata.timestamp ?? 0) * 1000, window: metadata.deviceWidth });
    void session.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await session.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  let taken = 0;
  return (step, at) => {
    const upto = painted.filter((frame) => frame.at <= at + 20);
    const frame = upto.at(-1) ?? painted[0];
    if (!frame) return;
    painted = painted.slice(Math.max(0, upto.length - 1));
    taken += 1;
    const slug = step.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "").slice(0, 60);
    const png = Buffer.from(frame.data, "base64");
    // Chrome's window is never narrower than 500px, and a phone's page is painted at its left.
    const scale = png.readUInt32BE(16) / frame.window;
    const size = page.viewportSize();
    writeFileSync(join(directory, `${String(taken).padStart(3, "0")}-${slug}.png`), size ? crop(png, Math.round(size.width * scale), Math.round(size.height * scale)) : png);
  };
}

/** A directory of this page's own in `UI_FRAMES`, so one setting films a whole run, whatever its tests are called. */
function roomFor(page: Page): string | undefined {
  const run = process.env["UI_FRAMES"];
  if (!run) return undefined;
  mkdirSync(run, { recursive: true });
  const size = page.viewportSize();
  for (let n = 1; ; n += 1) {
    const room = join(run, `${String(n).padStart(3, "0")}-${size ? `${size.width}x${size.height}` : "window"}`);
    try {
      mkdirSync(room);
      return room;
    } catch (error) {
      // Another page has it, perhaps in a test file running beside this one.
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
  }
}

/** Scrolls the page, or the box that scrolls in an app with a fixed frame, and says where it was and is. */
const scroll = (page: Page, to?: number) =>
  page.evaluate((top) => {
    const root = document.scrollingElement ?? document.documentElement;
    const inner = [...document.querySelectorAll("*")].filter((el) => !el.closest("[data-ending-style]") && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > innerHeight / 2 && el.checkVisibility());
    const box = root.scrollHeight > root.clientHeight + 1 ? root : (inner.toSorted((a, b) => b.scrollHeight - a.scrollHeight)[0] ?? root);
    const was = box.scrollTop;
    if (top !== undefined) box.scrollTo({ top, behavior: "instant" });
    return { was, more: box.scrollTop + box.clientHeight < box.scrollHeight - 1, screen: Math.max(120, box.clientHeight - 90) };
  }, to);

/** Pictures the rest of the page, a screen at a time, then puts it back where it was. */
async function walk(page: Page, shoot: (step: string, at: number) => void): Promise<void> {
  const { was, more, screen } = await scroll(page);
  let going = more || was > 1;
  for (let top = was > 1 ? 0 : screen, screens = 0; going && screens < 20; top += screen, screens += 1) {
    going = (await scroll(page, top)).more;
    await settled(page);
    await page.waitForTimeout(120);
    shoot("further down the page", Date.now());
  }
  await scroll(page, was);
}

/** Checks the page after every tap and key press from now on, and before each `goto`, `reload`, `goBack` and `goForward` leaves it. */
export async function watch(page: Page, { frames = roomFor(page), ...options }: WatchOptions = {}): Promise<Watched> {
  let states = 0;
  const defects = new Map<string, string>();
  const shoot = frames ? await film(page, frames) : undefined;
  const take = (result: Result) => {
    states += 1;
    shoot?.(result.step, result.at);
    for (const defect of result.found) if (!defects.has(defect)) defects.set(defect, `${result.path}, after ${result.step}: ${defect}`);
  };
  await page.exposeBinding(REPORT, ({ frame }, result) => {
    if (frame === page.mainFrame()) take(result);
  });
  const script = `(${observe.toString()})(${pageDefects.toString()}, ${JSON.stringify(options)}, ${JSON.stringify(REPORT)})`;
  await page.addInitScript(`addEventListener("DOMContentLoaded", () => ${script})`);
  await page.evaluate(`document.body && ${script}`);
  const judge = async () => {
    await settled(page);
    const result = await page.evaluate<Result | undefined>(`window[${JSON.stringify(`${REPORT}Check`)}]?.("the last step")`);
    if (result) take(result);
    return result;
  };
  for (const go of ["goto", "reload", "goBack", "goForward"] as const) {
    const leave = page[go].bind(page) as (...to: unknown[]) => Promise<never>;
    page[go] = async (...to: unknown[]) => {
      // A page that is already on its way elsewhere cannot be measured, and a closed one fails in `leave`.
      if (page.url() !== "about:blank") await judge().catch(() => undefined);
      return leave(...to);
    };
  }
  return {
    states: () => states,
    async found() {
      if (!(await judge())) throw new Error(`${page.url()} was never watched: call watch before the page loads`);
      if (shoot) await walk(page, shoot);
      return [...defects.values()];
    },
  };
}

/** Waits until nothing on the page has moved for a few frames. */
const settled = (page: Pick<Page, "evaluate">): Promise<void> =>
  page.evaluate(async () => {
    let still = 0;
    for (let frames = 0; frames < 240 && still < 5; frames += 1) {
      await new Promise((painted) => requestAnimationFrame(painted));
      still = document.getAnimations().some(({ playState, effect, timeline }) => playState === "running" && timeline === document.timeline && effect?.getTiming().iterations !== Number.POSITIVE_INFINITY) ? 0 : still + 1;
    }
  });
