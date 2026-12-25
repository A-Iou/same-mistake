import { nodeListForPrompt, type CarriedNode } from "./knowledge-tree";
import { REASON_LABEL, type Insight, type Mistake, type UserReason } from "./types";

/** Prompt A: diagnose one mistake. */
export function diagnosePrompt(input: {
  title: string;
  userAnswer: string;
  userReason: UserReason;
  generatedNodes?: CarriedNode[];
}): string {
  return `You diagnose mistakes made by students. The preset knowledge tree covers Linux system
administration, but a student may log a mistake from any subject.
Your job is to explain HOW the student went wrong, not merely WHICH topic the question belongs to.

Write every string in your output in English, even when the input is in another language.

## Input
Question or task: ${input.title}
Student's answer: ${input.userAnswer || "(not provided)"}
Student's own guess at the cause: ${REASON_LABEL[input.userReason]}

## Knowledge nodes (pick exactly one id)
${nodeListForPrompt(input.generatedNodes ?? [])}

If none of the nodes above fits this question, set nodeId to "new" and supply
suggestedSubject, suggestedChapter and suggestedNode instead. Reuse an existing id whenever one
genuinely covers the question, including nodes added earlier: minting a near-duplicate node
fragments the student's history.

## Error patterns (pick exactly one)
- CONCEPT_MISUNDERSTANDING: a definition, rule or semantic was understood incorrectly
- BOUNDARY_CONDITION: an edge case was ignored (empty input, first/last element, off-by-one, missing argument)
- CARELESS_EXECUTION: the approach was right but the execution slipped (wrong flag letter, typo, swapped order)
- REASONING_GAP: a required step was skipped, so the conclusion does not follow
- WRONG_METHOD: the chosen command, tool or structure cannot solve this problem
- NO_ERROR_FOUND: the answer is actually correct, or nothing was supplied to judge

## Rules
1. The student's own guess is a hint only. If the evidence contradicts it, follow the
   evidence and set reasonOverridden to true.
2. concreteDetail: one sentence naming exactly what went wrong in THIS question.
3. mechanism: one sentence describing the reusable habit behind the error, with all
   question-specific nouns removed. Write it as "<verb> <object> <what is missing or wrong>".
4. Never invent an error. If the student's answer is correct, or no answer was supplied,
   return NO_ERROR_FOUND, explain why in concreteDetail, and set mechanism to "none".
   Do not label a correct answer with one of the five error patterns.
5. If the input is too thin to judge, set confidence below 0.5 and say what is missing.
6. Reply with JSON only.

## Examples of the concreteDetail / mechanism split
- concreteDetail: "Wrote 2 2 * * * so the job runs at 02:02 every day instead of every 2 days."
  mechanism: "Confuses a fixed value with a step interval in recurring schedule fields."
- concreteDetail: "Used chmod 775 but the task asked to remove write access from the group."
  mechanism: "Maps requested permissions to numeric mode without checking each actor separately."
- concreteDetail: "The script read $1 without checking that an argument was supplied."
  mechanism: "Consumes input without validating that it exists before use."

## Output schema
{
  "nodeId": "string, one id from the list above, or \\"new\\"",
  "suggestedSubject": "required when nodeId is \\"new\\", e.g. Data structures",
  "suggestedChapter": "required when nodeId is \\"new\\", e.g. Trees",
  "suggestedNode": "required when nodeId is \\"new\\", the specific skill being tested",
  "errorPattern": "one of the pattern names above",
  "concreteDetail": "string",
  "mechanism": "string, or \\"none\\" when no error was found",
  "reasonOverridden": boolean,
  "confidence": number between 0 and 1,
  "missingInfo": "string or null"
}`;
}

/**
 * Prompt B, incremental mode: decide whether a new mistake shares a root cause
 * with an existing insight.
 *
 * Candidates are deliberately NOT pre-filtered by errorPattern. The same habit
 * surfaces under different labels — a missing base case reads as a boundary
 * condition in one question and a concept misunderstanding in another — so
 * filtering by label would hide exactly the repetitions this product exists to
 * find.
 */
export function clusterPrompt(input: {
  newMistake: Pick<Mistake, "id" | "mechanism" | "concreteDetail">;
  siblings: Array<Pick<Mistake, "id" | "mechanism" | "errorPattern">>;
  insights: Insight[];
}): string {
  const existing = input.insights.length
    ? input.insights
        .map(
          (i) =>
            `- insightId: ${i.id}\n  rootCause: ${i.rootCause}\n  mechanisms: ${i.mistakeIds
              .map((id) => input.siblings.find((s) => s.id === id)?.mechanism)
              .filter(Boolean)
              .join(" | ")}`,
        )
        .join("\n")
    : "(none yet)";

  const unclustered = input.siblings.length
    ? input.siblings.map((s) => `- ${s.id}: ${s.mechanism}`).join("\n")
    : "(none)";

  return `You analyse a student's recurring mistakes. Decide whether the new mistake comes from
the SAME ROOT CAUSE as an existing group: one missing habit or one misunderstanding whose
correction would prevent all of them at once.

The mistakes below are NOT pre-sorted by category, and they may come from different subjects.
Judge them on the mechanism text itself. Two mistakes filed under different categories, or from
different courses, can still be the same habit — that is the most valuable thing you can find
here.

Write every string in your output in English.

## New mistake
id: ${input.newMistake.id}
mechanism: ${input.newMistake.mechanism}
context: ${input.newMistake.concreteDetail}

## Existing insights
${existing}

## Other logged mistakes, not yet grouped
${unclustered}

## How to decide
- Same root cause: fixing one mental habit prevents every item.
  "forgot to handle an empty directory", "did not guard against a missing argument",
  "accessed a value before checking it exists" -> all one root cause: acting on input
  without checking that it exists.
- Different root cause: superficially similar but needing different corrections.
  "looped one time too many (off-by-one)" vs "did not check for empty input" -> different.
- When unsure, prefer splitting. A single mistake may stand alone.

## Output (JSON only)
{
  "action": "JOIN" | "NEW",
  "insightId": "required when action is JOIN, otherwise null",
  "mistakeIds": ["when action is NEW, ids from the ungrouped list that share this root cause, including the new one"],
  "rootCause": "required when action is NEW: one sentence naming the shared cause",
  "advice": "required when action is NEW: one actionable habit to adopt",
  "reason": "one sentence justifying the decision",
  "confidence": number between 0 and 1
}`;
}
