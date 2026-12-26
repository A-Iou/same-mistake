"use client";

import { newId } from "./store";
import {
  INSIGHT_MIN_COUNT,
  isRealError,
  type ErrorPattern,
  type GeneratedNode,
  type Insight,
  type Mistake,
} from "./types";
import { findNode, NEW_NODE, PRESET_SUBJECT, type CarriedNode } from "./knowledge-tree";
import { completeJson } from "./llm";
import { clusterPrompt, diagnosePrompt } from "./prompts";

interface Diagnosis {
  nodeId: string;
  errorPattern: ErrorPattern;
  concreteDetail: string;
  mechanism: string;
  reasonOverridden: boolean;
  confidence: number;
  missingInfo: string | null;
  suggestedSubject: string | null;
  suggestedChapter: string | null;
  suggestedNode: string | null;
}

function validateDiagnosis(value: unknown, known: Set<string>): Diagnosis {
  if (typeof value !== "object" || value === null) throw new Error("Not an object");
  const v = value as Record<string, unknown>;

  const pattern = v.errorPattern;
  if (
    typeof pattern !== "string" ||
    !(pattern in PATTERN_SET)
  ) {
    throw new Error(`Unknown errorPattern: ${String(pattern)}`);
  }
  if (typeof v.nodeId !== "string") {
    throw new Error("Missing nodeId");
  }
  const isNew = v.nodeId === NEW_NODE;
  if (!isNew && !findNode(v.nodeId) && !known.has(v.nodeId)) {
    throw new Error(`Unknown nodeId: ${v.nodeId}`);
  }
  if (isNew && (typeof v.suggestedNode !== "string" || !v.suggestedNode.trim())) {
    throw new Error("A new node requires suggestedNode");
  }

  const realError = pattern !== "NO_ERROR_FOUND";
  if (realError && (typeof v.mechanism !== "string" || !v.mechanism.trim())) {
    throw new Error("Missing mechanism");
  }

  const confidence = typeof v.confidence === "number" ? v.confidence : 0;
  return {
    nodeId: v.nodeId,
    errorPattern: pattern as ErrorPattern,
    concreteDetail: typeof v.concreteDetail === "string" ? v.concreteDetail : "",
    mechanism: typeof v.mechanism === "string" ? v.mechanism.trim() : "none",
    reasonOverridden: v.reasonOverridden === true,
    confidence: Math.min(1, Math.max(0, confidence)),
    missingInfo: typeof v.missingInfo === "string" ? v.missingInfo : null,
    suggestedSubject:
      typeof v.suggestedSubject === "string" ? v.suggestedSubject.trim() : null,
    suggestedChapter:
      typeof v.suggestedChapter === "string" ? v.suggestedChapter.trim() : null,
    suggestedNode: typeof v.suggestedNode === "string" ? v.suggestedNode.trim() : null,
  };
}

const PATTERN_SET: Record<string, true> = {
  CONCEPT_MISUNDERSTANDING: true,
  BOUNDARY_CONDITION: true,
  CARELESS_EXECUTION: true,
  REASONING_GAP: true,
  WRONG_METHOD: true,
  NO_ERROR_FOUND: true,
};

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

type DiagnoseResult = Omit<
  Mistake,
  "id" | "createdAt" | "status" | "title" | "userAnswer" | "userReason"
> & {
  newNode?: { chapter: string; subject: string; name: string };
};

export async function diagnose(
  draft: Pick<Mistake, "title" | "userAnswer" | "userReason">,
  generatedNodes: GeneratedNode[] = [],
): Promise<DiagnoseResult> {
  const carried: CarriedNode[] = generatedNodes.map((n) => ({
    id: n.id,
    name: n.name,
    chapter: n.chapter,
    subject: n.subject,
  }));
  const known = new Set(carried.map((n) => n.id));

  const result = await completeJson(
    diagnosePrompt({
      title: draft.title.trim(),
      userAnswer: (draft.userAnswer ?? "").trim(),
      userReason: draft.userReason ?? "unsure",
      generatedNodes: carried,
    }),
    (value) => validateDiagnosis(value, known),
  );

  if (result.nodeId !== NEW_NODE) {
    const preset = findNode(result.nodeId);
    const carriedNode = carried.find((n) => n.id === result.nodeId);
    return {
      ...result,
      nodeName: preset?.name ?? carriedNode?.name ?? null,
      nodeGenerated: !preset,
      subject: preset ? PRESET_SUBJECT : (carriedNode?.subject ?? null),
    };
  }

  const subject = result.suggestedSubject || "Other";
  const chapter = result.suggestedChapter || subject;
  const name = result.suggestedNode ?? "Unnamed topic";
  return {
    ...result,
    nodeId: `gen-${slug(subject)}-${slug(name)}`,
    nodeName: name,
    nodeGenerated: true,
    subject,
    newNode: { chapter, subject, name },
  };
}

