"use client";

import { useState } from "react";
import { CheckSquare, FileUp, ImagePlus, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type PdfCandidate = {
  pdfPage: number;
  questionNo: string;
  stem: string;
  options: string[];
  originalAnswer: string | null;
  answer: string;
  topicTag: string;
  errorPattern: string;
  evidenceStatus: string;
  confidence: string;
  hasDiagram: boolean;
  cleanImageUrl?: string | null;
};

export type PdfBatch = {
  id: string;
  fileName: string;
  subject: string;
  unit?: string;
  pageCount: number;
  processedPages: number;
  extractedCount: number;
  status: string;
  errorMessage?: string;
  createdAt: string;
  candidates?: PdfCandidate[];
};

export function FamilyPdfTab({
  childId,
  admin,
  modelReady,
  batches,
  onRefreshBatches,
  onReloadItems,
  onManualCapture,
  onNotice,
}: {
  childId: string;
  admin: boolean;
  modelReady: boolean;
  batches: PdfBatch[];
  onRefreshBatches: () => Promise<void>;
  onReloadItems: () => Promise<void>;
  onManualCapture: () => void;
  onNotice: (msg: string) => void;
}) {
  const [pdfSubject, setPdfSubject] = useState("");
  const [pdfUnit, setPdfUnit] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [reviewBatchId, setReviewBatchId] = useState<string | null>(null);
  const [checkedIndices, setCheckedIndices] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);

  const activeReviewBatch =
    batches.find((b) => b.id === reviewBatchId && b.status === "review" && b.candidates?.length) ||
    batches.find((b) => b.status === "review" && b.candidates?.length) ||
    null;

  async function uploadPdf(file: File | undefined) {
    if (!file || !childId) return;
    setUploading(true);
    onNotice("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("userId", childId);
      if (pdfSubject.trim()) fd.append("subject", pdfSubject.trim());
      if (pdfUnit.trim()) fd.append("unit", pdfUnit.trim());

      const res = await fetch("/api/family/pdf-import", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "上传失败");
      onNotice(data.message);
      setReviewBatchId(null);
      await onRefreshBatches();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function confirmImport(batch: PdfBatch) {
    const indices =
      reviewBatchId === batch.id
        ? checkedIndices
        : (batch.candidates || []).map((_, idx) => idx);
    if (indices.length === 0) return;
    setConfirming(true);
    onNotice("");
    try {
      const res = await fetch("/api/family/pdf-import/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: batch.id, selectedIndices: indices }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "确认入库失败");
      onNotice(data.message);
      setReviewBatchId(null);
      await Promise.all([onRefreshBatches(), onReloadItems()]);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "确认入库失败");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Upload Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">上传整份扫描 PDF，自动挑错题并去批注</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              AI 自动拆页识别红/蓝笔错题、去除物理配图上的红蓝笔迹、匹配知识点标签（单份上限 24MB）
            </p>
          </div>
          {admin && (
            <Button variant="outline" size="sm" onClick={onManualCapture} className="gap-1.5">
              <ImagePlus className="h-4 w-4" />
              单题拍照/框选录入
            </Button>
          )}
        </div>

        {admin ? (
          <div className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="学科（留空则根据文件名自动识别，如 英语/物理）"
                value={pdfSubject}
                onChange={(e) => setPdfSubject(e.target.value)}
                className="bg-slate-50 text-sm"
              />
              <Input
                placeholder="单元/章节（留空自动识别，如 8A Unit 1）"
                value={pdfUnit}
                onChange={(e) => setPdfUnit(e.target.value)}
                className="bg-slate-50 text-sm"
              />
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void uploadPdf(e.dataTransfer.files?.[0]);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-7 text-center transition ${
                dragging
                  ? "border-emerald-500 bg-emerald-50/70"
                  : "border-slate-300 bg-slate-50/60 hover:border-emerald-400 hover:bg-emerald-50/30"
              }`}
            >
              <FileUp className="h-8 w-8 text-emerald-600" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                {uploading ? "正在上传 PDF…" : "点击选择或拖拽扫描 PDF 文件到这里"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {!modelReady
                  ? "提示：请先在右上角「设置」中配置在线模型"
                  : "上传后自动后台逐页处理，无需停留等待"}
              </p>
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                disabled={uploading || !modelReady}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void uploadPdf(f);
                }}
              />
            </label>
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            当前为孩子账号，请由家长账号上传扫描 PDF。
          </p>
        )}
      </section>

      {/* Active Review Queue */}
      {admin && activeReviewBatch && activeReviewBatch.candidates && (
        <section className="space-y-3 rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Sparkles className="h-4 w-4 text-blue-600" />
                待确认入库：{activeReviewBatch.fileName}
              </h3>
              <p className="text-xs text-slate-600">
                共识别出 {activeReviewBatch.candidates.length} 道错题，取消勾选误判题后点击确认即可入库
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const total = activeReviewBatch.candidates!.length;
                  const current =
                    reviewBatchId === activeReviewBatch.id
                      ? checkedIndices
                      : activeReviewBatch.candidates!.map((_, idx) => idx);
                  setReviewBatchId(activeReviewBatch.id);
                  setCheckedIndices(
                    current.length === total ? [] : activeReviewBatch.candidates!.map((_, idx) => idx),
                  );
                }}
              >
                全选 / 全不选
              </Button>
              <Button
                size="sm"
                disabled={confirming}
                onClick={() => confirmImport(activeReviewBatch)}
                className="gap-1.5 bg-blue-600 hover:bg-blue-700"
              >
                <CheckSquare className="h-4 w-4" />
                {confirming ? "入库中…" : "确认入库所选题目"}
              </Button>
            </div>
          </div>

          <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
            {activeReviewBatch.candidates.map((c, idx) => {
              const isChecked =
                reviewBatchId === activeReviewBatch.id ? checkedIndices.includes(idx) : true;
              return (
                <label
                  key={idx}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-3 text-xs shadow-2xs"
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) => {
                      const base =
                        reviewBatchId === activeReviewBatch.id
                          ? checkedIndices
                          : activeReviewBatch.candidates!.map((_, i) => i);
                      setReviewBatchId(activeReviewBatch.id);
                      setCheckedIndices(
                        e.target.checked ? [...new Set([...base, idx])] : base.filter((i) => i !== idx),
                      );
                    }}
                    className="mt-1 h-4 w-4"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-slate-500">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                        第 {c.pdfPage} 页 {c.questionNo}
                      </span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                        {c.topicTag}
                      </span>
                      <span>原答：{c.originalAnswer || "未知"}</span>
                      <span className="font-medium text-slate-700">参考：{c.answer}</span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-800">{c.stem}</p>
                    {c.cleanImageUrl && (
                      <img
                        src={c.cleanImageUrl}
                        alt="已去红蓝笔迹配图"
                        className="max-h-28 rounded-lg border object-contain"
                      />
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Batch History */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
        <h3 className="text-sm font-bold text-slate-800">扫描 PDF 整理记录</h3>
        {batches.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">暂无记录，上传一份扫描 PDF 即可开始。</p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {batches.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{b.fileName}</p>
                  <p className="text-xs text-slate-500">
                    {b.subject} · {b.unit || "-"} · {b.pageCount} 页
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {b.status === "processing" || b.status === "queued" ? (
                    <div className="flex items-center gap-2 text-xs text-blue-700">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        识别中 {b.processedPages}/{b.pageCount || "?"}
                      </span>
                      <progress
                        value={b.processedPages}
                        max={b.pageCount || 1}
                        className="h-2 w-20"
                      />
                    </div>
                  ) : b.status === "review" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReviewBatchId(b.id);
                        setCheckedIndices((b.candidates || []).map((_, idx) => idx));
                      }}
                    >
                      去勾选入库（{b.extractedCount} 题）
                    </Button>
                  ) : b.status === "imported" ? (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                      已入库 {b.extractedCount} 题
                    </span>
                  ) : (
                    <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700">
                      失败：{b.errorMessage || "请重试"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
