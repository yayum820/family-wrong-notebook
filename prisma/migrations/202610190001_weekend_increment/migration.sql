ALTER TABLE "User" ADD COLUMN "learningProfile" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "cleanImageUrl" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "reviewCard" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "explanationHistory" TEXT;
ALTER TABLE "FamilyExercise" ADD COLUMN "imageMode" TEXT NOT NULL DEFAULT 'independent';
ALTER TABLE "FamilyExercise" ADD COLUMN "imageSnapshot" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "User" ADD COLUMN "curriculumOverrides" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "reviewHistory" TEXT;
