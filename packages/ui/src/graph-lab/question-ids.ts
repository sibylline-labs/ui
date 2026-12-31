/** Graph Lab Pragma ask question ids (pure constant, client-safe). */
export type QuestionId =
  | "relies"
  | "trust"
  | "triage"
  | "secrets"
  | "surface"
  | "reach"
  | "objects"
  | "path"
  | "share"
  | "spof"
  | "govern"
  | "drift"
  | "flags";

export const QUESTION_IDS: readonly QuestionId[] = [
  "relies",
  "trust",
  "triage",
  "secrets",
  "surface",
  "reach",
  "objects",
  "path",
  "share",
  "spof",
  "govern",
  "drift",
  "flags",
];
