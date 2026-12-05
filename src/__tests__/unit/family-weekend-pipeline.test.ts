import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { buildWeekendPaperDocx } from "@/lib/family-docx";
import { cropAndCleanDiagram, inferSubjectAndUnit } from "@/lib/family-pdf";
import { nextWeekendTransition, splitQuestionStemAndOptions } from "@/lib/family-weekend";

describe("family-weekend-pipeline", () => {
  it("infers subject and unit for all 10 real scan filenames", () => {
    expect(inferSubjectAndUnit("3.透镜.pdf")).toEqual({ subject: "物理", unit: "第3章 光的折射与透镜" });
    expect(inferSubjectAndUnit("光2.1.pdf")).toEqual({ subject: "物理", unit: "第2章 光现象" });
    expect(inferSubjectAndUnit("物理 声现象.pdf")).toEqual({ subject: "物理", unit: "第1章 声现象" });
    expect(inferSubjectAndUnit("物理小练习.pdf")).toEqual({ subject: "物理", unit: "物理小练习综合" });
    expect(inferSubjectAndUnit("物理 4.pdf")).toEqual({ subject: "物理", unit: "第4章 物态变化/综合" });
    expect(inferSubjectAndUnit("8A unit1.pdf")).toEqual({ subject: "英语", unit: "8A Unit 1" });
    expect(inferSubjectAndUnit("8A UNIT2.pdf")).toEqual({ subject: "英语", unit: "8A Unit 2" });
    expect(inferSubjectAndUnit("8A unit3.pdf")).toEqual({ subject: "英语", unit: "8A Unit 3" });
    expect(inferSubjectAndUnit("8A unit4.pdf")).toEqual({ subject: "英语", unit: "8A Unit 4" });
    expect(inferSubjectAndUnit("英语 8A.pdf")).toEqual({ subject: "英语", unit: "8A 综合练习" });
  });

  it("removes red and blue pen marks while keeping black lines", async () => {
    const w = 100;
    const h = 100;
    const raw = Buffer.alloc(w * h * 3, 255);
    // Draw a black pixel at (50,50), red pixel at (20,20), blue pixel at (80,80)
    const setPx = (x: number, y: number, r: number, g: number, b: number) => {
      const idx = (y * w + x) * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    };
    setPx(50, 50, 15, 15, 15);
    setPx(20, 20, 220, 25, 25);
    setPx(80, 80, 20, 40, 230);

    const png = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    const res = await cropAndCleanDiagram(png, [0, 0, 1000, 1000]);
    expect(res).not.toBeNull();

    const cleanBuf = Buffer.from(res!.cleanDataUrl.split(",")[1], "base64");
    const { data } = await sharp(cleanBuf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const getPx = (x: number, y: number) => {
      const idx = (y * w + x) * 3;
      return [data[idx], data[idx + 1], data[idx + 2]];
    };
    expect(getPx(20, 20)).toEqual([255, 255, 255]); // red erased
    expect(getPx(80, 80)).toEqual([255, 255, 255]); // blue erased
    expect(getPx(50, 50)[0]).toBeLessThan(30); // black preserved
  });

  it("builds a valid A4 docx buffer with student and answer sections", async () => {
    const buf = await buildWeekendPaperDocx({
      title: "周末错题精练小卷（第1期 · 英语 + 物理）",
      targetMinutes: 30,
      totalCount: 2,
      items: [
        {
          num: 1,
          kind: "原题",
          subject: "英语",
          unit: "8A Unit 1",
          topicTag: "固定搭配",
          errorItemId: "e1",
          stem: "True friends can ______ each other.",
          options: ["A. patient to", "B. be patient with", "C. patient with", "D. be patient to"],
          diagram: null,
          answer: "B",
          sourceInfo: "8A Unit 1",
          analysis: "be patient with sb.",
        },
        {
          num: 2,
          kind: "变式",
          subject: "物理",
          unit: "第3章 透镜",
          topicTag: "凸透镜成像",
          errorItemId: "e2",
          stem: "已知 f=15cm，u=25cm 时成倒立、______ 的实像。",
          options: [],
          diagram: null,
          answer: "放大",
          sourceInfo: "变式训练",
          analysis: "f < u < 2f 成倒立放大实像。",
        },
      ],
    });
    expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(buf.length).toBeGreaterThan(3000);
  });

  it("transitions weekend stages deterministically and splits options", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(nextWeekendTransition(0, "correct", now).weekendStage).toBe(1);
    expect(nextWeekendTransition(2, "correct", now).weekendStage).toBe(3);
    expect(nextWeekendTransition(2, "correct", now).nextWeekendAt).toBeNull();
    expect(nextWeekendTransition(2, "hint", now).weekendStage).toBe(1);
    expect(nextWeekendTransition(2, "wrong", now).weekendStage).toBe(0);

    const parsed = splitQuestionStemAndOptions("Question?\nA. One\nB. Two");
    expect(parsed.stem).toBe("Question?");
    expect(parsed.options).toEqual(["A. One", "B. Two"]);
  });
});
