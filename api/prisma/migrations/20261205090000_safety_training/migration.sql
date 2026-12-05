-- CreateEnum
CREATE TYPE "TrainingMethod" AS ENUM ('QUIZ', 'MANUAL');

-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "trainingSetId" INTEGER;

-- CreateTable
CREATE TABLE "training_quizzes" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "passScore" INTEGER NOT NULL,
    "answersConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_questions" (
    "id" SERIAL NOT NULL,
    "quizId" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "choices" TEXT[],
    "correctIndex" INTEGER NOT NULL,

    CONSTRAINT "training_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_sets" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "rulesTitle" TEXT,
    "rulesText" TEXT,
    "videoUrl" TEXT,
    "quizId" INTEGER,
    "validDays" INTEGER NOT NULL DEFAULT 365,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_views" (
    "id" SERIAL NOT NULL,
    "setId" INTEGER NOT NULL,
    "requestId" INTEGER,
    "userId" INTEGER NOT NULL,
    "rulesAckAt" TIMESTAMP(3),
    "videoEndedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_attempts" (
    "id" SERIAL NOT NULL,
    "setId" INTEGER NOT NULL,
    "idCardNo" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "method" "TrainingMethod" NOT NULL DEFAULT 'QUIZ',
    "requestId" INTEGER,
    "viewId" INTEGER,
    "userId" INTEGER NOT NULL,
    "score" INTEGER,
    "total" INTEGER,
    "passed" BOOLEAN NOT NULL,
    "answers" JSONB,
    "note" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATE,

    CONSTRAINT "training_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "training_questions_quizId_seq_idx" ON "training_questions"("quizId", "seq");

-- CreateIndex
CREATE INDEX "training_attempts_idCardNo_setId_idx" ON "training_attempts"("idCardNo", "setId");

-- CreateIndex
CREATE INDEX "training_attempts_requestId_idx" ON "training_attempts"("requestId");

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_trainingSetId_fkey" FOREIGN KEY ("trainingSetId") REFERENCES "training_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "training_quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_sets" ADD CONSTRAINT "training_sets_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "training_quizzes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_setId_fkey" FOREIGN KEY ("setId") REFERENCES "training_sets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_attempts" ADD CONSTRAINT "training_attempts_setId_fkey" FOREIGN KEY ("setId") REFERENCES "training_sets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_attempts" ADD CONSTRAINT "training_attempts_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_attempts" ADD CONSTRAINT "training_attempts_viewId_fkey" FOREIGN KEY ("viewId") REFERENCES "training_views"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_attempts" ADD CONSTRAINT "training_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

