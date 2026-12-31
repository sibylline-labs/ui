/**
 * Metadata glossary for hover explainers across the Graph Lab inspector, grounded in Pragma 2.0 semantics.
 */

export const GLOSSARY: Readonly<Record<string, string>> = {
  "authority.git": "Authored in a repository (pragma.ts) and pushed on CI or discover.",
  "authority.linear_intent": "Recorded through a mutation intent, not git source.",
  "provenance.authored": "Explicitly written by an engineer in a declaration.",
  "provenance.declared": "Declared by a pragma.ts for a door or call; authored intent, not scanner-derived.",
  "provenance.derived": "Derived automatically by a scanner (binding, queue, or transition trust-anchor derivation).",
  "posture.anchored": "Every satisfying branch of `trust_anchors` terminates in a probed, observed, or non-forgeable root of trust.",
  "posture.open-justified": "Explicitly declared `open: { because }` with a reviewed human justification.",
  "posture.alarm-unanchored": "Carries neither `trust_anchors` nor an explicit `open: { because }` justification.",
  "posture.alarm-unprobed": "Depends on an external `srn:res:` trust root that has no live verification probe attached.",
  "posture.alarm-unobserved": "Depends on an external `srn:res:` trust root whose probe has not yet observed the target env.",
  "posture.alarm-self-forgeable": "A boolean `trust_anchors` branch can be satisfied solely using secrets held via `reads` inside this estate.",
  "via.binding": "Service binding or internal RPC call inside the mesh.",
  "via.https": "External or cross-plane HTTPS call over the network.",
  "via.queue:push": "Asynchronous enqueue onto a queue resource.",
  "via.queue:pull": "Asynchronous consumer delivery pulled from a queue resource.",
  "via.ws": "WebSocket stream connection.",
  "via.cron": "Scheduled cron trigger execution.",
  "exposure.public": "Reachable directly from the public internet without a private mesh boundary.",
  "exposure.webhook": "Inbound third-party vendor webhook endpoint (verified via signature/HMAC).",
  "exposure.binding": "Internal service binding — unreachable from the public internet.",
  "exposure.queue": "Internal queue consumer door triggered by queue delivery.",
  "exposure.cron": "Internal scheduled cron trigger door.",
  "stateKind.entry": "Unverified or initial object state entering a service boundary.",
  "stateKind.minted": "Verified or minted object state produced by a trust-anchored transition.",
};

/** Return the glossary explanation for `(category, value)`, or undefined when none applies. */
export function explainMeta(category: string, value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  return GLOSSARY[`${category}.${value}`];
}
