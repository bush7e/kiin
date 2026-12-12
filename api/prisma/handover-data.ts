/**
 * FIRST-TIME setup on a NEW server (DEPLOY.md §5), after `prisma migrate deploy` + `npm run seed`:   npm run handover-data
 * Brings over what the migrations cannot carry:
 *   - the two company PDFs (FM-51110-60, SD-50000-100) → documents page
 *   - the safety-training content as it is in the dev system (4 quizzes, 25 questions with pictures, 5 sets, video links, rules text)
 *   - the agreed starting switches (user, 12 ธ.ค. 2569): all 5 training sets ON, จป. approval step ON (both can be switched off in the app)
 * Files come from prisma/handover-data/files and are copied into UPLOAD_DIR (default ./uploads).
 * Refuses to run once the system has requests (it would overwrite training edits) — set HANDOVER_FORCE=1 to run anyway.
 */
import { PrismaClient } from '@prisma/client';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const prisma = new PrismaClient();
const root = path.join(__dirname, 'handover-data');
const uploads = path.resolve(process.env.UPLOAD_DIR ?? './uploads');

type Data = {
  documents: { title: string; docCode: string | null; revision: string | null; fileName: string; filePath: string; mimeType: string; category: 'FORM' | 'PROCEDURE'; isActive: boolean }[];
  training: {
    quizzes: { id: number; name: string; passScore: number; answersConfirmed: boolean }[];
    questions: { quizId: number; seq: number; text: string; choices: string[]; image: string | null; choiceImages: string[]; correctIndex: number }[];
    sets: { id: number; name: string; description: string | null; rulesTitle: string | null; rulesText: string | null; videoUrl: string | null; quizId: number | null; validDays: number; sortOrder: number }[];
  };
};

async function main() {
  if ((await prisma.request.count()) > 0 && process.env.HANDOVER_FORCE !== '1') {
    console.log('This system already has requests — not touching training content. (HANDOVER_FORCE=1 to run anyway.)');
    return;
  }
  const data = JSON.parse(readFileSync(path.join(root, 'data.json'), 'utf8')) as Data;
  mkdirSync(uploads, { recursive: true });
  const copy = (name: string) => {
    const from = path.join(root, 'files', name);
    if (!existsSync(from)) throw new Error(`missing file ${name}`);
    copyFileSync(from, path.join(uploads, name));
  };

  for (const d of data.documents) {
    copy(d.filePath);
    const found = d.docCode ? await prisma.document.findFirst({ where: { docCode: d.docCode } }) : null;
    if (found) await prisma.document.update({ where: { id: found.id }, data: d });
    else await prisma.document.create({ data: d });
  }
  console.log(`documents: ${data.documents.length}`);

  const t = data.training;
  for (const q of t.questions) for (const f of [q.image, ...q.choiceImages]) if (f) copy(f);
  await prisma.$transaction(async (tx) => {
    // replace the migration's starter content with the dev system's current content (same ids, so the sets keep pointing at the right quiz)
    await tx.trainingSet.deleteMany();
    await tx.trainingQuestion.deleteMany();
    await tx.trainingQuiz.deleteMany();
    await tx.trainingQuiz.createMany({ data: t.quizzes });
    await tx.trainingQuestion.createMany({ data: t.questions });
    await tx.trainingSet.createMany({ data: t.sets.map((s) => ({ ...s, isActive: true })) });
    // explicit ids were used, so move the id counters past them
    for (const table of ['training_quizzes', 'training_sets']) {
      await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), (SELECT COALESCE(MAX(id), 1) FROM "${table}"))`);
    }
  });
  console.log(`training: ${t.quizzes.length} quizzes, ${t.questions.length} questions, ${t.sets.length} sets (all on)`);

  await prisma.systemSetting.upsert({ where: { key: 'workflow.safetyStep' }, create: { key: 'workflow.safetyStep', value: 'on' }, update: { value: 'on' } });
  console.log('จป. approval step: on');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
