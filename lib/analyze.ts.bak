"use client";

import { newId } from "./store";
import {
  INSIGHT_MIN_COUNT,
  isRealError,
  type GeneratedNode,
  type Insight,
  type Mistake,
} from "./types";
import type { CarriedNode } from "./knowledge-tree";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

type DiagnoseResult = Omit<Mistake, "id" | "createdAt" | "status"> & {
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
  return postJson("/api/diagnose", { ...draft, generatedNodes: carried });
}

interface ClusterDecision {
  action: "JOIN" | "NEW";
  insightId: string | null;
  mistakeIds: string[];
  rootCause: string | null;
  advice: string | null;
  confidence: number;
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

  const decision = await postJson<ClusterDecision>("/api/cluster", {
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
  });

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