interface ClusterDecision {
  action: "JOIN" | "NEW";
  insightId: string | null;
  mistakeIds: string[];
  rootCause: string | null;
  advice: string | null;
  confidence: number;
}

function validateCluster(value: unknown): ClusterDecision {
  if (typeof value !== "object" || value === null) throw new Error("Not an object");
  const v = value as Record<string, unknown>;

  if (v.action !== "JOIN" && v.action !== "NEW") {
    throw new Error(`Unknown action: ${String(v.action)}`);
  }
  if (v.action === "JOIN" && typeof v.insightId !== "string") {
    throw new Error("JOIN requires an insightId");
  }
  if (v.action === "NEW" && (typeof v.rootCause !== "string" || !v.rootCause.trim())) {
    throw new Error("NEW requires a rootCause");
  }

  return {
    action: v.action,
    insightId: typeof v.insightId === "string" ? v.insightId : null,
    mistakeIds: Array.isArray(v.mistakeIds)
      ? v.mistakeIds.filter((id): id is string => typeof id === "string")
      : [],
    rootCause: typeof v.rootCause === "string" ? v.rootCause.trim() : null,
    advice: typeof v.advice === "string" ? v.advice.trim() : null,
    confidence:
      typeof v.confidence === "number" ? Math.min(1, Math.max(0, v.confidence)) : 0.5,
  };
}

/**
 * Candidates are not narrowed by errorPattern: the same habit gets labelled
 * differently from one question to the next, so a label filter would hide the
 * repetitions worth surfacing. The model judges the mechanism text directly.
 */
export async function cluster(
  mistake: Mistake,
  allMistakes: Mistake[],
  insights: Insight[],
): Promise<Insight[]> {
  if (!mistake.mechanism || !isRealError(mistake.errorPattern)) return insights;

  const siblings = allMistakes
    .filter(
      (m) =>
        m.id !== mistake.id &&
        m.status === "analyzed" &&
        isRealError(m.errorPattern) &&
        m.mechanism &&
        m.mechanism !== "none",
    )
    // Bound the prompt: recent history is what a student is actually working on.
    .slice(0, 30);
  if (siblings.length === 0) return insights;

  const grouped = new Set(insights.flatMap((i) => i.mistakeIds));

  const decision = await completeJson(
    clusterPrompt({
      newMistake: {
        id: mistake.id,
        mechanism: mistake.mechanism,
        concreteDetail: mistake.concreteDetail,
      },
      siblings: siblings.map((m) => ({
        id: m.id,
        mechanism: m.mechanism,
        errorPattern: m.errorPattern,
      })),
      insights,
    }),
    validateCluster,
  );

  const now = Date.now();

  if (decision.action === "JOIN" && decision.insightId) {
    return insights.map((i) =>
      i.id === decision.insightId
        ? {
            ...i,
            mistakeIds: Array.from(new Set([...i.mistakeIds, mistake.id])),
            updatedAt: now,
          }
        : i,
    );
  }

  const members = Array.from(
    new Set([
      mistake.id,
      ...decision.mistakeIds.filter(
        (id) => !grouped.has(id) && siblings.some((s) => s.id === id),
      ),
    ]),
  );

  if (members.length < INSIGHT_MIN_COUNT || !decision.rootCause) return insights;

  return [
    ...insights,
    {
      id: newId(),
      rootCause: decision.rootCause,
      advice: decision.advice ?? "",
      mistakeIds: members,
      createdAt: now,
      updatedAt: now,
    },
  ];
}
