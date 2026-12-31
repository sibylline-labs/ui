"use client";

/**
 * 1-click YAML agent handoff card for any inspected node in the Graph Lab.
 */
import { Check, Copy, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../components/button.tsx";
import { buildNodeAgentPrompt, type NodeRecordSummary } from "./agent-prompt.ts";
import type { LabNode } from "./model.ts";
import { useClipboardCopy } from "./primitives.tsx";
import type { GraphIndex } from "./scene.ts";

export function NodeAgentPromptCard({
  node,
  idx,
  githubOwner,
  detail = null,
}: {
  readonly node: LabNode;
  readonly idx: GraphIndex;
  readonly githubOwner: string | null;
  readonly detail?: NodeRecordSummary | null;
}) {
  const [includeNeighbors, setIncludeNeighbors] = useState(true);
  const { copied, copy } = useClipboardCopy(1600);
  const prompt = useMemo(
    () => buildNodeAgentPrompt({ node, idx, includeNeighbors, githubOwner, detail }),
    [detail, githubOwner, idx, includeNeighbors, node],
  );

  return (
    <div className="mt-4 rounded-lg border border-hairline-strong bg-sunken/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-micro font-medium text-ink">
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
          <span>Agent handoff</span>
        </div>
        <span className="font-mono text-micro text-ink-3 tabular-nums">
          ~{prompt.tokens} tokens · {prompt.lines} lines
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-micro text-ink-2">
          <input
            type="checkbox"
            checked={includeNeighbors}
            onChange={(e) => setIncludeNeighbors(e.target.checked)}
            className="size-3.5 rounded-sm accent-accent"
          />
          <span>Include 1-degree connections</span>
        </label>
        <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => copy(prompt.text)}>
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied prompt" : "Copy agent prompt"}
        </Button>
      </div>
    </div>
  );
}
