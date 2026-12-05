"use client";

import { useEffect, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";

type PaperItem = {
  num: number;
  kind: "原题" | "变式";
  subject: string;
  unit: string;
  topicTag: string;
  stem: string;
  options: string[];
  diagram?: string | null;
  answer: string;
  sourceInfo: string;
  analysis: string;
};

type Paper = {
  id: string;
  issueNumber: number;
  title: string;
  targetMinutes: number;
  totalCount: number;
  items: PaperItem[];
};

export default function WeekendPaperPrintPage() {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id");
    if (!id) {
      setError("缺少试卷编号");
      return;
    }
    fetch(`/api/family/weekend-papers?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.message || "读取失败");
        setPaper(d.paper);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "读取失败"));
  }, []);

  async function handlePrint() {
    setPrinting(true);
    try {
      await document.fonts.ready;
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".wp-sheet img"));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              }),
        ),
      );
      window.print();
    } finally {
      setPrinting(false);
    }
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p className="rounded border border-red-300 bg-red-50 p-4 text-red-700">{error}</p>
        <a href="/family" className="mt-4 inline-block underline">返回错题本</a>
      </main>
    );
  }

  if (!paper) {
    return <main className="mx-auto max-w-3xl p-6 text-slate-600">正在加载周末小卷…</main>;
  }

  const subjects = [...new Set(paper.items.map((i) => i.subject))];

  return (
    <main className="wp-root mx-auto max-w-4xl bg-slate-100 p-4 text-black">
      <div className="wp-controls mb-4 flex flex-wrap items-center gap-3 rounded-lg border bg-white p-4 print:hidden">
        <button
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={printing}
          onClick={handlePrint}
        >
          {printing ? "准备打印…" : "打印 / 存储为 PDF"}
        </button>
        <a
          className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          href={`/api/family/weekend-papers/${encodeURIComponent(paper.id)}/docx`}
        >
          下载 Word (.docx)
        </a>
        <a href="/family" className="ml-auto text-sm text-slate-600 underline">
          返回错题本
        </a>
      </div>

      <article className="wp-sheet bg-white p-8 shadow-sm">
        <header className="border-b-2 border-slate-700 pb-3 text-center">
          <h1 className="text-xl font-bold">{paper.title}</h1>
          <p className="mt-1 text-xs text-slate-600">
            适用：初二上  |  题量：{paper.totalCount}题（原题+变式）  |  建议用时：≤{paper.targetMinutes}分钟
          </p>
          <p className="mt-2 text-sm">
            姓名：______________　　日期：______________　　实际用时：________ 分钟
          </p>
        </header>

        {subjects.map((subj) => {
          const list = paper.items.filter((i) => i.subject === subj);
          return (
            <section key={subj} className="mt-5">
              <h2 className="border-b border-slate-300 pb-1 text-base font-bold">
                {subj}部分（共 {list.length} 题）
              </h2>
              <div className="mt-3 space-y-4">
                {list.map((q) => (
                  <div key={q.num} className="wp-question">
                    <div className="text-sm leading-relaxed">
                      <span className="font-bold">
                        {q.num}. [{q.kind}]{" "}
                      </span>
                      <span className="whitespace-pre-wrap">{q.stem}</span>
                    </div>
                    {q.diagram && (
                      <div className="my-2 flex justify-center">
                        <img
                          src={q.diagram}
                          alt={`第${q.num}题配图`}
                          className="max-h-52 max-w-full object-contain"
                        />
                      </div>
                    )}
                    {q.options.length > 0 && (
                      <div className="mt-1.5 grid gap-1 pl-5 text-sm sm:grid-cols-2">
                        {q.options.map((opt, idx) => (
                          <div key={idx}>{opt}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        <div className="wp-answer-page mt-8 pt-4">
          <header className="text-center">
            <h2 className="text-lg font-bold">{paper.title} — 参考答案与解析</h2>
            <p className="mt-1 text-xs text-slate-600">
              （家长批改 &amp; 孩子订正用页 · 做完后可在网页端 10 秒勾选回流）
            </p>
          </header>

          <table className="mt-3 w-full border-collapse text-center text-xs">
            <thead>
              <tr>
                <th className="border border-slate-500 px-2 py-1">题号</th>
                {paper.items.map((q) => (
                  <th key={q.num} className="border border-slate-500 px-2 py-1">
                    {q.num}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-500 px-2 py-1 font-semibold">批改</td>
                {paper.items.map((q) => (
                  <td key={q.num} className="border border-slate-500 px-1 py-1 leading-tight">
                    □对<br />□提<br />□错
                  </td>
                ))}
              </tr>
            </tbody>
          </table>

          <div className="mt-4 space-y-3 text-sm">
            {paper.items.map((q) => (
              <div key={q.num} className="wp-question border-b border-slate-200 pb-2">
                <p className="font-bold">
                  {q.num}. [{q.kind} · {q.topicTag}] 参考答案：{q.answer}
                </p>
                <p className="pl-4 text-xs text-slate-600">来源：{q.sourceInfo}</p>
                <div className="pl-4 text-xs leading-relaxed">
                  <MarkdownRenderer disallowImages content={q.analysis} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </article>

      <style>{`
        .wp-question { break-inside: avoid; page-break-inside: avoid; }
        .wp-answer-page { break-before: page; page-break-before: always; }
        @page { size: A4 portrait; margin: 14mm 15mm; }
        @media print {
          body { background: white !important; }
          .wp-root { max-width: none !important; padding: 0 !important; background: white !important; }
          .wp-sheet { box-shadow: none !important; padding: 0 !important; }
        }
      `}</style>
    </main>
  );
}
