ALTER TABLE "training_questions" ADD COLUMN "image" TEXT,
ADD COLUMN "choiceImages" TEXT[] DEFAULT ARRAY[]::TEXT[];
