import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { jsonrepair } from "jsonrepair";
import OpenAI from "openai";
import sharp from "sharp";
import { z } from "zod";
import { getActiveOpenAIConfig } from "@/lib/config";
import { curriculum } from "@/lib/family-curriculum";
import { CARELESSNESS_RE, FORBIDDEN_INTERNAL_FIELDS } from "@/lib/family-eval-checker";
import { prisma } from "@/lib/prisma";

const execFileAsync = promisify(execFile);

export const pdfMistakeCandidateSchema = z.object({
  pdfPage: z.number().int().min(1),
  paperPage: z.string().max(120).optional().default(""),
  questionNo: z.string().max(80).optional().default(""),
  stem: z.string().min(1).max(30000),
  options: z.array(z.string().max(1000)).max(8).default([]),
  originalAnswer: z.string().max(5000).nullable().default(null),
  correction: z.string().max(5000).nullable().default(null),
  answer: z.string().min(1).max(10000),
  topicTag: z.string().min(1).max(80),
  errorPattern: z.string().max(1000).default(""),
  analysis: z.string().max(10000).default(""),
  evidenceStatus: z.enum(["批改错题", "复核发现"]).default("批改错题"),
  confidence: z.enum(["high", "medium"]).default("high"),
  hasDiagram: z.boolean().default(false),
  diagramBbox: z
    .tuple([z.number(), z.number(), z.number(), z.number()])
    .nullable()
    .default(null),
  originalImageUrl: z.string().optional().default(""),
  cleanImageUrl: z.string().nullable().optional().default(null),
});

export type PdfMistakeCandidate = z.infer<typeof pdfMistakeCandidateSchema>;

const pageExtractionSchema = z.object({
  paperPage: z.string().max(120).optional().default(""),
  mistakes: z.array(
    z.object({
      questionNo: z.string().max(80).optional().default(""),
      stem: z.string().min(1).max(30000),
      options: z.array(z.string().max(1000)).max(8).optional().default([]),
      originalAnswer: z.string().max(5000).nullable().optional().default(null),
      correction: z.string().max(5000).nullable().optional().default(null),
      answer: z.string().min(1).max(10000),
      topicTag: z.string().min(1).max(80),
      errorPattern: z.string().max(1000).optional().default(""),
      analysis: z.string().max(10000).optional().default(""),
      evidenceStatus: z.enum(["批改错题", "复核发现"]).optional().default("批改错题"),
      confidence: z.enum(["high", "medium"]).optional().default("high"),
      hasDiagram: z.boolean().optional().default(false),
      diagramBbox: z
        .array(z.number())
        .length(4)
        .nullable()
        .optional()
        .default(null),
    }),
  ).default([]),
});

export function inferSubjectAndUnit(fileName: string): { subject: "英语" | "物理" | "数学" | "语文" | "其他"; unit: string } {
  const base = path.basename(fileName, path.extname(fileName));
  const clean = base.trim();

  if (/物理|透镜|声现象|光\s*2\.1|小练习/i.test(base)) {
    let unit = clean.replace(/^物理\s*/, "").trim();
    if (/3\.透镜/.test(base)) unit = "第3章 光的折射与透镜";
    else if (/光\s*2\.1/.test(base)) unit = "第2章 光现象";
    else if (/声现象/.test(base)) unit = "第1章 声现象";
    else if (/物理\s*4/.test(base)) unit = "第4章 物态变化/综合";
    else if (/物理小练习/.test(base)) unit = "物理小练习综合";
    return { subject: "物理", unit: unit || "物理" };
  }

  if (/英语|8A|unit/i.test(base)) {
    const m = base.match(/8A\s*unit\s*(\d+)/i);
    if (m) return { subject: "英语", unit: `8A Unit ${m[1]}` };
    if (/8A/i.test(base)) return { subject: "英语", unit: "8A 综合练习" };
    return { subject: "英语", unit: clean || "英语" };
  }

  if (/数学/.test(base)) return { subject: "数学", unit: clean || "数学" };
  if (/语文/.test(base)) return { subject: "语文", unit: clean || "语文" };
  return { subject: "其他", unit: clean || "其他" };
}

