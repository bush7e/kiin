-- Visitor type picks the training set on the form; VISITOR passes last until the end of the visit (user, 14 ธ.ค. 2569).
-- The data (which type maps to which set, validity per set) is applied by `npm run handover-data`.
ALTER TABLE "training_sets" ADD COLUMN "validUntilVisitEnd" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "visitor_types" ADD COLUMN "trainingSetId" INTEGER;

ALTER TABLE "visitor_types" ADD CONSTRAINT "visitor_types_trainingSetId_fkey" FOREIGN KEY ("trainingSetId") REFERENCES "training_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
