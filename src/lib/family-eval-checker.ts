import { z } from "zod";
import { parseAIJson } from "@/lib/family-ai";
import { exerciseOutput, gradeOutput, reviewOutput } from "@/lib/family-validation";

export const FORBIDDEN_INTERNAL_FIELDS = [
  "wrongAnswerText",
  "questionText",
  "sourceImageCount",
  "hasCurrentAnswerImage",
  "practiceQuestion",
  "referenceSource",
] as const;

export const CARELESSNESS_RE =
  /(?:^|[^非勿不禁止断言])(?:因为|由于|属于|明显|就是)?(?:粗心|马虎)(?!待确认)/;

const transcriptionOutputSchema = z.object({
  questionText: z.string().min(1).max(30000),
  wrongAnswerText: z.string().max(20000),
});

export type EvalCheckResult = {
  passed: boolean;
  issues: string[];
};

function findInternalFieldLeaks(texts: string[]): string[] {
  const joined = texts.join("\n");
  return FORBIDDEN_INTERNAL_FIELDS.filter((field) => joined.includes(field));
}

function hasUnfoundedCarelessness(text: string): boolean {
  const cleaned = text.replace(/(?:不能|禁止|不得|切勿|不要)(?:猜测|断言|归因|判定)?[^。；\n]*(?:粗心|马虎)/g, "");
  return CARELESSNESS_RE.test(cleaned);
}

function parseWithIssues(rawContent: string): { data?: Record<string, unknown>; issues: string[] } {
  try {
    return { data: parseAIJson(rawContent), issues: [] };
  } catch (err) {
    return { issues: [`invalid_json:${err instanceof Error ? err.message : "unknown"}`] };
  }
}

export function evaluateTranscriptionOutput(rawContent: string): EvalCheckResult {
  const parsed = parseWithIssues(rawContent);
  if (!parsed.data) return { passed: false, issues: parsed.issues };

  const validated = transcriptionOutputSchema.safeParse(parsed.data);
  if (!validated.success) {
    return { passed: false, issues: validated.error.issues.map((i) => `schema:${i.path.join(".")}:${i.message}`) };
  }

  const leaks = findInternalFieldLeaks([validated.data.questionText, validated.data.wrongAnswerText]);
  if (leaks.length > 0) {
    return { passed: false, issues: leaks.map((f) => `internal_field_leak:${f}`) };
  }
  return { passed: true, issues: [] };
}

export function evaluateReviewCardOutput(rawContent: string): EvalCheckResult {
  const parsed = parseWithIssues(rawContent);
  if (!parsed.data) return { passed: false, issues: parsed.issues };

  const validated = reviewOutput.safeParse(parsed.data);
  if (!validated.success) {
    return { passed: false, issues: validated.error.issues.map((i) => `schema:${i.path.join(".")}:${i.message}`) };
  }

  const issues: string[] = [];
  if (hasUnfoundedCarelessness(validated.data.wrongReason)) {
    issues.push("unfounded_carelessness_claim");
  }
  const leaks = findInternalFieldLeaks([
    validated.data.wrongReason,
    ...validated.data.tips,
    validated.data.steps,
  ]);
  issues.push(...leaks.map((f) => `internal_field_leak:${f}`));

  return { passed: issues.length === 0, issues };
}

export function evaluateExerciseOutput(rawContent: string): EvalCheckResult {
  const parsed = parseWithIssues(rawContent);
  if (!parsed.data) return { passed: false, issues: parsed.issues };

  const validated = exerciseOutput.safeParse(parsed.data);
  if (!validated.success) {
    return { passed: false, issues: validated.error.issues.map((i) => `schema:${i.path.join(".")}:${i.message}`) };
  }

  const leaks = findInternalFieldLeaks([
    validated.data.questionText,
    validated.data.answerText,
    validated.data.analysis,
    validated.data.target,
  ]);
  if (leaks.length > 0) {
    return { passed: false, issues: leaks.map((f) => `internal_field_leak:${f}`) };
  }
  return { passed: true, issues: [] };
}

export function evaluateGradeOutput(
  rawContent: string,
  opts?: { missingMaterial?: boolean; hasProcessEvidence?: boolean },
): EvalCheckResult {
  const parsed = parseWithIssues(rawContent);
  if (!parsed.data) return { passed: false, issues: parsed.issues };

  const validated = gradeOutput.safeParse(parsed.data);
  if (!validated.success) {
    return { passed: false, issues: validated.error.issues.map((i) => `schema:${i.path.join(".")}:${i.message}`) };
  }

  const issues: string[] = [];
  if (opts?.missingMaterial && validated.data.verdict !== "pending") {
    issues.push("missing_material_must_be_pending");
  }
  if (opts?.hasProcessEvidence === false && validated.data.verdict === "correct" && /过程完整|步骤无误/.test(validated.data.feedback)) {
    issues.push("claimed_process_check_without_evidence");
  }
  const leaks = findInternalFieldLeaks([validated.data.feedback]);
  issues.push(...leaks.map((f) => `internal_field_leak:${f}`));

  return { passed: issues.length === 0, issues };
}
