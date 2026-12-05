"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileText,
  FileUp,
  Image as ImageIcon,
  Layers,
  LogOut,
  Printer,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import { FamilyPdfTab, type PdfBatch } from "@/components/family-pdf-tab";
import { FamilyReviewCard } from "@/components/family-review-card";
import { FamilySettingsDialog } from "@/components/family-settings-dialog";
import { FamilyWeekendPanel, type WeekendPaper } from "@/components/family-weekend-panel";
import { ImageCropper } from "@/components/image-cropper";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { draft } from "@/lib/family-drafts";
import { compressImage } from "@/lib/image-utils";

type Profile = {
  id: string;
  name: string;
  email: string;
  gradeLabel?: string;
  learningProfile?: string | null;
  curriculumOverrides?: string | null;
};
type ItemSummary = {
  id: string;
  questionText: string;
  subject: { name: string };
  createdAt: string;
  textbook?: string;
  unit?: string | null;
  topicTag?: string | null;
  weekendStage?: number;
  hasDiagram?: boolean;
};
type Attempt = {
  id: string;
  errorItemId: string;
  exerciseId?: string;
  answerText: string;
  answerImageUrl?: string;
  usedHint: boolean;
  verdict: string;
  confirmedVerdict?: string;
  feedback: string;
  createdAt: string;
};
type Exercise = {
  id: string;
  questionText: string;
  answerText: string;
  analysis: string;
  target: string;
  status: string;
  imageMode?: string;
  imageSnapshot?: string;
};
type Detail = {
  item: {
    id: string;
    userId: string;
    questionText: string;
    originalImageUrl: string;
    sourceImageUrl?: string;
    contextText: string;
    contextImages: string;
    teacherAnswer: string;
    wrongAnswerText: string;
    textbook: string;
    unit?: string;
    topicTag?: string;
    weekendStage?: number;
    cleanImageUrl?: string;
    reviewCard?: string;
    reviewHistory?: string;
    explanationHistory?: string;
    gradeSemester?: string;
  };
  exercises: Exercise[];
  attempts: Attempt[];
};
type CaptureDraft = {
  child: string;
  newSubject: string;
  form: typeof emptyForm;
  mainImage: string;
  sourceImage: string;
  contextImages: string[];
  requestId: string;
};
type AnswerDraft = {
  answer: string;
  answerImage: string;
  usedHint: boolean;
  exerciseId: string;
  requestId: string;
};
type Stats = {
  total: number;
  newCount: number;
  reviewingCount: number;
  checkCount: number;
  masteredCount: number;
};
type Dashboard = {
  user: { id: string; name: string; role: string };
  profiles: Profile[];
  items: ItemSummary[];
  attempts: Attempt[];
  stats: Stats;
  units: string[];
  subjectCounts: Record<string, number>;
  modelReady: boolean;
  localAvailable?: boolean;
  preferLocal?: boolean;
  selectedUserId?: string;
  hasMore: boolean;
};

const subjects = ["全部", "英语", "物理", "数学", "语文", "其他"];
const stageLabels = ["新错题", "待巩固", "抽查期", "已掌握"] as const;
const stageBadgeCls = [
  "bg-rose-50 text-rose-700 border-rose-200",
  "bg-amber-50 text-amber-700 border-amber-200",
  "bg-sky-50 text-sky-700 border-sky-200",
  "bg-emerald-50 text-emerald-700 border-emerald-200",
];
const verdictNames: Record<string, string> = {
  correct: "做对",
  partial: "部分完成",
  incorrect: "仍需练习",
  pending: "待确认",
};
const emptyForm = {
  questionText: "",
  contextText: "",
  teacherAnswer: "",
  wrongAnswerText: "",
  textbook: "",
  source: "",
};

async function call(body: unknown, signal?: AbortSignal) {
  const res = await fetch("/api/family", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "操作未完成");
  return data;
}

function Photo({ src, label }: { src?: string; label: string }) {
  return src ? (
    <figure className="my-2">
      <figcaption className="mb-1 text-xs text-slate-500">{label}（点击放大）</figcaption>
      <a href={src} target="_blank" rel="noreferrer">
        <img
          src={src}
          alt={label}
          className="max-h-72 max-w-full rounded-xl border bg-white object-contain p-1"
        />
      </a>
    </figure>
  ) : null;
}

