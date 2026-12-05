import { addDays } from "date-fns";
import OpenAI from "openai";
import { jsonrepair } from "jsonrepair";
import { z } from "zod";
import { getActiveOpenAIConfig } from "@/lib/config";
import { curriculum } from "@/lib/family-curriculum";
import { CARELESSNESS_RE, evaluateExerciseOutput, FORBIDDEN_INTERNAL_FIELDS } from "@/lib/family-eval-checker";
import { exerciseTask } from "@/lib/family-exercises";
import { normalizeImage } from "@/lib/family-images";
import { exerciseOutput } from "@/lib/family-validation";
import { prisma } from "@/lib/prisma";

export type WeekendPaperItem = {
  num: number;
  kind: "原题" | "变式";
  subject: string;
  unit: string;
  topicTag: string;
  errorItemId: string;
  exerciseId?: string | null;
  stem: string;
  options: string[];
  diagram?: string | null;
  answer: string;
  sourceInfo: string;
  analysis: string;
  grade?: "correct" | "hint" | "wrong" | null;
  note?: string | null;
};

export function splitQuestionStemAndOptions(rawText: string): { stem: string; options: string[] } {
  const lines = (rawText || "").split(/\r?\n/).map((l) => l.trimEnd());
  const options: string[] = [];
  const stemLines: string[] = [];
  for (const line of lines) {
    if (/^[A-D][.．、]\s*/.test(line.trim()) && stemLines.length > 0) {
      options.push(line.trim());
    } else {
      stemLines.push(line);
    }
  }
  return { stem: stemLines.join("\n").trim(), options };
}

export function nextWeekendTransition(
  currentStage: number,
  grade: "correct" | "hint" | "wrong",
  now = new Date(),
): { weekendStage: number; masteryLevel: number; nextWeekendAt: Date | null } {
  if (grade === "wrong") {
    return { weekendStage: 0, masteryLevel: 0, nextWeekendAt: now };
  }
  if (grade === "hint") {
    return { weekendStage: 1, masteryLevel: 1, nextWeekendAt: addDays(now, 7) };
  }
  const newStage = Math.min(3, Math.max(0, currentStage) + 1);
  if (newStage >= 3) {
    return { weekendStage: 3, masteryLevel: 2, nextWeekendAt: null };
  }
  const days = newStage === 1 ? 7 : 21;
  return { weekendStage: newStage, masteryLevel: 1, nextWeekendAt: addDays(now, days) };
}

