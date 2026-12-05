import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { imageSchema } from "@/lib/family-validation";
import { autoGradePaperFromPhotos, composeWeekendPaper, gradeWeekendPaper } from "@/lib/family-weekend";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function currentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return null;
  return prisma.user.findFirst({ where: { email: session.user.email, isActive: true } });
}

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return json({ message: "请先登录" }, 401);

  const query = new URL(req.url).searchParams;
  const id = query.get("id");
  if (id) {
    const paper = await prisma.weekendPaper.findUnique({ where: { id } });
    if (!paper) return json({ message: "周末小卷不存在" }, 404);
    if (user.role !== "admin" && paper.userId !== user.id) {
      return json({ message: "无权访问该小卷" }, 403);
    }
    return json({
      paper: {
        ...paper,
        items: JSON.parse(paper.itemsJson),
      },
    });
  }

  const userId = query.get("userId") || user.id;
  if (user.role !== "admin" && userId !== user.id) {
    return json({ message: "无权查看" }, 403);
  }

  const papers = await prisma.weekendPaper.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return json({
    papers: papers.map((p) => ({
      id: p.id,
      userId: p.userId,
      issueNumber: p.issueNumber,
      title: p.title,
      targetMinutes: p.targetMinutes,
      totalCount: p.totalCount,
      status: p.status,
      gradedAt: p.gradedAt,
      createdAt: p.createdAt,
      items: JSON.parse(p.itemsJson),
    })),
  });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ message: "请先登录" }, 401);
  if (user.role !== "admin") return json({ message: "请由家长操作周末小卷" }, 403);

  try {
    const body = await req.json();
    const action = z.enum(["generate", "grade", "auto-grade-photo", "delete"]).parse(body.action);

    if (action === "generate") {
      const input = z
        .object({
          userId: z.string().min(1).max(80),
          totalCount: z.number().int().min(4).max(12).default(10),
          targetMinutes: z.number().int().min(10).max(60).default(30),
          subjects: z.array(z.string()).optional(),
          includeVariants: z.boolean().default(true),
        })
        .parse(body);

      const paper = await composeWeekendPaper(input);
      return json(
        {
          paper: { ...paper, items: JSON.parse(paper.itemsJson) },
          message: `已生成「${paper.title}」（共 ${paper.totalCount} 题）。`,
        },
        201,
      );
    }

    if (action === "grade") {
      const input = z
        .object({
          paperId: z.string().min(1).max(80),
          grades: z.record(z.string(), z.enum(["correct", "hint", "wrong"])),
          notes: z.record(z.string(), z.string().max(500)).optional(),
        })
        .parse(body);

      const result = await gradeWeekendPaper(input.paperId, input.grades, input.notes);
      return json({
        paper: { ...result.paper, items: JSON.parse(result.paper.itemsJson) },
        summary: result.summary,
        outcomes: result.outcomes,
        message: `反馈已生效：独立做对 ${result.summary.correctCount} 题，提示后对 ${result.summary.hintCount} 题，仍错 ${result.summary.wrongCount} 题，已更新下周复习池。`,
      });
    }

    if (action === "auto-grade-photo") {
      const input = z
        .object({
          paperId: z.string().min(1).max(80),
          images: z.array(imageSchema).min(1).max(3),
        })
        .parse(body);

      const result = await autoGradePaperFromPhotos(input.paperId, input.images);
      return json({
        results: result.results,
        message: "AI 已完成拍照初判并填入下方选项，请核对后点击「确认提交反馈」。",
      });
    }

    if (action === "delete") {
      const paperId = z.string().min(1).max(80).parse(body.paperId);
      await prisma.weekendPaper.delete({ where: { id: paperId } });
      return json({ ok: true });
    }

    return json({ message: "无效操作" }, 400);
  } catch (err) {
    return json(
      { message: err instanceof Error ? err.message : "周末小卷操作失败" },
      400,
    );
  }
}
