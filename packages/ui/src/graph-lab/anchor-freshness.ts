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
    return { state: "stale", label: input.ttlSeconds !== undefined ? `◷ STALE (>${formatAge(input.ttlSeconds * 1000)})` : "◷ STALE" };
  }
  if (input.observed === true) {
    const at = input.observedAt === undefined ? Number.NaN : Date.parse(input.observedAt);
    return { state: "observed", label: Number.isFinite(at) ? `✓ OBSERVED (${formatAge(nowMs - at)})` : "✓ OBSERVED" };
  }
  if (input.observed === false) return { state: "failed", label: "⚠ FAILED" };
  return { state: "unobserved", label: "⚠ UNOBSERVED" };
}

export const FRESHNESS_TONE: Readonly<Record<AnchorFreshnessState, "ok" | "warn" | "danger">> = {
  observed: "ok",
  stale: "warn",
  failed: "danger",
  unobserved: "warn",
};
