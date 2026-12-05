"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Download, Printer, Sparkles, Trash2 } from "lucide-react";
import { FamilyGradingDrawer, type GradingPaperItem } from "@/components/family-grading-drawer";
import { Button } from "@/components/ui/button";

export type WeekendPaper = {
  id: string;
  issueNumber: number;
  title: string;
  targetMinutes: number;
  totalCount: number;
  status: string;
  gradedAt?: string | null;
  createdAt: string;
  items: GradingPaperItem[];
};

export function FamilyWeekendPanel({
  childId,
  admin,
  modelReady,
  papers,
  subjectCounts,
  onRefreshPapers,
  onReloadItems,
  onNotice,
}: {
  childId: string;
  admin: boolean;
  modelReady: boolean;
  papers: WeekendPaper[];
  subjectCounts: Record<string, number>;
  onRefreshPapers: () => Promise<void>;
  onReloadItems: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [paperCount, setPaperCount] = useState(10);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(["英语", "物理"]);
  const [includeVariants, setIncludeVariants] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [activeGradingId, setActiveGradingId] = useState<string | null>(null);

  const latestPending = papers.find((p) => p.status !== "graded") || papers[0] || null;

  async function handleGeneratePaper() {
    setGenerating(true);
    onNotice("");
    try {
      const res = await fetch("/api/family/weekend-papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          userId: childId,
          totalCount: paperCount,
          targetMinutes: 30,
          subjects: selectedSubjects.length ? selectedSubjects : undefined,
          includeVariants,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "生成失败");
      onNotice(data.message);
      await onRefreshPapers();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  }

  async function handleDeletePaper(id: string) {
    if (!window.confirm("确定删除这份已生成的周末小卷吗？不影响错题库原题。")) return;
    const res = await fetch("/api/family/weekend-papers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", paperId: id }),
    });
    if (res.ok) {
      if (activeGradingId === id) setActiveGradingId(null);
      await onRefreshPapers();
    }
  }

  return (
    <div className="space-y-5">
      {/* Hero Card for Latest / Pending Paper */}
      {latestPending && (
        <section className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                  {latestPending.status === "graded" ? "最新已批改" : "本周待完成小卷"}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  {latestPending.totalCount} 题 · 建议 ≤{latestPending.targetMinutes} 分钟
                </span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">{latestPending.title}</h2>
              <p className="text-xs text-slate-600">
                标准闭环：① 下载 Word 或直接网页打印 → ② 孩子纸面做完 → ③ 点右侧「批改与反馈」更新掌握度
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={`/api/family/weekend-papers/${encodeURIComponent(latestPending.id)}/docx`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" />
                下载 Word (.docx)
              </a>
              <a
                href={`/family/weekend-paper?id=${encodeURIComponent(latestPending.id)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                打印 / 存 PDF
              </a>
              {admin && (
                <Button
                  onClick={() =>
                    setActiveGradingId(activeGradingId === latestPending.id ? null : latestPending.id)
                  }
                  className="gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {activeGradingId === latestPending.id
                    ? "收起批改面板"
                    : latestPending.status === "graded"
                      ? "修改批改反馈"
                      : "批改与反馈"}
                </Button>
              )}
            </div>
          </div>

          {admin && activeGradingId === latestPending.id && (
            <FamilyGradingDrawer
              paperId={latestPending.id}
              paperTitle={latestPending.title}
              items={latestPending.items}
              modelReady={modelReady}
              onClose={() => setActiveGradingId(null)}
              onSubmitted={async () => {
                await Promise.all([onRefreshPapers(), onReloadItems()]);
              }}
              onNotice={onNotice}
            />
          )}
        </section>
      )}

      {/* Composer Card */}
      {admin && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">生成新一期周末小卷</h3>
              <p className="text-xs text-slate-500">
                自动按错题阶段优先抽取未掌握原题，同知识点不重复，并实时生成或复用相似变式题
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs font-semibold text-slate-500">包含科目：</span>
              {["英语", "物理", "数学", "语文"].map((s) => {
                const cnt = subjectCounts[s] || 0;
                const active = selectedSubjects.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={cnt === 0 && !active}
                    onClick={() =>
                      setSelectedSubjects((prev) =>
                        prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
                      )
                    }
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-emerald-600 text-white"
                        : cnt > 0
                          ? "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          : "border border-slate-100 bg-slate-50 text-slate-300"
                    }`}
                  >
                    {s} ({cnt})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500">题量：</span>
              {[
                [6, "6 题 (~15分)"],
                [8, "8 题 (~22分)"],
                [10, "10 题 (~30分)"],
              ].map(([n, label]) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPaperCount(Number(n))}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    paperCount === n
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeVariants}
                onChange={(e) => setIncludeVariants(e.target.checked)}
              />
              原题 + 相似知识点变式混合
            </label>

            <Button
              disabled={generating || !childId || selectedSubjects.length === 0}
              onClick={handleGeneratePaper}
              className="ml-auto gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700"
            >
              <Sparkles className="h-4 w-4" />
              {generating ? "正在组卷与出变式…" : "生成新一期小卷"}
            </Button>
          </div>
        </section>
      )}

      {/* History Papers List */}
      {papers.length > 1 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-800">历史周末小卷</h3>
          <div className="mt-3 divide-y divide-slate-100">
            {papers.map((p) => {
              const correctCnt = p.items.filter((i) => i.grade === "correct").length;
              return (
                <div key={p.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{p.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          p.status === "graded"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {p.status === "graded"
                          ? `已批改 · ${correctCnt}/${p.totalCount} 独立做对`
                          : "待批改反馈"}
                      </span>
                      <span className="text-xs text-slate-400">
                        {new Date(p.createdAt).toLocaleDateString("zh-CN")}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <a
                        href={`/api/family/weekend-papers/${encodeURIComponent(p.id)}/docx`}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        下载 Word
                      </a>
                      <a
                        href={`/family/weekend-paper?id=${encodeURIComponent(p.id)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        打印/PDF
                      </a>
                      {admin && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setActiveGradingId(activeGradingId === p.id ? null : p.id)
                            }
                          >
                            {activeGradingId === p.id ? "收起" : p.status === "graded" ? "查看/改批" : "批改反馈"}
                          </Button>
                          <button
                            type="button"
                            onClick={() => handleDeletePaper(p.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="删除小卷"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {admin && activeGradingId === p.id && latestPending?.id !== p.id && (
                    <FamilyGradingDrawer
                      paperId={p.id}
                      paperTitle={p.title}
                      items={p.items}
                      modelReady={modelReady}
                      onClose={() => setActiveGradingId(null)}
                      onSubmitted={async () => {
                        await Promise.all([onRefreshPapers(), onReloadItems()]);
                      }}
                      onNotice={onNotice}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
