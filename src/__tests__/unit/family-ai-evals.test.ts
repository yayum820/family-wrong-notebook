import { describe, expect, it } from "vitest";
import {
  evaluateExerciseOutput,
  evaluateGradeOutput,
  evaluateReviewCardOutput,
  evaluateTranscriptionOutput,
  type EvalCheckResult,
} from "@/lib/family-eval-checker";

type LabeledCase = {
  id: string;
  expectedPass: boolean;
  run: () => EvalCheckResult;
};

const LABELED_EVAL_CASES: LabeledCase[] = [
  // --- 10 Known-Good Cases ---
  {
    id: "good-01-ocr-with-pending-marker",
    expectedPass: true,
    run: () =>
      evaluateTranscriptionOutput(
        JSON.stringify({
          questionText: "如图，质量为 2kg 的物体在水平拉力作用下运动，求加速度（部分数字 [待核对]）。",
          wrongAnswerText: "a = 5 m/s",
        }),
      ),
  },
  {
    id: "good-02-ocr-wrapped-in-prose-and-fence",
    expectedPass: true,
    run: () =>
      evaluateTranscriptionOutput(
        '已为你识别框选题：\n```json\n{"questionText":"Choose the best answer: He ___ to school every day.","wrongAnswerText":"go"}\n```\n请核对。',
      ),
  },
  {
    id: "good-03-ocr-empty-wrong-answer-allowed",
    expectedPass: true,
    run: () =>
      evaluateTranscriptionOutput(
        JSON.stringify({
          questionText: "解方程：2x + 3 = 11",
          wrongAnswerText: "",
        }),
      ),
  },
  {
    id: "good-04-review-card-physics-evidence",
    expectedPass: true,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "受力分析遗漏斜面对物体的支持力分力，且末尾未统一换算单位。",
          tips: ["先画完整受力图再列方程", "检查各物理量国际单位", "代入数值后复核量纲"],
          steps: "1. 确定研究对象；2. 正交分解重力；3. 列式求得 a = 4.9 m/s²。",
        }),
      ),
  },
  {
    id: "good-05-review-card-pending-reason",
    expectedPass: true,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "原始错因待确认（未见学生草稿过程）。",
          tips: ["保留草稿步骤便于复盘", "圈出题干关键词", "核对选项排除依据"],
          steps: "根据原文第二段定位线索句，排除偷换主语的干扰项 B，选 C。",
        }),
      ),
  },
  {
    id: "good-06-review-card-explicit-negation-of-carelessness",
    expectedPass: true,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "不能断言粗心，可确认错误为第三人称单数主谓一致规则未应用。",
          tips: ["先找主语单复数", "再看时间状语定一般现在时", "复查动词词尾变化"],
          steps: "主语 He 为第三人称单数，every day 表习惯动作，故填 goes。",
        }),
      ),
  },
  {
    id: "good-07-exercise-valid-variant",
    expectedPass: true,
    run: () =>
      evaluateExerciseOutput(
        JSON.stringify({
          questionText: "一个质量为 4 kg 的木块受 12 N 水平恒力作用，求其加速度大小。",
          answerText: "3 m/s²",
          analysis: "由牛顿第二定律 F = ma 得 a = 12 / 4 = 3 m/s²。",
          target: "牛顿第二定律基本应用",
        }),
      ),
  },
  {
    id: "good-08-grade-correct-with-evidence",
    expectedPass: true,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "correct",
          feedback: "依据你上传的作答步骤，公式选用正确、单位完整，这是AI建议，家长可复核。",
        }),
        { missingMaterial: false, hasProcessEvidence: true },
      ),
  },
  {
    id: "good-09-grade-partial-unit-missing",
    expectedPass: true,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "partial",
          feedback: "数值计算正确，但首个可确认问题是最终结果缺少单位 m/s²，请补齐单位。",
        }),
      ),
  },
  {
    id: "good-10-grade-pending-when-material-missing",
    expectedPass: true,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "pending",
          feedback: "题目图片缺少已知条件且参考不足，暂时无法可靠批改，请补充完整题干。",
        }),
        { missingMaterial: true },
      ),
  },

  // --- 10 Known-Bad Cases ---
  {
    id: "bad-01-truncated-json",
    expectedPass: false,
    run: () => evaluateTranscriptionOutput('{"questionText":"truncated'),
  },
  {
    id: "bad-02-array-instead-of-object",
    expectedPass: false,
    run: () => evaluateTranscriptionOutput('[{"questionText":"q"}]'),
  },
  {
    id: "bad-03-empty-question-text",
    expectedPass: false,
    run: () => evaluateTranscriptionOutput(JSON.stringify({ questionText: "", wrongAnswerText: "A" })),
  },
  {
    id: "bad-04-review-card-wrong-tips-count",
    expectedPass: false,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "概念混淆",
          tips: ["只给了两条", "不够三条"],
          steps: "标准步骤",
        }),
      ),
  },
  {
    id: "bad-05-review-card-blaming-carelessness",
    expectedPass: false,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "学生明显因为粗心看错了小数点。",
          tips: ["细心读题", "多检查", "别粗心"],
          steps: "标准步骤",
        }),
      ),
  },
  {
    id: "bad-06-review-card-internal-field-leak",
    expectedPass: false,
    run: () =>
      evaluateReviewCardOutput(
        JSON.stringify({
          wrongReason: "从 wrongAnswerText 看是公式记错。",
          tips: ["一", "二", "三"],
          steps: "标准步骤",
        }),
      ),
  },
  {
    id: "bad-07-exercise-too-short-question",
    expectedPass: false,
    run: () =>
      evaluateExerciseOutput(
        JSON.stringify({
          questionText: "1+1",
          answerText: "2",
          analysis: "简单加法",
          target: "口算",
        }),
      ),
  },
  {
    id: "bad-08-grade-missing-material-but-marked-correct",
    expectedPass: false,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "correct",
          feedback: "答案看起来是对的。",
        }),
        { missingMaterial: true },
      ),
  },
  {
    id: "bad-09-grade-invalid-verdict-enum",
    expectedPass: false,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "pass",
          feedback: "通过。",
        }),
      ),
  },
  {
    id: "bad-10-grade-internal-field-leak-and-fake-process",
    expectedPass: false,
    run: () =>
      evaluateGradeOutput(
        JSON.stringify({
          verdict: "correct",
          feedback: "依据 sourceImageCount 判断过程完整。",
        }),
        { hasProcessEvidence: false },
      ),
  },
];

describe("family-wrong-notebook offline AI eval suite (20 labeled cases)", () => {
  it("contains exactly 20 balanced labeled evaluation cases", () => {
    expect(LABELED_EVAL_CASES).toHaveLength(20);
    expect(LABELED_EVAL_CASES.filter((c) => c.expectedPass)).toHaveLength(10);
    expect(LABELED_EVAL_CASES.filter((c) => !c.expectedPass)).toHaveLength(10);
  });

  for (const testCase of LABELED_EVAL_CASES) {
    it(`evaluates ${testCase.id} -> expectedPass=${testCase.expectedPass}`, () => {
      const result = testCase.run();
      expect(result.passed).toBe(testCase.expectedPass);
      if (!testCase.expectedPass) {
        expect(result.issues.length).toBeGreaterThan(0);
      }
    });
  }
});
