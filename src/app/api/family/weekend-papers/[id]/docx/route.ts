import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { buildWeekendPaperDocx } from "@/lib/family-docx";
import type { WeekendPaperItem } from "@/lib/family-weekend";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  const user = session?.user?.email
    ? await prisma.user.findFirst({ where: { email: session.user.email, isActive: true } })
    : null;
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });

  const { id } = await context.params;
  const paper = await prisma.weekendPaper.findUnique({ where: { id } });
  if (!paper) return NextResponse.json({ message: "周末小卷不存在" }, { status: 404 });
  if (user.role !== "admin" && paper.userId !== user.id) {
    return NextResponse.json({ message: "无权下载该小卷" }, { status: 403 });
  }

  const items = JSON.parse(paper.itemsJson) as WeekendPaperItem[];
  const buffer = await buildWeekendPaperDocx({
    title: paper.title,
    targetMinutes: paper.targetMinutes,
    totalCount: paper.totalCount,
    items,
  });

  const fileName = `周末错题小卷_第${paper.issueNumber}期.docx`;
  const encoded = encodeURIComponent(fileName);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="weekend-paper-${paper.issueNumber}.docx"; filename*=UTF-8''${encoded}`,
      "Cache-Control": "no-store",
    },
  });
}
