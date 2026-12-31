/** The slice of an element the shortcut guard reads, so it can be tested without a DOM. */
export type KeyTarget = {
  readonly tagName: string;
  readonly isContentEditable?: boolean;
  readonly getAttribute?: (name: string) => string | null;
};

const TEXT_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);

/**
 * Whether a key press belongs to a field the person is typing or choosing in, so single-key
 * shortcuts (`f`, `1`, `[` ...) stay out of it.
 */
export function isTypingTarget(target: KeyTarget | null): boolean {
  if (target === null) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable === true) return true;
  const role = target.getAttribute?.("role") ?? null;
  return role !== null && TEXT_ROLES.has(role);
}