export async function renderPdfToPngBuffers(pdfBuffer: Buffer): Promise<Buffer[]> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fwn-pdf-"));
  try {
    const pdfPath = path.join(dir, "input.pdf");
    const prefix = path.join(dir, "page");
    await fs.writeFile(pdfPath, pdfBuffer);
    await execFileAsync("pdftoppm", ["-png", "-r", "100", pdfPath, prefix], {
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const files = (await fs.readdir(dir))
      .filter((f) => /^page-\d+\.png$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (files.length === 0) {
      throw new Error("PDF 未能渲染出任何页面，请确认文件未加密且包含有效页面");
    }
    return await Promise.all(files.map((f) => fs.readFile(path.join(dir, f))));
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function cropAndCleanDiagram(
  pagePng: Buffer,
  bbox: [number, number, number, number],
): Promise<{ originalDataUrl: string; cleanDataUrl: string } | null> {
  const meta = await sharp(pagePng).metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (!w || !h) return null;

  const [rawYmin, rawXmin, rawYmax, rawXmax] = bbox;
  const ymin = Math.max(0, Math.min(990, Math.min(rawYmin, rawYmax)));
  const ymax = Math.max(ymin + 10, Math.min(1000, Math.max(rawYmin, rawYmax)));
  const xmin = Math.max(0, Math.min(990, Math.min(rawXmin, rawXmax)));
  const xmax = Math.max(xmin + 10, Math.min(1000, Math.max(rawXmin, rawXmax)));

  const left = Math.floor((w * xmin) / 1000);
  const top = Math.floor((h * ymin) / 1000);
  const width = Math.min(w - left, Math.ceil((w * (xmax - xmin)) / 1000));
  const height = Math.min(h - top, Math.ceil((h * (ymax - ymin)) / 1000));
  if (width < 24 || height < 24) return null;

  const cropped = await sharp(pagePng)
    .extract({ left, top, width, height })
    .resize({ width: 1200, withoutEnlargement: true })
    .toBuffer();

  const origJpeg = await sharp(cropped).jpeg({ quality: 85 }).toBuffer();
  const originalDataUrl = `data:image/jpeg;base64,${origJpeg.toString("base64")}`;

  const { data, info } = await sharp(cropped)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 3) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;

    const isRed = chroma > 16 && r > g + 12 && r > b + 10;
    const isBlue = chroma > 16 && b > r + 12 && b >= g - 10;
    const isBg = minC > 215 && chroma < 20;

    if (isRed || isBlue || isBg) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
    } else {
      const gray = (r + g + b) / 3;
      if (gray < 145) {
        out[i] = Math.max(0, Math.round(r * 0.78));
        out[i + 1] = Math.max(0, Math.round(g * 0.78));
        out[i + 2] = Math.max(0, Math.round(b * 0.78));
      }
    }
  }

  const cleanPng = await sharp(out, {
    raw: { width: info.width, height: info.height, channels: 3 },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return {
    originalDataUrl,
    cleanDataUrl: `data:image/png;base64,${cleanPng.toString("base64")}`,
  };
}

function sanitizeSafeText(text: string): string {
  let out = text || "";
  for (const f of FORBIDDEN_INTERNAL_FIELDS) {
    out = out.replaceAll(f, "");
  }
  if (CARELESSNESS_RE.test(out)) {
    out = out.replace(/粗心|马虎/g, "审题或细节失误");
  }
  return out.trim();
}

function parseJsonWithRepair(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return JSON.parse(jsonrepair(trimmed));
  }
}

export async function extractMistakesFromPage(
  pagePng: Buffer,
  opts: {
    subject: string;
    unit: string;
    fileName: string;
    pageNumber: number;
    gradeInstruction?: string;
  },
): Promise<PdfMistakeCandidate[]> {
  const active = getActiveOpenAIConfig();
  if (!active?.apiKey || !active?.baseUrl || !active?.model) {
    throw new Error("请先在模型设置中配置支持视觉识别的在线模型");
  }

  const jpegBuf = await sharp(pagePng)
    .resize({ width: 1600, height: 2200, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();
  const dataUrl = `data:image/jpeg;base64,${jpegBuf.toString("base64")}`;

  const systemPrompt = [
    "你是严谨的初中错题整理专家。请逐题视觉检查这张试卷/作业扫描页，只提取真正做错或订正过的错题。",
    "判定规则：",
    "1. 红/蓝笔叉、圈、明确订正为错题证据；大红勾、单纯荧光笔/划线课堂笔记不是错题。",
    "2. 若某题有明显可见的学生手写作答且独立求解确定写错（即使老师漏批），也可提取并标 evidenceStatus='复核发现'。",
    "3. 题干(stem)必须完整干净，去除学生手写答案和批改痕迹；选择题把选项放入 options 数组（如 ['A. ...', 'B. ...']）。",
    "4. 禁止猜测“粗心/马虎”，errorPattern 只描述可观察的具体知识或审题错误。",
    "5. 若题干自带物理光路图、实验装置图、坐标系图像等解题必需图片，设 hasDiagram=true，并给出紧密框住配图本身的归一化坐标 diagramBbox=[ymin,xmin,ymax,xmax]（0-1000，务必避开括号里的手写答案和相邻题目）。纯文字题 hasDiagram=false，diagramBbox=null。",
    "6. 只使用初中已学知识独立求解并验证 answer，绝不超纲。不要输出任何内部字段名。",
    opts.gradeInstruction ? `课程范围约束：${opts.gradeInstruction}` : "",
    '返回严格 JSON：{"paperPage":"纸面页码或标题","mistakes":[{"questionNo":"题号","stem":"完整干净题干","options":[],"originalAnswer":"可见原答或null","correction":"纸面订正或null","answer":"正确答案","topicTag":"简明知识点标签(4-15字)","errorPattern":"可观察错因","analysis":"简明解析与一句话避坑提醒","evidenceStatus":"批改错题|复核发现","confidence":"high|medium","hasDiagram":false,"diagramBbox":null}]}。若本页无错题，返回 {"paperPage":"","mistakes":[]}。',
  ]
    .filter(Boolean)
    .join("\n");

  const client = new OpenAI({
    apiKey: active.apiKey,
    baseURL: active.baseUrl,
    timeout: 120000,
    maxRetries: 1,
  });

  const isDeepSeek = /deepseek/i.test(active.model) || /deepseek\.com/i.test(active.baseUrl);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await client.chat.completions.create({
        model: active.model,
        max_tokens: isDeepSeek ? 24576 : 8192,
        ...(isDeepSeek ? { reasoning_effort: "low" as const } : {}),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `文件名：${opts.fileName}，学科：${opts.subject}，单元：${opts.unit}，PDF 第 ${opts.pageNumber} 页。请提取本页错题。`,
              },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      });

      const content = resp.choices[0]?.message?.content;
      if (!content?.trim()) throw new Error("模型未返回内容");
      const parsed = pageExtractionSchema.parse(parseJsonWithRepair(content));

      const out: PdfMistakeCandidate[] = [];
      for (const m of parsed.mistakes) {
        let bbox: [number, number, number, number] | null = null;
        if (m.hasDiagram && Array.isArray(m.diagramBbox) && m.diagramBbox.length === 4) {
          bbox = [
            Number(m.diagramBbox[0]),
            Number(m.diagramBbox[1]),
            Number(m.diagramBbox[2]),
            Number(m.diagramBbox[3]),
          ];
        }
        let originalImageUrl = "";
        let cleanImageUrl: string | null = null;
        if (m.hasDiagram && bbox) {
          const cropped = await cropAndCleanDiagram(pagePng, bbox).catch(() => null);
          if (cropped) {
            originalImageUrl = cropped.originalDataUrl;
            cleanImageUrl = cropped.cleanDataUrl;
          }
        }
        out.push(
          pdfMistakeCandidateSchema.parse({
            pdfPage: opts.pageNumber,
            paperPage: parsed.paperPage,
            questionNo: m.questionNo,
            stem: sanitizeSafeText(m.stem),
            options: m.options.map((o) => sanitizeSafeText(o)),
            originalAnswer: m.originalAnswer ? sanitizeSafeText(m.originalAnswer) : null,
            correction: m.correction ? sanitizeSafeText(m.correction) : null,
            answer: sanitizeSafeText(m.answer),
            topicTag: sanitizeSafeText(m.topicTag).slice(0, 60) || opts.unit,
            errorPattern: sanitizeSafeText(m.errorPattern),
            analysis: sanitizeSafeText(m.analysis),
            evidenceStatus: m.evidenceStatus,
            confidence: m.confidence,
            hasDiagram: Boolean(cleanImageUrl),
            diagramBbox: bbox,
            originalImageUrl,
            cleanImageUrl,
          }),
        );
      }
      return out;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("页面识别失败");
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export async function processPdfImportBatch(batchId: string, pdfBuffer: Buffer): Promise<void> {
  try {
    const batch = await prisma.pdfImportBatch.findUnique({ where: { id: batchId } });
    if (!batch) return;
    const owner = await prisma.user.findUnique({ where: { id: batch.userId } });
    const gradeInstruction = owner ? curriculum(owner, batch.subject).instruction : undefined;

    await prisma.pdfImportBatch.update({
      where: { id: batchId },
      data: { status: "processing", errorMessage: null },
    });

    const pages = await renderPdfToPngBuffers(pdfBuffer);
    await prisma.pdfImportBatch.update({
      where: { id: batchId },
      data: { pageCount: pages.length, processedPages: 0 },
    });

    let donePages = 0;
    const pageResults = await runWithConcurrency(pages, 3, async (pagePng, idx) => {
      try {
        const res = await extractMistakesFromPage(pagePng, {
          subject: batch.subject,
          unit: batch.unit || batch.subject,
          fileName: batch.fileName,
          pageNumber: idx + 1,
          gradeInstruction,
        });
        return res;
      } catch (err) {
        console.warn("[pdf-import-page-error]", { batchId, page: idx + 1, err: err instanceof Error ? err.message : String(err) });
        return [] as PdfMistakeCandidate[];
      } finally {
        donePages++;
        await prisma.pdfImportBatch
          .update({ where: { id: batchId }, data: { processedPages: donePages } })
          .catch(() => {});
      }
    });

    const allCandidates = pageResults.flat();
    await prisma.pdfImportBatch.update({
      where: { id: batchId },
      data: {
        status: "review",
        processedPages: pages.length,
        extractedCount: allCandidates.length,
        candidatesJson: JSON.stringify(allCandidates),
      },
    });
  } catch (err) {
    await prisma.pdfImportBatch
      .update({
        where: { id: batchId },
        data: {
          status: "failed",
          errorMessage: err instanceof Error ? err.message.slice(0, 500) : "PDF 处理失败",
        },
      })
      .catch(() => {});
  }
}

export async function matchKnowledgeTagId(subjectName: string, topicTag: string): Promise<string | null> {
  const subjectMap: Record<string, string> = {
    英语: "english",
    物理: "physics",
    数学: "math",
    语文: "chinese",
  };
  const subj = subjectMap[subjectName];
  if (!subj || !topicTag.trim()) return null;

  const exact = await prisma.knowledgeTag.findFirst({
    where: { subject: subj, isSystem: true, name: topicTag.trim() },
    select: { id: true },
  });
  if (exact) return exact.id;

  const keywords = topicTag
    .split(/[\s、，,/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  for (const kw of keywords) {
    const partial = await prisma.knowledgeTag.findFirst({
      where: { subject: subj, isSystem: true, name: { contains: kw } },
      select: { id: true },
    });
    if (partial) return partial.id;
  }
  return null;
}

export async function confirmBatchImport(
  batchId: string,
  selectedIndices?: number[],
): Promise<{ importedCount: number; skippedDuplicates: number }> {
  const batch = await prisma.pdfImportBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new Error("导入批次不存在");
  if (!batch.candidatesJson) throw new Error("该批次暂无可导入的错题候选");

  const candidates = z.array(pdfMistakeCandidateSchema).parse(JSON.parse(batch.candidatesJson));
  const indices = selectedIndices
    ? selectedIndices.filter((i) => i >= 0 && i < candidates.length)
    : candidates.map((_, i) => i);

  const subject = await prisma.subject.upsert({
    where: { name_userId: { name: batch.subject, userId: batch.userId } },
    update: {},
    create: { name: batch.subject, userId: batch.userId },
  });

  let importedCount = 0;
  let skippedDuplicates = 0;

  for (const idx of indices) {
    const c = candidates[idx];
    const itemKey = `${batch.fileHash}:p${c.pdfPage}:i${idx}`;
    const existing = await prisma.errorItem.findFirst({
      where: { userId: batch.userId, sourcePdfHash: itemKey },
      select: { id: true },
    });
    if (existing) {
      skippedDuplicates++;
      continue;
    }

    const fullQuestionText =
      c.options.length > 0 ? `${c.stem}\n${c.options.join("\n")}` : c.stem;
    const tagId = await matchKnowledgeTagId(batch.subject, c.topicTag);

    await prisma.errorItem.create({
      data: {
        userId: batch.userId,
        subjectId: subject.id,
        originalImageUrl: c.originalImageUrl || "",
        cleanImageUrl: c.cleanImageUrl || null,
        questionText: fullQuestionText,
        answerText: c.answer,
        teacherAnswer: c.answer,
        wrongAnswerText: c.originalAnswer || "",
        analysis: c.analysis,
        mistakeAnalysis: c.errorPattern,
        mistakeStatus: c.originalAnswer ? "wrong_attempt" : "unknown",
        source: `${batch.fileName}${c.questionNo ? ` · ${c.questionNo}` : ""}`,
        textbook: batch.unit || batch.subject,
        unit: batch.unit || batch.subject,
        topicTag: c.topicTag,
        errorPattern: c.errorPattern,
        weekendStage: 0,
        nextWeekendAt: new Date(),
        sourcePdfHash: itemKey,
        sourcePage: c.pdfPage,
        batchId: batch.id,
        masteryLevel: 0,
        ...(tagId ? { tags: { connect: [{ id: tagId }] } } : {}),
      },
    });
    importedCount++;
  }

  await prisma.pdfImportBatch.update({
    where: { id: batch.id },
    data: { status: "imported" },
  });

  return { importedCount, skippedDuplicates };
}

export function computeFileHash(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 24);
}