export default function FamilyPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [child, setChild] = useState("");
  const [activeTab, setActiveTab] = useState<"weekend" | "pdf" | "bank">("weekend");

  // Filters for Mistake Bank tab
  const [subject, setSubject] = useState("全部");
  const [unitFilter, setUnitFilter] = useState("全部");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [batchPrintMode, setBatchPrintMode] = useState(false);
  const [printIds, setPrintIds] = useState<string[]>([]);

  // Panel data
  const [papers, setPapers] = useState<WeekendPaper[]>([]);
  const [batches, setBatches] = useState<PdfBatch[]>([]);

  // Detail & Manual Capture states
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<"practice" | "explain" | "variants" | "review">("practice");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [newSubject, setNewSubject] = useState("英语");
  const [mainImage, setMainImage] = useState("");
  const [sourceImage, setSourceImage] = useState("");
  const [contextImages, setContextImages] = useState<string[]>([]);
  const [crop, setCrop] = useState("");

  // Working states
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Detail sub-panel states
  const [followup, setFollowup] = useState("");
  const [target, setTarget] = useState("");
  const [answer, setAnswer] = useState("");
  const [answerImage, setAnswerImage] = useState("");
  const [usedHint, setUsedHint] = useState(false);
  const [exerciseId, setExerciseId] = useState("");
  const [answerOpen, setAnswerOpen] = useState(false);
  const [channel, setChannel] = useState<"online" | "local">("online");
  const [dialogue, setDialogue] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [imageMode, setImageMode] = useState("auto");
  const [pendingDraft, setPendingDraft] = useState<CaptureDraft | null>(null);
  const requestId = useRef("");
  const captureId = useRef("");
  const abort = useRef<AbortController | null>(null);
  const [canCancel, setCanCancel] = useState(false);

  const admin = dashboard?.user.role === "admin";

  const load = useCallback(
    async (selected?: string, cursor?: string, overrides?: { subject?: string; unit?: string; stage?: string; q?: string }) => {
      const params = new URLSearchParams();
      if (selected) params.set("userId", selected);
      if (cursor) params.set("cursor", cursor);
      const sVal = overrides?.subject ?? subject;
      const uVal = overrides?.unit ?? unitFilter;
      const stVal = overrides?.stage ?? stageFilter;
      const qVal = overrides?.q ?? searchText;
      if (sVal && sVal !== "全部") params.set("subject", sVal);
      if (uVal && uVal !== "全部") params.set("unit", uVal);
      if (stVal && stVal !== "all") params.set("stage", stVal);
      if (qVal.trim()) params.set("q", qVal.trim());

      const res = await fetch(`/api/family?${params}`, { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      if (!selected) setChannel(data.preferLocal ? "local" : "online");
      setDashboard((prev) =>
        cursor && prev ? { ...data, items: [...prev.items, ...data.items] } : data,
      );
      setChild(data.selectedUserId || "");
    },
    [subject, unitFilter, stageFilter, searchText],
  );

  const refreshPapers = useCallback(async (uid?: string) => {
    const id = uid || child;
    if (!id) return;
    const res = await fetch(`/api/family/weekend-papers?userId=${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setPapers(data.papers || []);
    }
  }, [child]);

  const refreshBatches = useCallback(async (uid?: string) => {
    const id = uid || child;
    if (!id) return;
    const res = await fetch(`/api/family/pdf-import?userId=${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setBatches(data.batches || []);
    }
  }, [child]);

  useEffect(() => {
    load().catch((e) => setNotice(e.message));
  }, []);

  useEffect(() => {
    if (!child) return;
    void Promise.all([refreshPapers(child), refreshBatches(child)]);
  }, [child, refreshPapers, refreshBatches]);

  // Poll batches when active
  useEffect(() => {
    const active = batches.some((b) => b.status === "queued" || b.status === "processing");
    if (!active) return;
    const timer = setInterval(() => {
      void refreshBatches();
    }, 3000);
    return () => clearInterval(timer);
  }, [batches, refreshBatches]);

  useEffect(() => {
    if (dashboard?.user.id) {
      draft<CaptureDraft>(`${dashboard.user.id}:capture`, "read")
        .then((d) => setPendingDraft(d || null))
        .catch(() => {});
    }
  }, [dashboard?.user.id]);

  useEffect(() => {
    if (!adding || !dashboard || !(mainImage || form.questionText || sourceImage || form.contextText)) return;
    const timer = setTimeout(() => {
      draft(`${dashboard.user.id}:capture`, "write", {
        child,
        newSubject,
        form,
        mainImage,
        sourceImage,
        contextImages,
        requestId: captureId.current,
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [adding, dashboard?.user.id, child, newSubject, form, mainImage, sourceImage, contextImages]);

  useEffect(() => {
    if (!detail || !dashboard || !(answer || answerImage || usedHint)) return;
    const timer = setTimeout(() => {
      draft(`${dashboard.user.id}:attempt:${detail.item.id}`, "write", {
        answer,
        answerImage,
        usedHint,
        exerciseId,
        requestId: requestId.current,
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [detail?.item.id, dashboard?.user.id, answer, answerImage, usedHint, exerciseId]);

  async function work(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setNotice(
        e instanceof Error && e.name === "AbortError"
          ? "已取消本次讲解，题目和已保存的对话保留。"
          : e instanceof Error
            ? e.message
            : "操作未完成，内容仍保留。",
      );
    } finally {
      setBusy("");
    }
  }

  async function openItem(id: string) {
    const res = await fetch(`/api/family?id=${encodeURIComponent(id)}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message);
    const saved = dashboard
      ? await draft<AnswerDraft>(`${dashboard.user.id}:attempt:${id}`, "read").catch(() => undefined)
      : undefined;
    if (saved) {
      setAnswer(saved.answer);
      setAnswerImage(saved.answerImage);
      setUsedHint(saved.usedHint);
      setExerciseId(saved.exerciseId);
      requestId.current = saved.requestId;
    }
    setDetail(data);
    setDialogue(JSON.parse(data.item.explanationHistory || "[]"));
    setImageMode("auto");
    setAdding(false);
    setAnswerOpen(false);
  }

  function resetAttempt() {
    setAnswer("");
    setAnswerImage("");
    setUsedHint(false);
    setExerciseId("");
    setFollowup("");
    setAnswerOpen(false);
    requestId.current = "";
  }

  async function photo(file: File | undefined, kind: "main" | "context" | "answer") {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) throw new Error("图片超过 25MB，请缩小后再试。");
    const image = await compressImage(file, 1.5, 2000, 0.85);
    if (kind === "main") {
      setSourceImage(image);
      setCrop(image);
    } else if (kind === "context") {
      setContextImages((prev) => [...prev, image].slice(0, 3));
    } else {
      setAnswerImage(image);
    }
  }

  function updateForm(key: keyof typeof emptyForm, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateItem(
    key: "questionText" | "contextText" | "teacherAnswer" | "wrongAnswerText" | "textbook",
    value: string,
  ) {
    if (detail) setDetail({ ...detail, item: { ...detail.item, [key]: value } });
  }

  async function saveEdits() {
    if (!detail) return;
    await call({
      action: "update",
      id: detail.item.id,
      ...Object.fromEntries(
        ["questionText", "contextText", "teacherAnswer", "wrongAnswerText", "textbook"].map((k) => [
          k,
          detail.item[k as keyof typeof detail.item] || "",
        ]),
      ),
    });
  }

  async function exportBackup() {
    const res = await fetch("/api/family/export");
    if (!res.ok) throw new Error("导出失败");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `周末错题本-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeProfile = dashboard?.profiles.find((p) => p.id === child);
  const pendingPapersCount = papers.filter((p) => p.status !== "graded").length;
  const activeBatchCount = batches.filter((b) => ["queued", "processing", "review"].includes(b.status)).length;
  const selectedExercise = detail?.exercises.find((e) => e.id === exerciseId);

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                周末错题本
              </h1>
              <p className="text-xs text-slate-500">自动整理 · 周末 10 题精练 · 批改闭环</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dashboard && dashboard.profiles.length > 0 && (
              <select
                aria-label="当前孩子"
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 focus:outline-none"
                value={child}
                disabled={!!busy}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDetail(null);
                  setAdding(false);
                  setPrintIds([]);
                  resetAttempt();
                  void work("切换账号", () => load(nextId));
                }}
              >
                {dashboard.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name.replace(/（初[一二三]）/, "")} · {p.gradeLabel}
                  </option>
                ))}
              </select>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setSettingsOpen(true)}
              className="gap-1.5 rounded-xl"
            >
              <Settings2 className="h-4 w-4 text-slate-600" />
              设置
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="gap-1 rounded-xl text-slate-600"
            >
              <LogOut className="h-4 w-4" />
              退出
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 print:hidden">
        {notice && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            <span className="whitespace-pre-wrap">{notice}</span>
            <button
              type="button"
              onClick={() => setNotice("")}
              className="shrink-0 text-xs text-emerald-700 underline"
            >
              关闭
            </button>
          </div>
        )}

        {busy && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
          >
            <span>{busy}…</span>
            {canCancel && (
              <Button size="sm" variant="outline" onClick={() => abort.current?.abort()}>
                取消
              </Button>
            )}
          </div>
        )}

        {!dashboard ? (
          <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">
            正在加载错题本…
          </div>
        ) : (
          <>
            {pendingDraft && !adding && !detail && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm">
                <span>有一份未提交的单题录入草稿。</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      work("恢复草稿", async () => {
                        await load(pendingDraft.child);
                        setForm(pendingDraft.form);
                        setNewSubject(pendingDraft.newSubject);
                        setMainImage(pendingDraft.mainImage);
                        setSourceImage(pendingDraft.sourceImage);
                        setContextImages(pendingDraft.contextImages);
                        captureId.current = pendingDraft.requestId;
                        setAdding(true);
                      })
                    }
                  >
                    恢复草稿
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void draft(`${dashboard.user.id}:capture`, "delete");
                      setPendingDraft(null);
                    }}
                  >
                    丢弃
                  </Button>
                </div>
              </div>
            )}

            {/* Stats Strip */}
            {!adding && !detail && (
              <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ["all", "错题总池", dashboard.stats.total, "text-slate-900", "bg-white"],
                    ["0", "新错题待练", dashboard.stats.newCount, "text-rose-700", "bg-white"],
                    [
                      "1",
                      "待巩固 / 抽查",
                      dashboard.stats.reviewingCount + dashboard.stats.checkCount,
                      "text-amber-700",
                      "bg-white",
                    ],
                    ["3", "已掌握", dashboard.stats.masteredCount, "text-emerald-700", "bg-white"],
                  ] as const
                ).map(([stKey, label, count, colorCls, bgCls]) => (
                  <button
                    key={stKey}
                    type="button"
                    onClick={() => {
                      setStageFilter(stKey);
                      setActiveTab("bank");
                      void load(child, undefined, { stage: stKey });
                    }}
                    className={`rounded-2xl border border-slate-200/80 ${bgCls} p-4 text-left shadow-2xs transition hover:border-emerald-300`}
                  >
                    <p className="text-xs font-medium text-slate-500">{label}</p>
                    <p className={`mt-1 text-2xl font-bold tabular-nums ${colorCls}`}>{count}</p>
                  </button>
                ))}
              </section>
            )}

            {/* Primary 3-Tab Bar */}
            {!adding && !detail && (
              <div className="mb-5 border-b border-slate-200">
                <div role="tablist" aria-label="工作区" className="flex gap-6 overflow-x-auto">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "weekend"}
                    onClick={() => setActiveTab("weekend")}
                    className={`flex shrink-0 items-center gap-2 pb-3 text-sm font-semibold ${
                      activeTab === "weekend"
                        ? "text-emerald-700"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                    周末小卷
                    {pendingPapersCount > 0 && (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        {pendingPapersCount} 待批改
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "pdf"}
                    onClick={() => setActiveTab("pdf")}
                    className={`flex shrink-0 items-center gap-2 pb-3 text-sm font-semibold ${
                      activeTab === "pdf"
                        ? "text-emerald-700"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <FileUp className="h-4 w-4" />
                    扫描 PDF 入库
                    {activeBatchCount > 0 && (
                      <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        {activeBatchCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "bank"}
                    onClick={() => setActiveTab("bank")}
                    className={`flex shrink-0 items-center gap-2 pb-3 text-sm font-semibold ${
                      activeTab === "bank"
                        ? "text-emerald-700"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Layers className="h-4 w-4" />
                    错题库
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-xs text-slate-700">
                      {dashboard.stats.total}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 1: 周末小卷 */}
            {!adding && !detail && activeTab === "weekend" && child && (
              <FamilyWeekendPanel
                childId={child}
                admin={!!admin}
                modelReady={dashboard.modelReady}
                papers={papers}
                subjectCounts={dashboard.subjectCounts}
                onRefreshPapers={() => refreshPapers(child)}
                onReloadItems={() => load(child)}
                onNotice={setNotice}
              />
            )}

            {/* TAB 2: 扫描 PDF 入库 */}
            {!adding && !detail && activeTab === "pdf" && child && (
              <FamilyPdfTab
                childId={child}
                admin={!!admin}
                modelReady={dashboard.modelReady}
                batches={batches}
                onRefreshBatches={() => refreshBatches(child)}
                onReloadItems={() => load(child)}
                onManualCapture={() => {
                  captureId.current = crypto.randomUUID();
                  setAdding(true);
                  setDetail(null);
                  setForm(emptyForm);
                  setMainImage("");
                  setSourceImage("");
                  setContextImages([]);
                  setNewSubject(subject === "全部" ? "英语" : subject);
                  resetAttempt();
                }}
                onNotice={setNotice}
              />
            )}

            {/* TAB 3: 错题库 */}
            {!adding && !detail && activeTab === "bank" && (
              <section className="space-y-4">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {subjects.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setSubject(s);
                          void load(child, undefined, { subject: s });
                        }}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          subject === s
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {s}
                        {s !== "全部" && dashboard.subjectCounts[s]
                          ? ` (${dashboard.subjectCounts[s]})`
                          : ""}
                      </button>
                    ))}

                    <select
                      aria-label="按单元筛选"
                      value={unitFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setUnitFilter(val);
                        void load(child, undefined, { unit: val });
                      }}
                      className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700"
                    >
                      <option value="全部">全部单元</option>
                      {dashboard.units.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="按掌握阶段筛选"
                      value={stageFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStageFilter(val);
                        void load(child, undefined, { stage: val });
                      }}
                      className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700"
                    >
                      <option value="all">全部状态</option>
                      <option value="0">新错题</option>
                      <option value="1">待巩固</option>
                      <option value="2">抽查期</option>
                      <option value="3">已掌握</option>
                    </select>

                    <div className="relative ml-auto flex min-w-[200px] items-center">
                      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void load(child, undefined, { q: searchText });
                        }}
                        placeholder="搜索题干或知识点，回车搜索"
                        className="h-8 bg-slate-50 pl-8 text-xs"
                      />
                    </div>

                    <Button
                      size="sm"
                      variant={batchPrintMode ? "default" : "outline"}
                      onClick={() => {
                        setBatchPrintMode((v) => !v);
                        if (batchPrintMode) setPrintIds([]);
                      }}
                      className="h-8 gap-1 text-xs"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      {batchPrintMode ? "退出多选打印" : "多选打印"}
                    </Button>
                  </div>

                  {batchPrintMode && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 border-t pt-3 text-xs">
                      <span className="font-medium text-slate-700">
                        已选 {printIds.length}/30 题
                      </span>
                      <a
                        className={`rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white ${
                          printIds.length ? "" : "pointer-events-none opacity-40"
                        }`}
                        href={`/family/print?mode=blank&ids=${printIds.join(",")}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        打印空白重做卷
                      </a>
                      <a
                        className={`rounded-lg border px-3 py-1 font-medium text-slate-700 ${
                          printIds.length ? "" : "pointer-events-none opacity-40"
                        }`}
                        href={`/family/print?mode=review&ids=${printIds.join(",")}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        打印返校复习卡
                      </a>
                    </div>
                  )}
                </div>

                {dashboard.items.length === 0 ? (
                  <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">
                    当前筛选条件下没有错题。可以切换条件，或前往「扫描 PDF 入库」导入。
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {dashboard.items.map((item) => {
                      const stageIdx = Math.min(3, Math.max(0, item.weekendStage ?? 0));
                      const last = dashboard.attempts.find((a) => a.errorItemId === item.id);
                      return (
                        <div
                          key={item.id}
                          className="group rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:shadow-sm"
                        >
                          {batchPrintMode && (
                            <label className="mb-2 flex items-center gap-1.5 text-xs text-slate-600">
                              <input
                                type="checkbox"
                                checked={printIds.includes(item.id)}
                                disabled={!printIds.includes(item.id) && printIds.length >= 30}
                                onChange={(e) =>
                                  setPrintIds(
                                    e.target.checked
                                      ? [...printIds, item.id]
                                      : printIds.filter((id) => id !== item.id),
                                  )
                                }
                              />
                              加入打印列表
                            </label>
                          )}

                          <button
                            type="button"
                            className="w-full text-left"
                            onClick={() => {
                              resetAttempt();
                              void work("打开错题", () => openItem(item.id));
                            }}
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-semibold text-emerald-700">
                                {item.subject?.name}
                              </span>
                              {item.unit && (
                                <span className="text-slate-500">· {item.unit}</span>
                              )}
                              {item.topicTag && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                  {item.topicTag}
                                </span>
                              )}
                              {item.hasDiagram && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                                  <ImageIcon className="h-3 w-3" />
                                  配图
                                </span>
                              )}
                              <span
                                className={`ml-auto rounded-full border px-2 py-0.5 text-[11px] font-medium ${stageBadgeCls[stageIdx]}`}
                              >
                                {stageLabels[stageIdx]}
                              </span>
                            </div>

                            <p className="mt-2.5 line-clamp-3 text-sm leading-relaxed text-slate-800 group-hover:text-slate-950">
                              {item.questionText || "照片已收好，等待识别"}
                            </p>

                            <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                              <span>
                                {last
                                  ? `${last.confirmedVerdict ? "家长确认" : "AI建议"}：${verdictNames[last.confirmedVerdict || last.verdict]}`
                                  : "尚未独立重做"}
                              </span>
                              <span>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</span>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {dashboard.hasMore && (
                  <div className="text-center">
                    <Button
                      variant="outline"
                      disabled={!!busy}
                      onClick={() =>
                        work("加载更多", () => load(child, dashboard.items.at(-1)?.id))
                      }
                    >
                      加载更早的错题
                    </Button>
                  </div>
                )}
              </section>
            )}

            {/* Manual Single-Question Capture View */}
            {adding && (
              <section className="space-y-4 rounded-2xl border bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold">单题拍照 / 框选录入</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (window.confirm("放弃本次尚未保存的录入？")) {
                        void draft(`${dashboard.user.id}:capture`, "delete");
                        setPendingDraft(null);
                        setAdding(false);
                      }
                    }}
                  >
                    取消返回
                  </Button>
                </div>
                <label className="block text-sm font-medium">
                  学科
                  <select
                    aria-label="录入学科"
                    className="ml-3 rounded-lg border px-3 py-1.5"
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                  >
                    {subjects.slice(1).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="block rounded-xl border border-dashed p-4 text-sm">
                  题目照片（拍照或选择相册后框选）
                  <input
                    aria-label="题目照片"
                    type="file"
                    accept="image/*"
                    className="mt-2 block"
                    onChange={(e) => work("读取照片", () => photo(e.target.files?.[0], "main"))}
                  />
                </label>
                <Photo src={mainImage} label="题目裁剪图" />
                <label className="block text-sm font-medium">
                  题目文字（可留空，保存后点 AI 识别）
                  <Textarea
                    rows={4}
                    className="mt-1"
                    value={form.questionText}
                    onChange={(e) => updateForm("questionText", e.target.value)}
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    孩子原来的答案
                    <Textarea
                      rows={2}
                      className="mt-1"
                      value={form.wrongAnswerText}
                      onChange={(e) => updateForm("wrongAnswerText", e.target.value)}
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    老师／参考答案
                    <Textarea
                      rows={2}
                      className="mt-1"
                      value={form.teacherAnswer}
                      onChange={(e) => updateForm("teacherAnswer", e.target.value)}
                    />
                  </label>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    value={form.textbook}
                    onChange={(e) => updateForm("textbook", e.target.value)}
                    placeholder="单元/章节（例如：8A Unit 1）"
                  />
                  <Input
                    value={form.source}
                    onChange={(e) => updateForm("source", e.target.value)}
                    placeholder="来源（例如：本周作业）"
                  />
                </div>
                <div className="flex gap-3">
                  <Button
                    disabled={!!busy || (!mainImage && !form.questionText.trim())}
                    onClick={() =>
                      work("保存错题", async () => {
                        const data = await call({
                          action: "create",
                          requestId: captureId.current || crypto.randomUUID(),
                          userId: child,
                          subject: newSubject,
                          ...form,
                          originalImageUrl: mainImage || undefined,
                          sourceImageUrl: sourceImage || undefined,
                          contextImages,
                        });
                        await draft(`${dashboard.user.id}:capture`, "delete").catch(() => {});
                        setPendingDraft(null);
                        await load(child);
                        await openItem(data.id);
                      })
                    }
                  >
                    保存并打开详情
                  </Button>
                </div>
              </section>
            )}

            {/* Polished Detail View */}
            {detail && !adding && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDetail(null);
                      resetAttempt();
                      void load(child);
                    }}
                    className="gap-1.5 rounded-xl"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    返回错题库
                  </Button>

                  {admin && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-500">掌握状态：</span>
                      {stageLabels.map((label, idx) => {
                        const active = (detail.item.weekendStage ?? 0) === idx;
                        return (
                          <button
                            key={label}
                            type="button"
                            disabled={!!busy}
                            onClick={() =>
                              work("更新掌握状态", async () => {
                                await call({ action: "set-stage", id: detail.item.id, weekendStage: idx });
                                await openItem(detail.item.id);
                                setNotice(`已标记为「${label}」`);
                              })
                            }
                            className={`rounded-full border px-2.5 py-1 font-medium transition ${
                              active
                                ? stageBadgeCls[idx]
                                : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center gap-2 text-xs">
                    <a
                      className="rounded-lg border px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                      target="_blank"
                      rel="noreferrer"
                      href={`/family/print?mode=blank&ids=${detail.item.id}`}
                    >
                      打印本题
                    </a>
                    {admin && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (window.confirm("删除这道题及关联练习、作答记录？")) {
                            void work("删除错题", async () => {
                              await call({ action: "delete", id: detail.item.id });
                              setDetail(null);
                              await load(child);
                            });
                          }
                        }}
                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid gap-5 lg:grid-cols-12">
                  {/* Left: Question + Diagram + Collapsible Editor */}
                  <div className="space-y-4 lg:col-span-7">
                    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {detail.item.unit && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                            {detail.item.unit}
                          </span>
                        )}
                        {detail.item.topicTag && (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                            {detail.item.topicTag}
                          </span>
                        )}
                        <span>{detail.item.gradeSemester || ""}</span>
                      </div>

                      <div className="mt-3 text-sm leading-relaxed text-slate-900">
                        <MarkdownRenderer content={detail.item.questionText || "暂无题干文字"} />
                      </div>

                      {detail.item.cleanImageUrl && (
                        <Photo src={detail.item.cleanImageUrl} label="清洗后无批注配图" />
                      )}
                      {detail.item.originalImageUrl && !detail.item.cleanImageUrl && (
                        <Photo src={detail.item.originalImageUrl} label="题目配图" />
                      )}

                      {detail.item.contextText && (
                        <details className="mt-3 rounded-xl border bg-slate-50 p-3 text-xs">
                          <summary className="cursor-pointer font-medium">查看阅读原文 / 共同条件</summary>
                          <div className="mt-2">
                            <MarkdownRenderer content={detail.item.contextText} />
                          </div>
                        </details>
                      )}

                      <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                        <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                          编辑题干、参考答案与原图材料
                        </summary>
                        <div className="mt-3 space-y-3 text-xs">
                          <label className="block">
                            题干
                            <Textarea
                              rows={4}
                              className="mt-1 bg-white"
                              value={detail.item.questionText || ""}
                              onChange={(e) => updateItem("questionText", e.target.value)}
                            />
                          </label>
                          <label className="block">
                            参考答案
                            <Textarea
                              rows={2}
                              className="mt-1 bg-white"
                              value={detail.item.teacherAnswer || ""}
                              onChange={(e) => updateItem("teacherAnswer", e.target.value)}
                            />
                          </label>
                          <label className="block">
                            孩子原来的错误答案
                            <Textarea
                              rows={2}
                              className="mt-1 bg-white"
                              value={detail.item.wrongAnswerText || ""}
                              onChange={(e) => updateItem("wrongAnswerText", e.target.value)}
                            />
                          </label>
                          {detail.item.originalImageUrl && (
                            <Photo src={detail.item.originalImageUrl} label="原始扫描裁剪图" />
                          )}
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              disabled={!!busy}
                              onClick={() =>
                                work("保存修改", async () => {
                                  await saveEdits();
                                  setNotice("题目材料已保存。");
                                })
                              }
                            >
                              保存修改
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!!busy || !dashboard.modelReady || !detail.item.originalImageUrl}
                              onClick={() =>
                                work("重新识别", async () => {
                                  await saveEdits();
                                  const result = await call({ action: "analyze", id: detail.item.id });
                                  await openItem(detail.item.id);
                                  setNotice(result.message);
                                })
                              }
                            >
                              AI 重新识别
                            </Button>
                          </div>
                        </div>
                      </details>
                    </article>
                  </div>

                  {/* Right: Tabbed Practice / AI Explain / Variants / Records */}
                  <div className="lg:col-span-5">
                    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                      <div role="tablist" aria-label="题目操作" className="mb-4 flex gap-4 border-b text-xs font-semibold">
                        {(
                          [
                            ["practice", "重做提交"],
                            ["explain", "问老师"],
                            ["variants", `变式(${detail.exercises.length})`],
                            ["review", `记录(${detail.attempts.length})`],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={detailSubTab === key}
                            onClick={() => setDetailSubTab(key)}
                            className={`pb-2.5 ${
                              detailSubTab === key
                                ? "text-emerald-700"
                                : "text-slate-500 hover:text-slate-800"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {detailSubTab === "practice" && (
                        <div className="space-y-3 text-sm">
                          <label className="block text-xs font-medium text-slate-600">
                            练习内容
                            <select
                              className="mt-1 block w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm"
                              value={exerciseId}
                              onChange={(e) => {
                                resetAttempt();
                                setExerciseId(e.target.value);
                              }}
                            >
                              <option value="">原题重做</option>
                              {detail.exercises
                                .filter((e) => e.status === "published")
                                .map((e, i) => (
                                  <option key={e.id} value={e.id}>
                                    变式 {i + 1}：{e.target.slice(0, 30)}
                                  </option>
                                ))}
                            </select>
                          </label>

                          {selectedExercise && (
                            <div className="rounded-xl bg-slate-50 p-3 text-xs">
                              <MarkdownRenderer content={selectedExercise.questionText} />
                            </div>
                          )}

                          <Textarea
                            rows={3}
                            value={answer}
                            onChange={(e) => {
                              setAnswer(e.target.value);
                              requestId.current = "";
                            }}
                            placeholder="输入本次作答，或上传纸上解题照片"
                          />
                          <input
                            type="file"
                            accept="image/*"
                            className="block w-full text-xs"
                            onChange={(e) =>
                              work("读取作答照片", async () => {
                                await photo(e.target.files?.[0], "answer");
                                requestId.current = "";
                              })
                            }
                          />
                          <Photo src={answerImage} label="本次作答照片" />
                          <label className="flex items-center gap-2 text-xs text-slate-600">
                            <input
                              type="checkbox"
                              checked={usedHint}
                              onChange={(e) => setUsedHint(e.target.checked)}
                            />
                            这次用过提示或看过解析
                          </label>
                          <Button
                            className="w-full bg-emerald-600 hover:bg-emerald-700"
                            disabled={!!busy || (!answer.trim() && !answerImage)}
                            onClick={() =>
                              work("提交批改", async () => {
                                await saveEdits();
                                if (!requestId.current) requestId.current = crypto.randomUUID();
                                await call({
                                  action: "submit",
                                  id: detail.item.id,
                                  requestId: requestId.current,
                                  exerciseId: exerciseId || undefined,
                                  answerText: answer,
                                  answerImageUrl: answerImage || undefined,
                                  usedHint,
                                });
                                await draft(`${dashboard.user.id}:attempt:${detail.item.id}`, "delete").catch(() => {});
                                resetAttempt();
                                await openItem(detail.item.id);
                                setDetailSubTab("review");
                              })
                            }
                          >
                            提交本次作答
                          </Button>
                        </div>
                      )}

                      {detailSubTab === "explain" && (
                        <div className="space-y-3 text-sm">
                          <Input
                            value={followup}
                            onChange={(e) => setFollowup(e.target.value)}
                            placeholder="输入具体疑问，例如：为什么这里用 with？"
                          />
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                ["hint", "给点提示"],
                                ["explain", "分步讲解"],
                                ["example", "举个例子"],
                              ] as const
                            ).map(([mode, label]) => (
                              <Button
                                key={mode}
                                size="sm"
                                variant="outline"
                                disabled={!!busy || !dashboard.modelReady}
                                onClick={() =>
                                  work(label, async () => {
                                    await saveEdits();
                                    setUsedHint(true);
                                    abort.current = new AbortController();
                                    setCanCancel(true);
                                    try {
                                      const result = await call(
                                        {
                                          action: "explain",
                                          id: detail.item.id,
                                          mode,
                                          question: followup,
                                          channel,
                                        },
                                        abort.current.signal,
                                      );
                                      setDialogue(result.history || []);
                                      setFollowup("");
                                    } finally {
                                      abort.current = null;
                                      setCanCancel(false);
                                    }
                                  })
                                }
                              >
                                {label}
                              </Button>
                            ))}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setAnswerOpen(!answerOpen);
                                if (!answerOpen) setUsedHint(true);
                              }}
                            >
                              {answerOpen ? "隐藏答案" : "看参考答案"}
                            </Button>
                          </div>
                          {answerOpen && (
                            <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                              <strong>参考答案：</strong>
                              {detail.item.teacherAnswer || "暂未提供"}
                            </div>
                          )}
                          {dialogue.length > 0 && (
                            <div className="max-h-80 space-y-2 overflow-y-auto">
                              {dialogue.map((m, i) => (
                                <div key={i} className="rounded-xl border bg-slate-50 p-3 text-xs">
                                  <p className="mb-1 font-semibold">
                                    {m.role === "user" ? "我的问题" : "老师讲解"}
                                  </p>
                                  <MarkdownRenderer content={m.content} />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {detailSubTab === "variants" && (
                        <div className="space-y-3 text-xs">
                          {admin && (
                            <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
                              <Input
                                value={target}
                                onChange={(e) => setTarget(e.target.value)}
                                placeholder="写薄弱点，例如：一般过去时否定句"
                                className="bg-white text-xs"
                              />
                              <Button
                                size="sm"
                                disabled={!!busy || !dashboard.modelReady || target.trim().length < 2}
                                onClick={() =>
                                  work("生成变式", async () => {
                                    await saveEdits();
                                    const result = await call({
                                      action: "generate",
                                      id: detail.item.id,
                                      target,
                                      imageMode: imageMode === "auto" ? undefined : imageMode,
                                    });
                                    await openItem(detail.item.id);
                                    setNotice(result.message);
                                  })
                                }
                              >
                                生成变式草稿
                              </Button>
                            </div>
                          )}
                          {detail.exercises.length === 0 ? (
                            <p className="text-slate-500">暂无变式题。</p>
                          ) : (
                            detail.exercises.map((e) => (
                              <details key={e.id} className="rounded-xl border p-3">
                                <summary className="cursor-pointer font-semibold">
                                  {e.status === "draft" ? "待审核" : "已发布"} · {e.target}
                                </summary>
                                <div className="mt-2">
                                  <MarkdownRenderer content={e.questionText} />
                                  <p className="mt-2 font-semibold text-emerald-700">参考答案：{e.answerText}</p>
                                  <MarkdownRenderer content={e.analysis} />
                                  {admin && e.status === "draft" && (
                                    <Button
                                      size="sm"
                                      className="mt-2"
                                      onClick={() =>
                                        work("发布变式", async () => {
                                          await call({
                                            action: "publish",
                                            id: detail.item.id,
                                            exerciseId: e.id,
                                          });
                                          await openItem(detail.item.id);
                                        })
                                      }
                                    >
                                      审核并发布
                                    </Button>
                                  )}
                                </div>
                              </details>
                            ))
                          )}
                        </div>
                      )}

                      {detailSubTab === "review" && (
                        <div className="space-y-4 text-xs">
                          <FamilyReviewCard
                            key={`${detail.item.id}:${detail.item.reviewCard || ""}`}
                            raw={detail.item.reviewCard}
                            history={detail.item.reviewHistory}
                            admin={!!admin}
                            save={async (card) => {
                              await call({ action: "review-update", id: detail.item.id, card });
                              await openItem(detail.item.id);
                            }}
                          />
                          <div className="space-y-2">
                            <h4 className="font-semibold text-slate-700">历史作答与批改记录</h4>
                            {detail.attempts.length === 0 ? (
                              <p className="text-slate-400">暂无作答记录。</p>
                            ) : (
                              detail.attempts.map((a) => (
                                <div key={a.id} className="rounded-xl border bg-slate-50 p-3">
                                  <div className="flex justify-between font-semibold">
                                    <span>
                                      {new Date(a.createdAt).toLocaleDateString("zh-CN")} ·{" "}
                                      {verdictNames[a.confirmedVerdict || a.verdict]}
                                    </span>
                                    <span>{a.usedHint ? "用过提示" : "独立完成"}</span>
                                  </div>
                                  <p className="mt-1 text-slate-700">{a.answerText}</p>
                                  <p className="mt-1 text-slate-500">{a.feedback}</p>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <FamilySettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        admin={!!admin}
        profile={activeProfile}
        onSaveProgress={async (body) => {
          await call(body);
          await load(child);
        }}
        onExportBackup={exportBackup}
        onModelSaved={() => load(child)}
        onNotice={setNotice}
      />

      <ImageCropper
        imageSrc={crop}
        open={!!crop}
        onClose={() => {
          setMainImage(sourceImage);
          setCrop("");
        }}
        onCropComplete={(blob) =>
          work("保存框选", async () => {
            setMainImage(
              await compressImage(new File([blob], "question.jpg", { type: "image/jpeg" }), 1.5, 2000, 0.85),
            );
            setCrop("");
          })
        }
      />
    </div>
  );
}
