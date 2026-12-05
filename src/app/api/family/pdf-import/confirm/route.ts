import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { confirmBatchImport } from "@/lib/family-pdf";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user?.email
    ? await prisma.user.findFirst({ where: { email: session.user.email, isActive: true } })
    : null;
  if (!user) return json({ message: "请先登录" }, 401);
  if (user.role !== "admin") return json({ message: "请由家长确认入库" }, 403);

  try {
    const body = z
      .object({
        batchId: z.string().min(1).max(80),
        selectedIndices: z.array(z.number().int().min(0)).optional(),
      })
      .parse(await req.json());

    const result = await confirmBatchImport(body.batchId, body.selectedIndices);
    return json({
      ...result,
      message: `已成功入库 ${result.importedCount} 道错题${result.skippedDuplicates > 0 ? `（跳过重复 ${result.skippedDuplicates} 道）` : ""}。`,
    });
  } catch (err) {
    return json(
      { message: err instanceof Error ? err.message : "确认入库失败" },
      400,
    );
  }
}
