import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  computeFileHash,
  inferSubjectAndUnit,
  processPdfImportBatch,
} from "@/lib/family-pdf";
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
  const userId = query.get("userId") || user.id;
  if (user.role !== "admin" && userId !== user.id) {
    return json({ message: "无权查看" }, 403);
  }

  const batches = await prisma.pdfImportBatch.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return json({
    batches: batches.map((b) => ({
      id: b.id,
      userId: b.userId,
      fileName: b.fileName,
      subject: b.subject,
      unit: b.unit,
      pageCount: b.pageCount,
      processedPages: b.processedPages,
      extractedCount: b.extractedCount,
      status: b.status,
      errorMessage: b.errorMessage,
      createdAt: b.createdAt,
      candidates: b.status === "review" && b.candidatesJson ? JSON.parse(b.candidatesJson) : undefined,
    })),
  });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ message: "请先登录" }, 401);
  if (user.role !== "admin") return json({ message: "请由家长上传扫描 PDF" }, 403);

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const userId = String(formData.get("userId") || "");
    const subjectOverride = String(formData.get("subject") || "").trim();
    const unitOverride = String(formData.get("unit") || "").trim();
    const force = String(formData.get("force") || "") === "true";

    if (!userId) return json({ message: "请选择孩子账号" }, 400);
    const child = await prisma.user.findFirst({ where: { id: userId, isActive: true, role: "user" } });
    if (!child) return json({ message: "孩子账号不存在" }, 404);

    if (!(file instanceof File)) {
      return json({ message: "请上传 PDF 文件" }, 400);
    }
    if (file.size > 24 * 1024 * 1024) {
      return json({ message: "PDF 文件超过 24MB 限制" }, 413);
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return json({ message: "文件格式无效，请上传标准 PDF 扫描件" }, 400);
    }

    const fileHash = computeFileHash(buf);
    if (!force) {
      const existing = await prisma.pdfImportBatch.findFirst({
        where: { userId, fileHash, status: { in: ["processing", "review", "imported"] } },
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        return json({
          batchId: existing.id,
          status: existing.status,
          reused: true,
          message: "该 PDF 已有整理记录，已直接定位到最新批次。",
        });
      }
    }

    const inferred = inferSubjectAndUnit(file.name);
    const subject = subjectOverride || inferred.subject;
    const unit = unitOverride || inferred.unit;

    const batch = await prisma.pdfImportBatch.create({
      data: {
        userId,
        fileName: file.name,
        fileHash,
        subject,
        unit,
        status: "queued",
      },
    });

    void processPdfImportBatch(batch.id, buf);

    return json(
      {
        batchId: batch.id,
        status: "queued",
        subject,
        unit,
        message: "PDF 已接收，后台正在逐页识别错题并清理配图。",
      },
      202,
    );
  } catch (err) {
    return json(
      { message: err instanceof Error ? err.message : "PDF 上传失败" },
      500,
    );
  }
}
