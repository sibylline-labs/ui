/**
 * How fresh a root of trust's observation is: observed (with its age), stale (past its TTL),
 * failed (probed and not satisfied), or unobserved (never probed). Pure and clock-explicit.
 */

export type AnchorFreshnessState = "observed" | "stale" | "failed" | "unobserved";

export type AnchorFreshnessInput = {
  readonly observed?: boolean | undefined;
  readonly observedAt?: string | undefined;
  readonly ttlSeconds?: number | undefined;
  readonly stale?: boolean | undefined;
};

export type AnchorFreshness = { readonly state: AnchorFreshnessState; readonly label: string };

/** `45s`, `12m`, `5h`, `3d`: the coarsest unit that keeps one digit or more. */
export function formatAge(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function anchorFreshness(input: AnchorFreshnessInput, nowMs: number): AnchorFreshness {
  if (input.stale === true) {
    const hasTtl = input.ttlSeconds !== undefined && Number.isFinite(input.ttlSeconds) && input.ttlSeconds > 0;
    return { state: "stale", label: hasTtl ? `Stale · >${formatAge(input.ttlSeconds * 1000)}` : "Stale" };
  }
  if (input.observed === true) {
    const at = input.observedAt === undefined ? Number.NaN : Date.parse(input.observedAt);
    return {
      state: "observed",
      label: Number.isFinite(at) && Number.isFinite(nowMs) ? `Observed · ${formatAge(nowMs - at)}` : "Observed",
    };
  }
  if (input.observed === false) return { state: "failed", label: "Failed" };
  return { state: "unobserved", label: "Unobserved" };
}

/** Joins a freshness label with optional trimmed qualifiers (e.g. probe name or env) using ` · `. */
export function formatFreshnessChip(freshness: AnchorFreshness, ...qualifiers: readonly (string | undefined)[]): string {
  const parts = [freshness.label];
  for (const q of qualifiers) {
    const trimmed = q?.trim();
    if (trimmed) parts.push(trimmed);
  }
  return parts.join(" · ");
}

export const FRESHNESS_TONE: Readonly<Record<AnchorFreshnessState, "ok" | "warn" | "danger">> = {
  observed: "ok",
  stale: "warn",
  failed: "danger",
  unobserved: "warn",
};
