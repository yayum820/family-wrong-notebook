"use client";

import { useState } from "react";
import { Camera, Check, CheckCircle2, Eye, EyeOff, HelpCircle, Sparkles, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { compressImage } from "@/lib/image-utils";

export type GradingPaperItem = {
  num: number;
  kind: "原题" | "变式";
  subject: string;
  unit: string;
  topicTag: string;
  stem: string;
  options: string[];
  answer: string;
  analysis?: string;
  grade?: "correct" | "hint" | "wrong" | null;
  note?: string | null;
};

type GradeOutcome = {
  num: number;
  topicTag: string;
  grade: "correct" | "hint" | "wrong";
  nextStage: number;
  nextStageLabel: string;
  nextPlan: string;
};

export function FamilyGradingDrawer({
  paperId,
  paperTitle,
  items,
  modelReady,
  onClose,
  onSubmitted,
  onNotice,
}: {
  paperId: string;
  paperTitle: string;
  items: GradingPaperItem[];
  modelReady: boolean;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [mode, setMode] = useState<"manual" | "photo">("manual");
  const [grades, setGrades] = useState<Record<string, "correct" | "hint" | "wrong">>(() => {
    const init: Record<string, "correct" | "hint" | "wrong"> = {};
    for (const it of items) init[String(it.num)] = it.grade || "correct";
    return init;
  });
  const [notes, setNotes] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const it of items) if (it.note) init[String(it.num)] = it.note;
    return init;
  });
  const [showAnswers, setShowAnswers] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [aiGrading, setAiGrading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [outcomes, setOutcomes] = useState<GradeOutcome[] | null>(null);

  const correctCnt = Object.values(grades).filter((v) => v === "correct").length;
  const hintCnt = Object.values(grades).filter((v) => v === "hint").length;
  const wrongCnt = Object.values(grades).filter((v) => v === "wrong").length;

  async function handlePhotoFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files).slice(0, 3);
    const compressed = await Promise.all(list.map((f) => compressImage(f, 1.5, 2000, 0.85)));
    setPhotos((prev) => [...prev, ...compressed].slice(0, 3));
  }

  async function handleAutoGradePhoto() {
    if (photos.length === 0) return;
    setAiGrading(true);
    onNotice("");
    try {
      const res = await fetch("/api/family/weekend-papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "auto-grade-photo",
          paperId,
          images: photos,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "拍照识别批改失败");
      const nextGrades = { ...grades };
      const nextNotes = { ...notes };
      for (const r of data.results || []) {
        nextGrades[String(r.num)] = r.grade;
        const combined = [r.studentAnswer ? `作答:${r.studentAnswer}` : "", r.note || ""]
          .filter(Boolean)
          .join(" · ");
        if (combined) nextNotes[String(r.num)] = combined;
      }
      setGrades(nextGrades);
      setNotes(nextNotes);
      setMode("manual");
      onNotice(data.message);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "拍照识别失败");
    } finally {
      setAiGrading(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    onNotice("");
    try {
      const res = await fetch("/api/family/weekend-papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade",
          paperId,
          grades,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "提交批改失败");
      setOutcomes(data.outcomes || []);
      onNotice(data.message);
      await onSubmitted();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "提交批改失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/30 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200/70 pb-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            批改与反馈 · {paperTitle}
          </h3>
          <p className="text-xs text-slate-600">
            勾选每题结果并提交后，系统自动推进错题掌握度并决定下周出题策略
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
          aria-label="收起批改面板"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode("manual")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              mode === "manual"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            10 秒手动快选（只需改错题）
          </button>
          <button
            type="button"
            onClick={() => setMode("photo")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              mode === "photo"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            拍照上传纸卷 AI 批改
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800">
            独立对 {correctCnt}
          </span>
          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800">
            提示对 {hintCnt}
          </span>
          <span className="rounded-full bg-rose-100 px-2.5 py-1 font-medium text-rose-800">
            仍错 {wrongCnt}
          </span>
          <button
            type="button"
            onClick={() => setShowAnswers((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
          >
            {showAnswers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showAnswers ? "隐藏参考答案" : "对照参考答案"}
          </button>
        </div>
      </div>

      {/* Photo Auto-Grade Box */}
      {mode === "photo" && (
        <div className="mt-4 space-y-3 rounded-xl border border-dashed border-emerald-300 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-800">
                拍摄孩子做完的纸质小卷（最多 3 张）
              </p>
              <p className="text-xs text-slate-500">
                AI 会逐题比对标准答案，自动预填下方 1–{items.length} 题的结果，你核对一遍再提交即可
              </p>
            </div>
            <label className="cursor-pointer rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100">
              选择照片
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={photos.length >= 3}
                onChange={(e) => {
                  void handlePhotoFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {photos.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              {photos.map((src, idx) => (
                <div key={idx} className="relative">
                  <img
                    src={src}
                    alt={`作答照片 ${idx + 1}`}
                    className="h-24 w-20 rounded-lg border object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-2 -right-2 rounded-full bg-slate-900 p-0.5 text-white"
                    aria-label="移除照片"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <Button
                disabled={aiGrading || !modelReady}
                onClick={handleAutoGradePhoto}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700"
              >
                <Sparkles className="h-4 w-4" />
                {aiGrading ? "AI 识别批改中…" : "AI 识别批改并预填"}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Question Cards List */}
      <div className="mt-4 space-y-2.5">
        {items.map((it) => {
          const val = grades[String(it.num)] || "correct";
          return (
            <div
              key={it.num}
              className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-2xs"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 font-bold text-white">
                      {it.num}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                      {it.kind}
                    </span>
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                      {it.subject} · {it.topicTag}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800 line-clamp-2">{it.stem}</p>
                  {showAnswers && (
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                      <span className="font-semibold text-emerald-700">参考答案：</span>
                      {it.answer}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGrades((prev) => ({ ...prev, [String(it.num)]: "correct" }))}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      val === "correct"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    独立做对
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrades((prev) => ({ ...prev, [String(it.num)]: "hint" }))}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      val === "hint"
                        ? "bg-amber-500 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    提示后对
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrades((prev) => ({ ...prev, [String(it.num)]: "wrong" }))}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      val === "wrong"
                        ? "bg-rose-600 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    仍做错
                  </button>
                </div>
              </div>

              {(val !== "correct" || notes[String(it.num)]) && (
                <div className="mt-2">
                  <Input
                    value={notes[String(it.num)] || ""}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [String(it.num)]: e.target.value }))
                    }
                    placeholder="可选备注：例如“单位没换算”或“介词混淆”"
                    className="h-8 bg-slate-50 text-xs"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Submit Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-emerald-200/70 pt-3">
        <button
          type="button"
          className="text-xs text-slate-600 underline hover:text-slate-900"
          onClick={() => {
            const reset: Record<string, "correct" | "hint" | "wrong"> = {};
            for (const it of items) reset[String(it.num)] = "correct";
            setGrades(reset);
          }}
        >
          全部重置为「独立做对」
        </button>
        <Button
          disabled={submitting}
          onClick={handleSubmit}
          className="gap-2 bg-emerald-600 px-5 hover:bg-emerald-700"
        >
          <CheckCircle2 className="h-4 w-4" />
          {submitting ? "正在更新复习池…" : "确认提交反馈，自动更新下周复习池"}
        </Button>
      </div>

      {/* Post-Submit Outcomes Receipt */}
      {outcomes && outcomes.length > 0 && (
        <div className="mt-4 rounded-xl border border-emerald-300 bg-white p-3.5">
          <h4 className="text-sm font-bold text-emerald-800">
            反馈已生效 · 每题下周安排
          </h4>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {outcomes.map((o) => (
              <div
                key={o.num}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
              >
                <span className="truncate font-medium text-slate-800">
                  {o.num}. {o.topicTag}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-medium ${
                    o.nextStage >= 2
                      ? "bg-emerald-100 text-emerald-800"
                      : o.nextStage === 1
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {o.nextStageLabel} · {o.nextPlan}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
