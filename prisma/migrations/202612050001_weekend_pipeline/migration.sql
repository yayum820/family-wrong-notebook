-- AlterTable
ALTER TABLE "ErrorItem" ADD COLUMN "unit" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "topicTag" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "errorPattern" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "weekendStage" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ErrorItem" ADD COLUMN "nextWeekendAt" DATETIME;
ALTER TABLE "ErrorItem" ADD COLUMN "sourcePdfHash" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "sourcePage" INTEGER;
ALTER TABLE "ErrorItem" ADD COLUMN "batchId" TEXT;

-- CreateTable
CREATE TABLE "PdfImportBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "unit" TEXT,
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "processedPages" INTEGER NOT NULL DEFAULT 0,
    "extractedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "errorMessage" TEXT,
    "candidatesJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "WeekendPaper" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "issueNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "targetMinutes" INTEGER NOT NULL DEFAULT 30,
    "totalCount" INTEGER NOT NULL DEFAULT 10,
    "itemsJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'generated',
    "gradedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "ErrorItem_userId_weekendStage_nextWeekendAt_idx" ON "ErrorItem"("userId", "weekendStage", "nextWeekendAt");

-- CreateIndex
CREATE INDEX "ErrorItem_sourcePdfHash_idx" ON "ErrorItem"("sourcePdfHash");

-- CreateIndex
CREATE INDEX "PdfImportBatch_userId_createdAt_idx" ON "PdfImportBatch"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PdfImportBatch_userId_fileHash_idx" ON "PdfImportBatch"("userId", "fileHash");

-- CreateIndex
CREATE INDEX "WeekendPaper_userId_createdAt_idx" ON "WeekendPaper"("userId", "createdAt");
