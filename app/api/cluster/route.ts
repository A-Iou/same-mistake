import { NextResponse } from "next/server";
import { completeJson, LlmUnavailableError } from "@/lib/llm";
import { clusterPrompt } from "@/lib/prompts";

export const runtime = "nodejs";

interface ClusterDecision {
  action: "JOIN" | "NEW";
  insightId: string | null;
  mistakeIds: string[];
  rootCause: string | null;
  advice: string | null;
  reason: string;
  confidence: number;
}

function validate(value: unknown): ClusterDecision {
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
    reason: typeof v.reason === "string" ? v.reason : "",
    confidence:
      typeof v.confidence === "number" ? Math.min(1, Math.max(0, v.confidence)) : 0.5,
  };
}

export async function POST(request: Request) {
  let body: Parameters<typeof clusterPrompt>[0];
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed request body" }, { status: 400 });
  }

  if (!body?.newMistake?.mechanism) {
    return NextResponse.json({ error: "newMistake.mechanism is required" }, { status: 400 });
  }

  try {
    const result = await completeJson(
      clusterPrompt({
        newMistake: body.newMistake,
        siblings: body.siblings ?? [],
        insights: body.insights ?? [],
      }),
      validate,
    );
    return NextResponse.json(result);
  } catch (err) {
    const retryable = err instanceof LlmUnavailableError;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Clustering failed", retryable },
      { status: retryable ? 503 : 502 },
    );
  }
}
