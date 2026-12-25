export const ERROR_PATTERNS = [
  "CONCEPT_MISUNDERSTANDING",
  "BOUNDARY_CONDITION",
  "CARELESS_EXECUTION",
  "REASONING_GAP",
  "WRONG_METHOD",
  "NO_ERROR_FOUND",
] as const;

export type ErrorPattern = (typeof ERROR_PATTERNS)[number];

export const PATTERN_LABEL: Record<ErrorPattern, string> = {
  CONCEPT_MISUNDERSTANDING: "Concept misunderstanding",
  BOUNDARY_CONDITION: "Boundary condition",
  CARELESS_EXECUTION: "Careless execution",
  REASONING_GAP: "Reasoning gap",
  WRONG_METHOD: "Wrong method",
  NO_ERROR_FOUND: "No error found",
};

/**
 * NO_ERROR_FOUND is an escape hatch: without it the model is forced to label a
 * correct answer with one of the real patterns, and that invented label would
 * then pollute clustering.
 */
export function isRealError(pattern: ErrorPattern | null): boolean {
  return pattern !== null && pattern !== "NO_ERROR_FOUND";
}

export type UserReason = "concept" | "execution" | "method" | "unsure";

export const REASON_LABEL: Record<UserReason, string> = {
  concept: "I did not understand the concept",
  execution: "I knew it but slipped up",
  method: "I used the wrong command or approach",
  unsure: "Not sure",
};

export interface Mistake {
  id: string;
  createdAt: number;
  title: string;
  userAnswer: string;
  userReason: UserReason;
  nodeId: string | null;
  nodeName: string | null;
  /** Set when the diagnosis created this node instead of matching a preset one. */
  nodeGenerated?: boolean;
  subject?: string | null;
  errorPattern: ErrorPattern | null;
  concreteDetail: string | null;
  mechanism: string | null;
  reasonOverridden: boolean;
  confidence: number | null;
  missingInfo: string | null;
  status: "pending" | "analyzed" | "failed";
  failureReason?: string;
}

/**
 * A knowledge node the model invented for a subject outside the preset tree.
 * Stored alongside mistakes so the next diagnosis can reuse it rather than
 * minting a near-duplicate.
 */
export interface GeneratedNode {
  id: string;
  name: string;
  chapter: string;
  subject: string;
  createdAt: number;
}

export interface Insight {
  id: string;
  rootCause: string;
  advice: string;
  mistakeIds: string[];
  createdAt: number;
  updatedAt: number;
}

/** An insight stays hidden until this many mistakes share one root cause. */
export const INSIGHT_MIN_COUNT = 2;
