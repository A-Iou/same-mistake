import { NextResponse } from "next/server";
import { completeJson, LlmUnavailableError } from "@/lib/llm";
import { diagnosePrompt } from "@/lib/prompts";
import { findNode, NEW_NODE, PRESET_SUBJECT, type CarriedNode } from "@/lib/knowledge-tree";
import { ERROR_PATTERNS, type ErrorPattern } from "@/lib/types";

export const runtime = "nodejs";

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

function makeValidator(known: Set<string>) {
  return (value: unknown): Diagnosis => validate(value, known);
}

function validate(value: unknown, known: Set<string>): Diagnosis {
  if (typeof value !== "object" || value === null) throw new Error("Not an object");
  const v = value as Record<string, unknown>;

  const pattern = v.errorPattern;
  if (typeof pattern !== "string" || !ERROR_PATTERNS.includes(pattern as ErrorPattern)) {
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

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export async function POST(request: Request) {
  let body: {
    title?: string;
    userAnswer?: string;
    userReason?: string;
    generatedNodes?: CarriedNode[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed request body" }, { status: 400 });
  }

  const title = (body.title ?? "").trim();
  if (!title) {
    return NextResponse.json({ error: "A question or task is required" }, { status: 400 });
  }

  const generatedNodes = Array.isArray(body.generatedNodes) ? body.generatedNodes : [];
  const known = new Set(generatedNodes.map((n) => n.id));

  try {
    const result = await completeJson(
      diagnosePrompt({
        title,
        userAnswer: (body.userAnswer ?? "").trim(),
        userReason: (body.userReason as never) ?? "unsure",
        generatedNodes,
      }),
      makeValidator(known),
    );

    if (result.nodeId !== NEW_NODE) {
      const preset = findNode(result.nodeId);
      const carried = generatedNodes.find((n) => n.id === result.nodeId);
      return NextResponse.json({
        ...result,
        nodeName: preset?.name ?? carried?.name ?? null,
        nodeGenerated: !preset,
        subject: preset ? PRESET_SUBJECT : (carried?.subject ?? null),
      });
    }

    const subject = result.suggestedSubject || "Other";
    const chapter = result.suggestedChapter || subject;
    const name = result.suggestedNode ?? "Unnamed topic";
    return NextResponse.json({
      ...result,
      nodeId: `gen-${slug(subject)}-${slug(name)}`,
      nodeName: name,
      nodeGenerated: true,
      subject,
      newNode: { chapter, subject, name },
    });
  } catch (err) {
    const retryable = err instanceof LlmUnavailableError;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Diagnosis failed", retryable },
      { status: retryable ? 503 : 502 },
    );
  }
}
