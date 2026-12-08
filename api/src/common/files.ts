import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { diskStorage } from 'multer';

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? './uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

/** Multer options shared by every upload endpoint: 10 MB, office/pdf/images only. */
export const uploadOptions = {
  storage: diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req: unknown, file: Express.Multer.File, cb: (e: Error | null, ok: boolean) => void) => {
    if (ALLOWED.includes(file.mimetype)) cb(null, true);
    else cb(new BadRequestException('รองรับเฉพาะไฟล์ PDF, รูปภาพ, Word และ Excel'), false);
  },
};

/** Multer reads multipart filenames as latin1; Thai names need re-decoding. */
export function originalName(file: Express.Multer.File) {
  return Buffer.from(file.originalname, 'latin1').toString('utf8');
}

export function storedPath(fileName: string) {
  return path.join(UPLOAD_DIR, path.basename(fileName));
}

/** สำเนาบัตรประชาชน: images only (they are read by OCR), 10 MB. */
export const idCardCopyOptions = {
  storage: diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, 'idcard-' + randomUUID() + (path.extname(file.originalname).toLowerCase() || '.jpg')),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req: unknown, file: Express.Multer.File, cb: (e: Error | null, ok: boolean) => void) => {
    if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new BadRequestException('แนบสำเนาบัตรเป็นรูปภาพ (JPG, PNG) — ถ่ายรูปหรือสแกนเป็นรูปได้'), false);
  },
};
