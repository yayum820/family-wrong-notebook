#!/usr/bin/env node
/**
 * Container-safe batch ingestion script for scanned PDFs.
 * Runs inside `family-wrong-notebook` container (uses /app/node_modules, /app/config/app-config.json, pdftoppm, sharp, @prisma/client).
 */
const { execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const { promisify } = require("util");
const sharp = require("sharp");
const { PrismaClient } = require("@prisma/client");

const execFileAsync = promisify(execFile);
const prisma = new PrismaClient();

function inferSubjectAndUnit(fileName) {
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
  return { subject: "其他", unit: clean || "其他" };
}

async function renderPdfPages(pdfPath) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "fwn-ingest-"));
  try {
    const prefix = path.join(dir, "page");
    await execFileAsync("pdftoppm", ["-png", "-r", "100", pdfPath, prefix], {
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const files = (await fsp.readdir(dir))
      .filter((f) => /^page-\d+\.png$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return await Promise.all(files.map((f) => fsp.readFile(path.join(dir, f))));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function cropAndClean(pagePng, bbox) {
  const meta = await sharp(pagePng).metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (!w || !h) return null;

  const ymin = Math.max(0, Math.min(990, Math.min(bbox[0], bbox[2])));
  const ymax = Math.max(ymin + 10, Math.min(1000, Math.max(bbox[0], bbox[2])));
  const xmin = Math.max(0, Math.min(990, Math.min(bbox[1], bbox[3])));
  const xmax = Math.max(xmin + 10, Math.min(1000, Math.max(bbox[1], bbox[3])));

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

  const { data, info } = await sharp(cropped).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 3) {
    const r = out[i], g = out[i + 1], b = out[i + 2];
    const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const isRed = chroma > 16 && r > g + 12 && r > b + 10;
    const isBlue = chroma > 16 && b > r + 12 && b >= g - 10;
    const isBg = minC > 215 && chroma < 20;
    if (isRed || isBlue || isBg) {
      out[i] = 255; out[i + 1] = 255; out[i + 2] = 255;
    } else if ((r + g + b) / 3 < 145) {
      out[i] = Math.max(0, Math.round(r * 0.78));
      out[i + 1] = Math.max(0, Math.round(g * 0.78));
      out[i + 2] = Math.max(0, Math.round(b * 0.78));
    }
  }
  const cleanPng = await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return {
    originalDataUrl,
    cleanDataUrl: `data:image/png;base64,${cleanPng.toString("base64")}`,
  };
}

function sanitize(text) {
  return String(text || "")
    .replace(/wrongAnswerText|questionText|sourceImageCount|hasCurrentAnswerImage|practiceQuestion|referenceSource/g, "")
    .replace(/粗心|马虎/g, "审题或细节失误")
    .trim();
}

async function extractPage(cfg, pagePng, info) {
  const jpegBuf = await sharp(pagePng)
    .resize({ width: 1600, height: 2200, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();
  const dataUrl = `data:image/jpeg;base64,${jpegBuf.toString("base64")}`;

  const systemPrompt = [
    "你是严谨的初中错题整理专家（严禁超纲）。请逐题视觉检查这张试卷/作业扫描页，只提取真正做错或订正过的错题。",
    "1. 红/蓝笔叉、圈、明确订正为错题证据；大红勾、单纯荧光笔/划线课堂笔记不是错题。",
    "2. 若某题有明显可见的学生手写作答且独立求解确定写错（即使漏批），也可提取并标 evidenceStatus='复核发现'。",
    "3. stem 必须完整干净，去除学生手写答案和批改痕迹；选择题把选项放入 options 数组（如 ['A. ...', 'B. ...']）。",
    "4. 禁止猜测“粗心/马虎”，errorPattern 只描述可观察的具体知识或审题错误。",
    "5. 若题干自带物理光路图、实验装置图、坐标系图像等解题必需图片，设 hasDiagram=true，并给出紧密框住配图本身的归一化坐标 diagramBbox=[ymin,xmin,ymax,xmax]（0-1000，避开括号手写答案）。纯文字题 hasDiagram=false，diagramBbox=null。",
    '返回严格 JSON：{"paperPage":"纸面页码或标题","mistakes":[{"questionNo":"题号","stem":"完整干净题干","options":[],"originalAnswer":"可见原答或null","correction":"纸面订正或null","answer":"正确答案","topicTag":"简明知识点标签(4-15字)","errorPattern":"可观察错因","analysis":"简明解析与一句话避坑提醒","evidenceStatus":"批改错题|复核发现","confidence":"high|medium","hasDiagram":false,"diagramBbox":null}]}。若本页无错题，返回 {"paperPage":"","mistakes":[]}。',
  ].join("\n");

  const isDeepSeek = /deepseek/i.test(cfg.model) || /deepseek\.com/i.test(cfg.baseUrl);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(120000),
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: isDeepSeek ? 24576 : 8192,
          ...(isDeepSeek ? { reasoning_effort: "low" } : {}),
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: `文件名：${info.fileName}，学科：${info.subject}，单元：${info.unit}，PDF 第 ${info.pageNumber} 页。` },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const raw = data.choices?.[0]?.message?.content || "";
      const finish = data.choices?.[0]?.finish_reason || "";
      const reasoning = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
      const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const parsed = JSON.parse(cleaned);
      const list = Array.isArray(parsed.mistakes) ? parsed.mistakes : [];
      console.log(`  [PAGE] ${info.fileName} p.${info.pageNumber} -> ${list.length} mistakes (finish=${finish}, reasoning=${reasoning})`);
      const out = [];
      for (const m of list) {
        if (!m.stem || !m.answer) continue;
        let origImg = "";
        let cleanImg = null;
        if (m.hasDiagram && Array.isArray(m.diagramBbox) && m.diagramBbox.length === 4) {
          const cropped = await cropAndClean(pagePng, m.diagramBbox.map(Number)).catch(() => null);
          if (cropped) {
            origImg = cropped.originalDataUrl;
            cleanImg = cropped.cleanDataUrl;
          }
        }
        out.push({
          pdfPage: info.pageNumber,
          paperPage: String(parsed.paperPage || ""),
          questionNo: String(m.questionNo || ""),
          stem: sanitize(m.stem),
          options: Array.isArray(m.options) ? m.options.map(sanitize) : [],
          originalAnswer: m.originalAnswer ? sanitize(m.originalAnswer) : null,
          correction: m.correction ? sanitize(m.correction) : null,
          answer: sanitize(m.answer),
          topicTag: sanitize(m.topicTag || info.unit).slice(0, 60),
          errorPattern: sanitize(m.errorPattern || ""),
          analysis: sanitize(m.analysis || ""),
          hasDiagram: Boolean(cleanImg),
          originalImageUrl: origImg,
          cleanImageUrl: cleanImg,
        });
      }
      return out;
    } catch (e) {
      if (attempt === 1) {
        console.error(`  [WARN] ${info.fileName} p.${info.pageNumber} failed:`, e.message);
        return [];
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return [];
}

async function runPool(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function main() {
  const dir = process.argv[2];
  const userId = process.argv[3];
  if (!dir || !userId) {
    console.error("Usage: node ingest-local-pdfs.js <pdf_dir> <userId>");
    process.exit(1);
  }
  const appCfg = JSON.parse(fs.readFileSync("/app/config/app-config.json", "utf8"));
  const inst = appCfg.openai.instances.find((i) => i.id === appCfg.openai.activeInstanceId);
  if (!inst) throw new Error("No active OpenAI config");

  const pdfFiles = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  console.log(`Found ${pdfFiles.length} PDFs in ${dir}`);

  const subjectKeyMap = { 英语: "english", 物理: "physics", 数学: "math", 语文: "chinese" };

  for (const fileName of pdfFiles) {
    const fullPath = path.join(dir, fileName);
    const buf = fs.readFileSync(fullPath);
    const fileHash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 24);
    const { subject, unit } = inferSubjectAndUnit(fileName);

    const existingBatch = await prisma.pdfImportBatch.findFirst({
      where: { userId, fileHash, status: "imported" },
    });
    if (existingBatch) {
      console.log(`[SKIP] ${fileName} already imported (${existingBatch.extractedCount} items)`);
      continue;
    }

    const pages = await renderPdfPages(fullPath);
    console.log(`[START] ${fileName} -> ${subject} / ${unit} (${pages.length} pages)`);

    const batch = await prisma.pdfImportBatch.create({
      data: { userId, fileName, fileHash, subject, unit, pageCount: pages.length, status: "processing" },
    });

    const pageResults = await runPool(pages, 6, (pagePng, i) =>
      extractPage(inst, pagePng, { fileName, subject, unit, pageNumber: i + 1 }),
    );
    const candidates = pageResults.flat();

    const subjRow = await prisma.subject.upsert({
      where: { name_userId: { name: subject, userId } },
      update: {},
      create: { name: subject, userId },
    });

    let imported = 0;
    let diagrams = 0;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const itemKey = `${fileHash}:p${c.pdfPage}:i${i}`;
      const dup = await prisma.errorItem.findFirst({ where: { userId, sourcePdfHash: itemKey }, select: { id: true } });
      if (dup) continue;

      const fullQuestion = c.options.length > 0 ? `${c.stem}\n${c.options.join("\n")}` : c.stem;
      const sysSubj = subjectKeyMap[subject];
      let tagId = null;
      if (sysSubj && c.topicTag) {
        const t = await prisma.knowledgeTag.findFirst({
          where: { subject: sysSubj, isSystem: true, name: { contains: c.topicTag.slice(0, 4) } },
          select: { id: true },
        });
        if (t) tagId = t.id;
      }

      await prisma.errorItem.create({
        data: {
          userId,
          subjectId: subjRow.id,
          originalImageUrl: c.originalImageUrl || "",
          cleanImageUrl: c.cleanImageUrl || null,
          questionText: fullQuestion,
          answerText: c.answer,
          teacherAnswer: c.answer,
          wrongAnswerText: c.originalAnswer || "",
          analysis: c.analysis,
          mistakeAnalysis: c.errorPattern,
          mistakeStatus: c.originalAnswer ? "wrong_attempt" : "unknown",
          source: `${fileName}${c.questionNo ? ` · ${c.questionNo}` : ""}`,
          textbook: unit,
          unit,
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
      imported++;
      if (c.cleanImageUrl) diagrams++;
    }

    await prisma.pdfImportBatch.update({
      where: { id: batch.id },
      data: {
        status: "imported",
        processedPages: pages.length,
        extractedCount: candidates.length,
      },
    });
    console.log(`[DONE] ${fileName}: imported=${imported}, diagrams=${diagrams}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
