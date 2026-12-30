"use client";

import { setSkin, useSkin } from "../skin.ts";
import { SKIN_LABELS, SKIN_NAMES, type SkinName } from "../tokens/skins/names.ts";
import { SegmentedControl } from "./segmented-control.tsx";

export interface SkinSwitcherProps {
  readonly label?: string;
  /** The skins on offer. */
  readonly skins?: readonly SkinName[];
  /** Also writes `?skin=` to the address, so the page can be shared as seen. */
  readonly inUrl?: boolean;
  readonly className?: string;
}

/** Sets `data-skin` on `<html>` and saves it. Put `SKIN_BOOT_SCRIPT` in `<head>`, or a saved skin shows late. An app that offers a few skins passes the same list to `skinBootScript`. */
export const SkinSwitcher = ({ label = "Skin", skins = SKIN_NAMES, inUrl = false, ...props }: SkinSwitcherProps) => (
  <SegmentedControl
    {...props}
    size="sm"
    aria-label={label}
    value={useSkin()}
    onValueChange={(skin) => setSkin(skin, { inUrl })}
    options={skins.map((value) => ({ value, label: SKIN_LABELS[value] }))}
  />
);