async function generateAutoVariantForErrorItem(
  owner: { id: string; educationStage: string | null; enrollmentYear: number | null; learningProfile: string | null; curriculumOverrides: string | null },
  item: {
    id: string;
    questionText: string | null;
    answerText: string | null;
    teacherAnswer: string | null;
    wrongAnswerText: string | null;
    textbook: string | null;
    unit: string | null;
    topicTag: string | null;
    errorPattern: string | null;
    cleanImageUrl: string | null;
    originalImageUrl: string;
    subject: { name: string } | null;
  },
): Promise<{ id: string; questionText: string; answerText: string; analysis: string; imageSnapshot: string; imageMode: string } | null> {
  const active = getActiveOpenAIConfig();
  if (!active?.apiKey || !active?.baseUrl || !active?.model) return null;

  const subjectName = item.subject?.name || "其他";
  const course = curriculum(owner, subjectName);
  const diagramImg = item.cleanImageUrl || (item.originalImageUrl ? item.originalImageUrl : null);
  const useSharedDiagram = Boolean(diagramImg && ["物理", "数学"].includes(subjectName));
  const mode: "shared_original" | "independent" = useSharedDiagram ? "shared_original" : "independent";

  const target = [
    `知识点：${item.topicTag || item.unit || subjectName}`,
    item.errorPattern ? `针对错因：${item.errorPattern}` : "",
    "请出一道同知识点、不超纲、适合周末 2-3 分钟完成的清晰变式题。",
  ]
    .filter(Boolean)
    .join("；");

  const contextPayload = {
    currentGrade: course.period,
    subject: subjectName,
    unit: item.unit || item.textbook || "",
    originalQuestion: item.questionText || "",
    originalAnswer: item.teacherAnswer || item.answerText || "",
    target,
  };

  const client = new OpenAI({
    apiKey: active.apiKey,
    baseURL: active.baseUrl,
    timeout: 90000,
    maxRetries: 1,
  });

  const userContent: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = [
    { type: "text", text: JSON.stringify(contextPayload) },
  ];
  if (useSharedDiagram && diagramImg) {
    userContent.push({ type: "image_url", image_url: { url: diagramImg } });
  }

  const isDeepSeek = /deepseek/i.test(active.model) || /deepseek\.com/i.test(active.baseUrl);
  try {
    const resp = await client.chat.completions.create({
      model: active.model,
      max_tokens: isDeepSeek ? 16384 : 6000,
      ...(isDeepSeek ? { reasoning_effort: "low" as const } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${course.instruction}\n${exerciseTask(mode)}` },
        { role: "user", content: userContent },
      ],
    });
    const raw = resp.choices[0]?.message?.content;
    if (!raw?.trim()) return null;

    const evalCheck = evaluateExerciseOutput(raw);
    if (!evalCheck.passed) {
      const repaired = JSON.stringify(JSON.parse(jsonrepair(raw)));
      if (!evaluateExerciseOutput(repaired).passed) return null;
    }

    const parsed = exerciseOutput.parse(JSON.parse(jsonrepair(raw)));
    const snapshot = useSharedDiagram && diagramImg ? JSON.stringify([diagramImg]) : "[]";
    const created = await prisma.familyExercise.create({
      data: {
        errorItemId: item.id,
        questionText: parsed.questionText,
        answerText: parsed.answerText,
        analysis: parsed.analysis,
        target: parsed.target,
        imageMode: mode,
        imageSnapshot: snapshot,
        status: "published",
        model: active.model,
      },
    });
    return created;
  } catch {
    return null;
  }
}

export async function composeWeekendPaper(params: {
  userId: string;
  totalCount?: number;
  subjects?: string[];
  targetMinutes?: number;
  includeVariants?: boolean;
}) {
  const totalCount = Math.max(4, Math.min(12, params.totalCount ?? 10));
  const targetMinutes = Math.max(10, Math.min(60, params.targetMinutes ?? 30));
  const includeVariants = params.includeVariants ?? true;

  const owner = await prisma.user.findUnique({ where: { id: params.userId } });
  if (!owner) throw new Error("孩子账号不存在");

  const allItems = await prisma.errorItem.findMany({
    where: { userId: params.userId },
    include: {
      subject: true,
      familyExercises: {
        where: { status: "published" },
        orderBy: { createdAt: "desc" },
      },
      _count: { select: { familyAttempts: true } },
    },
    orderBy: [{ weekendStage: "asc" }, { createdAt: "desc" }],
  });

  if (allItems.length === 0) {
    throw new Error("当前孩子还没有错题入库，请先上传扫描 PDF 或录入错题");
  }

  const availableSubjects = [...new Set(allItems.map((i) => i.subject?.name || "其他"))];
  const requestedSubjects = (params.subjects && params.subjects.length > 0 ? params.subjects : availableSubjects)
    .filter((s) => availableSubjects.includes(s));
  const chosenSubjects = requestedSubjects.length > 0 ? requestedSubjects : availableSubjects;

  const recentPapers = await prisma.weekendPaper.findMany({
    where: { userId: params.userId },
    orderBy: { issueNumber: "desc" },
    take: 2,
  });
  const recentExerciseIds = new Set<string>();
  for (const p of recentPapers) {
    try {
      const items = JSON.parse(p.itemsJson) as WeekendPaperItem[];
      for (const it of items) {
        if (it.exerciseId) recentExerciseIds.add(it.exerciseId);
      }
    } catch {
      // ignore malformed history
    }
  }

  const now = new Date();
  const baseQuota = Math.floor(totalCount / chosenSubjects.length);
  let remainder = totalCount % chosenSubjects.length;

  const paperItems: Omit<WeekendPaperItem, "num">[] = [];

  for (const subjName of chosenSubjects) {
    const quota = baseQuota + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder--;
    if (quota <= 0) continue;

    const pool = allItems
      .filter((i) => (i.subject?.name || "其他") === subjName)
      .sort((a, b) => {
        const aDue = !a.nextWeekendAt || a.nextWeekendAt <= now ? 0 : 1;
        const bDue = !b.nextWeekendAt || b.nextWeekendAt <= now ? 0 : 1;
        if (aDue !== bDue) return aDue - bDue;
        if (a.weekendStage !== b.weekendStage) return a.weekendStage - b.weekendStage;
        return b.createdAt.getTime() - a.createdAt.getTime();
      });

    const nonMastered = pool.filter((i) => i.weekendStage < 3);
    const activePool = nonMastered.length >= quota ? nonMastered : pool;

    const targetOrigCount = includeVariants ? Math.ceil(quota / 2) : quota;
    const usedTopics = new Set<string>();
    const pickedOrigIds = new Set<string>();
    const subjectOriginals: typeof activePool = [];

    // Pass 1: unique topicTag originals
    for (const item of activePool) {
      if (subjectOriginals.length >= targetOrigCount) break;
      const topicKey = (item.topicTag || item.unit || item.id).trim();
      if (usedTopics.has(topicKey)) continue;
      usedTopics.add(topicKey);
      pickedOrigIds.add(item.id);
      subjectOriginals.push(item);
    }
    // Pass 2: fill remaining originals if unique topics were fewer than quota
    for (const item of activePool) {
      if (subjectOriginals.length >= targetOrigCount) break;
      if (pickedOrigIds.has(item.id)) continue;
      pickedOrigIds.add(item.id);
      subjectOriginals.push(item);
    }

    const origEntries: Omit<WeekendPaperItem, "num">[] = subjectOriginals.map((item) => {
      const parsed = splitQuestionStemAndOptions(item.questionText || "");
      const diagram = item.cleanImageUrl || (item.originalImageUrl ? item.originalImageUrl : null);
      return {
        kind: "原题",
        subject: subjName,
        unit: item.unit || item.textbook || subjName,
        topicTag: item.topicTag || item.unit || subjName,
        errorItemId: item.id,
        exerciseId: null,
        stem: parsed.stem || "请结合配图完成本题",
        options: parsed.options,
        diagram,
        answer: item.teacherAnswer || item.answerText || "详见解析",
        sourceInfo: `${item.source || item.unit || "原错题"}${item.wrongAnswerText ? ` | 原答：${item.wrongAnswerText}` : ""}`,
        analysis: item.analysis || item.errorPattern || "请结合原题条件与课本知识点核对。",
        grade: null,
      };
    });

    const variantEntries: Omit<WeekendPaperItem, "num">[] = [];
    if (includeVariants) {
      const neededVars = quota - origEntries.length;
      const varCandidates = [
        ...activePool.filter((i) => !pickedOrigIds.has(i.id)),
        ...subjectOriginals,
      ];

      for (const srcItem of varCandidates) {
        if (variantEntries.length >= neededVars) break;
        let ex = srcItem.familyExercises.find((e) => !recentExerciseIds.has(e.id)) || null;
        if (!ex) {
          const generated = await generateAutoVariantForErrorItem(owner, srcItem);
          if (generated) {
            ex = { ...generated, errorItemId: srcItem.id, target: srcItem.topicTag || "", status: "published", model: null, createdAt: new Date() };
          }
        }
        if (ex) {
          const parsed = splitQuestionStemAndOptions(ex.questionText);
          let diagram: string | null = null;
          if (ex.imageMode === "shared_original") {
            try {
              const imgs = JSON.parse(ex.imageSnapshot) as string[];
              diagram = imgs[0] || null;
            } catch {
              diagram = null;
            }
          }
          variantEntries.push({
            kind: "变式",
            subject: subjName,
            unit: srcItem.unit || srcItem.textbook || subjName,
            topicTag: srcItem.topicTag || srcItem.unit || subjName,
            errorItemId: srcItem.id,
            exerciseId: ex.id,
            stem: parsed.stem,
            options: parsed.options,
            diagram,
            answer: ex.answerText,
            sourceInfo: `针对 ${srcItem.topicTag || srcItem.unit || "薄弱点"} 变式训练`,
            analysis: ex.analysis,
            grade: null,
          });
        }
      }

      // Fallback if any variant generation failed: top up with unused originals
      for (const item of activePool) {
        if (origEntries.length + variantEntries.length >= quota) break;
        if (pickedOrigIds.has(item.id)) continue;
        pickedOrigIds.add(item.id);
        const parsed = splitQuestionStemAndOptions(item.questionText || "");
        const diagram = item.cleanImageUrl || (item.originalImageUrl ? item.originalImageUrl : null);
        origEntries.push({
          kind: "原题",
          subject: subjName,
          unit: item.unit || item.textbook || subjName,
          topicTag: item.topicTag || item.unit || subjName,
          errorItemId: item.id,
          exerciseId: null,
          stem: parsed.stem || "请结合配图完成本题",
          options: parsed.options,
          diagram,
          answer: item.teacherAnswer || item.answerText || "详见解析",
          sourceInfo: `${item.source || item.unit || "原错题"}${item.wrongAnswerText ? ` | 原答：${item.wrongAnswerText}` : ""}`,
          analysis: item.analysis || item.errorPattern || "请结合原题条件与课本知识点核对。",
          grade: null,
        });
      }
    }

    // Interleave originals and variants so same-topic questions are separated
    const maxLen = Math.max(origEntries.length, variantEntries.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < origEntries.length) paperItems.push(origEntries[i]);
      if (i < variantEntries.length) paperItems.push(variantEntries[i]);
    }
  }

  const numbered: WeekendPaperItem[] = paperItems.slice(0, totalCount).map((it, idx) => ({
    ...it,
    num: idx + 1,
  }));

  const latest = await prisma.weekendPaper.findFirst({
    where: { userId: params.userId },
    orderBy: { issueNumber: "desc" },
    select: { issueNumber: true },
  });
  const issueNumber = (latest?.issueNumber || 0) + 1;
  const subjLabel = chosenSubjects.join(" + ");
  const title = `周末错题精练小卷（第${issueNumber}期 · ${subjLabel}）`;

  return prisma.weekendPaper.create({
    data: {
      userId: params.userId,
      issueNumber,
      title,
      targetMinutes,
      totalCount: numbered.length,
      itemsJson: JSON.stringify(numbered),
      status: "generated",
    },
  });
}

const STAGE_LABELS = ["新错题", "待巩固", "抽查期", "已掌握"] as const;

export async function gradeWeekendPaper(
  paperId: string,
  grades: Record<string, "correct" | "hint" | "wrong">,
  notes?: Record<string, string>,
) {
  const paper = await prisma.weekendPaper.findUnique({ where: { id: paperId } });
  if (!paper) throw new Error("周末小卷不存在");

  const items = JSON.parse(paper.itemsJson) as WeekendPaperItem[];
  const now = new Date();
  let correctCount = 0;
  let hintCount = 0;
  let wrongCount = 0;
  const outcomes: Array<{
    num: number;
    topicTag: string;
    grade: "correct" | "hint" | "wrong";
    nextStage: number;
    nextStageLabel: string;
    nextPlan: string;
  }> = [];

  for (const item of items) {
    const g = grades[String(item.num)];
    if (!g) continue;
    const note = notes?.[String(item.num)]?.trim() || null;
    item.grade = g;
    item.note = note;
    if (g === "correct") correctCount++;
    else if (g === "hint") hintCount++;
    else wrongCount++;

    const errItem = await prisma.errorItem.findUnique({
      where: { id: item.errorItemId },
      select: { id: true, weekendStage: true },
    });
    if (!errItem) continue;

    const verdict = g === "correct" ? "correct" : g === "hint" ? "partial" : "incorrect";
    await prisma.familyAttempt.create({
      data: {
        errorItemId: errItem.id,
        exerciseId: item.exerciseId || undefined,
        userId: paper.userId,
        answerText: g === "correct" ? "纸质小卷独立做对" : g === "hint" ? "纸质小卷提示后做对" : "纸质小卷仍错",
        usedHint: g === "hint",
        verdict,
        confirmedVerdict: verdict,
        feedback: `来自${paper.title}第${item.num}题家长批改记录${note ? `（备注：${note}）` : ""}`,
      },
    });

    const trans = nextWeekendTransition(errItem.weekendStage, g, now);
    await prisma.errorItem.update({
      where: { id: errItem.id },
      data: trans,
    });

    const nextStageLabel = STAGE_LABELS[trans.weekendStage] || "新错题";
    const nextPlan =
      trans.weekendStage >= 3
        ? "已掌握，移出日常周末卷"
        : trans.weekendStage === 2
          ? "3 周后抽查 1 道变式防遗忘"
          : trans.weekendStage === 1
            ? "下周末出同知识点变式巩固"
            : "留在错题池，下周末优先重练";

    outcomes.push({
      num: item.num,
      topicTag: item.topicTag,
      grade: g,
      nextStage: trans.weekendStage,
      nextStageLabel,
      nextPlan,
    });
  }

  const updated = await prisma.weekendPaper.update({
    where: { id: paper.id },
    data: {
      itemsJson: JSON.stringify(items),
      status: "graded",
      gradedAt: now,
    },
  });

  return { paper: updated, summary: { correctCount, hintCount, wrongCount }, outcomes };
}

const photoGradeSchema = z.object({
  results: z.array(
    z.object({
      num: z.number().int().min(1),
      grade: z.enum(["correct", "hint", "wrong"]),
      studentAnswer: z.string().max(1000).optional().default(""),
      note: z.string().max(500).optional().default(""),
    }),
  ),
});

function cleanFeedbackText(text: string): string {
  let out = text || "";
  for (const f of FORBIDDEN_INTERNAL_FIELDS) out = out.replaceAll(f, "");
  if (CARELESSNESS_RE.test(out)) out = out.replace(/粗心|马虎/g, "审题或细节失误");
  return out.trim();
}

export async function autoGradePaperFromPhotos(paperId: string, rawImages: string[]) {
  const active = getActiveOpenAIConfig();
  if (!active?.apiKey || !active?.baseUrl || !active?.model) {
    throw new Error("请先在设置中配置支持图片的在线模型");
  }
  const paper = await prisma.weekendPaper.findUnique({ where: { id: paperId } });
  if (!paper) throw new Error("周末小卷不存在");

  const items = JSON.parse(paper.itemsJson) as WeekendPaperItem[];
  const normalizedImages = (await Promise.all(rawImages.slice(0, 3).map((img) => normalizeImage(img)))).filter(
    Boolean,
  ) as string[];
  if (normalizedImages.length === 0) throw new Error("请上传有效的作答照片");

  const referenceSummary = items.map((it) => ({
    num: it.num,
    subject: it.subject,
    topicTag: it.topicTag,
    stem: it.stem.slice(0, 300),
    options: it.options,
    answer: it.answer,
  }));

  const isDeepSeek = /deepseek/i.test(active.model) || /deepseek\.com/i.test(active.baseUrl);
  const client = new OpenAI({
    apiKey: active.apiKey,
    baseURL: active.baseUrl,
    timeout: 120000,
    maxRetries: 1,
  });

  const resp = await client.chat.completions.create({
    model: active.model,
    max_tokens: isDeepSeek ? 12000 : 6000,
    ...(isDeepSeek ? { reasoning_effort: "low" as const } : {}),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "你是严谨的初中批改助手。请对照学生上传的纸质试卷作答照片与标准答案，逐题判断第 1 到第 N 题的对错。英语允许合理等价表达；物理注意单位和关键条件。若照片中某题未作答、被遮挡或看不清，标为 wrong 并在 note 写明“照片中未看清/未作答，请家长核对”。严禁断言“粗心/马虎”。返回严格 JSON：{\"results\":[{\"num\":1,\"grade\":\"correct|hint|wrong\",\"studentAnswer\":\"识别到的作答\",\"note\":\"简短依据或错因\"}]}。",
      },
      {
        role: "user",
        content: [
          { type: "text", text: `试卷题目与参考答案：\n${JSON.stringify(referenceSummary)}` },
          ...normalizedImages.map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ],
      },
    ],
  });

  const content = resp.choices[0]?.message?.content;
  if (!content?.trim()) throw new Error("模型未返回可用批改结果");
  const parsed = photoGradeSchema.parse(JSON.parse(jsonrepair(content)));

  return {
    results: parsed.results.map((r) => ({
      num: r.num,
      grade: r.grade,
      studentAnswer: cleanFeedbackText(r.studentAnswer),
      note: cleanFeedbackText(r.note),
    })),
  };
}
