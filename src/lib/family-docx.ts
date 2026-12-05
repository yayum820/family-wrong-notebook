import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import sharp from "sharp";
import type { WeekendPaperItem } from "@/lib/family-weekend";

const FONT_CONFIG = {
  ascii: "Times New Roman",
  hAnsi: "Times New Roman",
  eastAsia: "Songti SC",
  cs: "Times New Roman",
};

function makeRun(text: string, opts?: { bold?: boolean; sizeHalfPt?: number; color?: string }) {
  return new TextRun({
    text,
    bold: opts?.bold,
    size: opts?.sizeHalfPt ?? 22,
    color: opts?.color,
    font: FONT_CONFIG,
  });
}

function makePara(
  runs: TextRun[],
  opts?: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
    leftIndent?: number;
    keepNext?: boolean;
    pageBreakBefore?: boolean;
    bottomBorderColor?: string;
  },
) {
  return new Paragraph({
    alignment: opts?.align ?? AlignmentType.LEFT,
    spacing: {
      before: opts?.spaceBefore ?? 0,
      after: opts?.spaceAfter ?? 80,
      line: 290,
    },
    indent: opts?.leftIndent ? { left: opts.leftIndent } : undefined,
    keepNext: opts?.keepNext,
    pageBreakBefore: opts?.pageBreakBefore,
    border: opts?.bottomBorderColor
      ? {
          bottom: {
            style: BorderStyle.SINGLE,
            size: 6,
            space: 4,
            color: opts.bottomBorderColor,
          },
        }
      : undefined,
    children: runs,
  });
}

async function decodeImageRun(dataUrl: string, maxWidthPx = 460): Promise<ImageRun | null> {
  const match = dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  if (!match) return null;
  const buf = Buffer.from(match[2], "base64");
  const pngBuf = await sharp(buf).png().toBuffer();
  const meta = await sharp(pngBuf).metadata();
  const rawW = meta.width || 400;
  const rawH = meta.height || 200;
  const targetW = Math.min(maxWidthPx, Math.max(180, rawW));
  const targetH = Math.max(60, Math.round((rawH * targetW) / rawW));
  return new ImageRun({
    data: pngBuf,
    transformation: { width: targetW, height: targetH },
    type: "png",
  });
}

