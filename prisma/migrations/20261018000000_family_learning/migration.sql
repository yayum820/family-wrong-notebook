ALTER TABLE "ErrorItem" ADD COLUMN "sourceImageUrl" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "contextText" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "contextImages" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "teacherAnswer" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "textbook" TEXT;
CREATE TABLE "FamilyExercise" (
 "id" TEXT NOT NULL PRIMARY KEY, "errorItemId" TEXT NOT NULL,
 "questionText" TEXT NOT NULL, "answerText" TEXT NOT NULL, "analysis" TEXT NOT NULL,
 "target" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'draft', "model" TEXT,
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "FamilyExercise_errorItemId_fkey" FOREIGN KEY ("errorItemId") REFERENCES "ErrorItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FamilyExercise_errorItemId_createdAt_idx" ON "FamilyExercise"("errorItemId", "createdAt");
CREATE TABLE "FamilyAttempt" (
 "id" TEXT NOT NULL PRIMARY KEY, "errorItemId" TEXT NOT NULL, "exerciseId" TEXT,
 "userId" TEXT NOT NULL, "answerText" TEXT NOT NULL, "answerImageUrl" TEXT,
 "usedHint" BOOLEAN NOT NULL DEFAULT false, "verdict" TEXT NOT NULL DEFAULT 'pending',
 "confirmedVerdict" TEXT, "feedback" TEXT, "model" TEXT,
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "FamilyAttempt_errorItemId_fkey" FOREIGN KEY ("errorItemId") REFERENCES "ErrorItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "FamilyAttempt_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "FamilyExercise" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "FamilyAttempt_errorItemId_createdAt_idx" ON "FamilyAttempt"("errorItemId", "createdAt");
