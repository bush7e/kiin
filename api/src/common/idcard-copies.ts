import { unlink } from 'node:fs/promises';
import { storedPath } from './files';
import { PrismaService } from './prisma.service';

/**
 * ID card photos are kept only until HR has recorded the card (user, 19 ธ.ค. 2569).
 * Deletes a photo nobody needs any more: the file first, then its row, so a file that could not be removed is tried again by the sweep.
 * A photo still attached to a visitor is left alone.
 */
export async function dropCopyIfUnused(prisma: PrismaService, copyId: number) {
  const copy = await prisma.idCardCopy.findFirst({ where: { id: copyId, visitors: { none: {} } }, select: { filePath: true } });
  if (!copy) return false;
  try {
    await unlink(storedPath(copy.filePath));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return false;
  }
  await prisma.idCardCopy.deleteMany({ where: { id: copyId, visitors: { none: {} } } });
  return true;
}

/** Hourly: photos of cards HR has already recorded, and photos taken but never saved (dialog or browser closed) after an hour. */
export async function sweepIdCardCopies(prisma: PrismaService) {
  await prisma.requestVisitor.updateMany({ where: { hrRecordedAt: { not: null }, idCardCopyId: { not: null } }, data: { idCardCopyId: null } });
  const left = await prisma.idCardCopy.findMany({ where: { visitors: { none: {} }, uploadedAt: { lt: new Date(Date.now() - 3_600_000) } }, select: { id: true } });
  let n = 0;
  for (const c of left) if (await dropCopyIfUnused(prisma, c.id)) n++;
  return n;
}
