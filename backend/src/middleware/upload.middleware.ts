import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { AppError } from './error.middleware';

const uploadDir = path.resolve(config.upload.dir);
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    // Extension comes from the validated type, never from the client's filename
    cb(null, `${uuidv4()}${IMAGE_TYPES[file.mimetype]}`);
  },
});

// Raster images only: SVG can carry script and is served from our own origin
const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const fileFilter = (_req: Express.Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  if (IMAGE_TYPES[file.mimetype]) {
    cb(null, true);
  } else {
    cb(new AppError(400, 'Only JPEG, PNG, WebP or GIF images are allowed'));
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.upload.maxFileSize },
});

/** Spreadsheet uploads (CSV / XLSX) kept in memory for import */
export const uploadSheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(csv|xlsx)$/i.test(file.originalname);
    if (ok) cb(null, true);
    else cb(new AppError(400, 'Upload a .csv or .xlsx file'));
  },
});

/** Purchase bill photos / PDFs for AI reading, kept in memory (never written to disk) */
export const uploadBill = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const sheet = /\.(csv|xlsx)$/i.test(file.originalname) && ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'].includes(file.mimetype);
    if ([...Object.keys(IMAGE_TYPES), 'application/pdf'].includes(file.mimetype) || sheet) cb(null, true);
    else cb(new AppError(400, 'Upload a photo (JPG/PNG), a PDF, or an Excel/CSV of the bill'));
  },
});