export async function buildWeekendPaperDocx(paper: {
  title: string;
  targetMinutes: number;
  totalCount: number;
  items: WeekendPaperItem[];
}): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  // Title & Header
  children.push(
    makePara([makeRun(paper.title, { bold: true, sizeHalfPt: 31 })], {
      align: AlignmentType.CENTER,
      spaceAfter: 60,
    }),
  );
  children.push(
    makePara(
      [
        makeRun(
          `适用：初二上  |  题量：${paper.totalCount}题（原题+变式）  |  建议用时：≤${paper.targetMinutes}分钟`,
          { sizeHalfPt: 19, color: "444444" },
        ),
      ],
      { align: AlignmentType.CENTER, spaceAfter: 100 },
    ),
  );
  children.push(
    makePara(
      [makeRun("姓名：______________      日期：______________      实际用时：________ 分钟", { sizeHalfPt: 21 })],
      { align: AlignmentType.CENTER, spaceAfter: 160, bottomBorderColor: "666666" },
    ),
  );

  // Group items by subject while preserving order
  let currentSubject = "";
  for (const item of paper.items) {
    if (item.subject !== currentSubject) {
      currentSubject = item.subject;
      const subjCount = paper.items.filter((i) => i.subject === currentSubject).length;
      children.push(
        makePara(
          [makeRun(`${currentSubject}部分（共 ${subjCount} 题）`, { bold: true, sizeHalfPt: 24 })],
          { spaceBefore: 120, spaceAfter: 80, keepNext: true, bottomBorderColor: "BBBBBB" },
        ),
      );
    }

    const lines = (item.stem || "").split("\n");
    for (let idx = 0; idx < lines.length; idx++) {
      const hasMore = idx < lines.length - 1 || Boolean(item.diagram) || item.options.length > 0;
      const runs: TextRun[] = [];
      if (idx === 0) {
        runs.push(makeRun(`${item.num}. [${item.kind}] `, { bold: true, sizeHalfPt: 22 }));
      }
      runs.push(makeRun(lines[idx], { sizeHalfPt: 22 }));
      children.push(
        makePara(runs, {
          spaceBefore: idx === 0 ? 80 : 0,
          spaceAfter: 40,
          leftIndent: idx === 0 ? 0 : 320,
          keepNext: hasMore,
        }),
      );
    }

    if (item.diagram) {
      const imgRun = await decodeImageRun(item.diagram, 440).catch(() => null);
      if (imgRun) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 60 },
            keepNext: item.options.length > 0,
            children: [imgRun],
          }),
        );
      }
    }

    if (item.options.length > 0) {
      if (item.options.length === 4 && item.options.every((o) => o.length <= 26)) {
        const pairs = [
          [item.options[0], item.options[1]],
          [item.options[2], item.options[3]],
        ];
        for (const [leftOpt, rightOpt] of pairs) {
          children.push(
            makePara([makeRun(`${leftOpt.padEnd(30, " ")}${rightOpt}`, { sizeHalfPt: 21 })], {
              leftIndent: 320,
              spaceAfter: 30,
              keepNext: true,
            }),
          );
        }
      } else {
        for (const opt of item.options) {
          children.push(
            makePara([makeRun(opt, { sizeHalfPt: 21 })], {
              leftIndent: 320,
              spaceAfter: 30,
              keepNext: true,
            }),
          );
        }
      }
    }
  }

  // Forced page break -> Answer & Analysis Key
  children.push(
    makePara([makeRun(`${paper.title} — 参考答案与解析`, { bold: true, sizeHalfPt: 29 })], {
      align: AlignmentType.CENTER,
      spaceAfter: 60,
      pageBreakBefore: true,
    }),
  );
  children.push(
    makePara([makeRun("（家长批改 & 孩子订正用页 · 做完后可在网页端 10 秒勾选回流）", { sizeHalfPt: 19, color: "555555" })], {
      align: AlignmentType.CENTER,
      spaceAfter: 120,
    }),
  );

  // Quick grading checklist table
  const headerCells = [
    new TableCell({
      children: [makePara([makeRun("题号", { bold: true, sizeHalfPt: 19 })], { align: AlignmentType.CENTER, spaceAfter: 20 })],
    }),
    ...paper.items.map(
      (it) =>
        new TableCell({
          children: [makePara([makeRun(String(it.num), { bold: true, sizeHalfPt: 19 })], { align: AlignmentType.CENTER, spaceAfter: 20 })],
        }),
    ),
  ];
  const markCells = [
    new TableCell({
      children: [makePara([makeRun("批改", { bold: true, sizeHalfPt: 18 })], { align: AlignmentType.CENTER, spaceAfter: 20 })],
    }),
    ...paper.items.map(
      () =>
        new TableCell({
          children: [
            makePara([makeRun("□对", { sizeHalfPt: 17 })], { align: AlignmentType.CENTER, spaceAfter: 0 }),
            makePara([makeRun("□提", { sizeHalfPt: 17 })], { align: AlignmentType.CENTER, spaceAfter: 0 }),
            makePara([makeRun("□错", { sizeHalfPt: 17 })], { align: AlignmentType.CENTER, spaceAfter: 0 }),
          ],
        }),
    ),
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ children: headerCells }), new TableRow({ children: markCells })],
    }),
  );

  children.push(
    makePara(
      [makeRun("说明：□对 = 独立做对   □提 = 看提示后做对   □错 = 仍错", { sizeHalfPt: 18, color: "555555" })],
      { spaceBefore: 60, spaceAfter: 140 },
    ),
  );

  for (const item of paper.items) {
    children.push(
      makePara(
        [makeRun(`${item.num}. [${item.kind} · ${item.topicTag}]  参考答案：${item.answer}`, { bold: true, sizeHalfPt: 21 })],
        { spaceBefore: 80, spaceAfter: 20, keepNext: true },
      ),
    );
    children.push(
      makePara([makeRun(`来源：${item.sourceInfo}`, { sizeHalfPt: 19, color: "444444" })], {
        leftIndent: 260,
        spaceAfter: 20,
        keepNext: true,
      }),
    );
    for (const line of (item.analysis || "").split("\n")) {
      if (!line.trim()) continue;
      children.push(
        makePara([makeRun(line, { sizeHalfPt: 20 })], {
          leftIndent: 260,
          spaceAfter: 30,
        }),
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 850, bottom: 850, left: 964, right: 964 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
