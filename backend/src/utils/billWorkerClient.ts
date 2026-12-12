import { fork, ChildProcess } from 'child_process';
import path from 'path';
import { AppError } from '../middleware/error.middleware';
import type { LocalRead } from './localBillReader';

/**
 * Runs free bill reading in a long-lived child process (OCR engine stays warm).
 * If the child crashes or a bill takes too long, the job fails cleanly and a
 * fresh child is started for the next bill.
 */
const TIMEOUT_MS = 120_000;
let child: ChildProcess | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: LocalRead) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

function failAll(message: string) {
  for (const [id, p] of pending) { clearTimeout(p.timer); p.reject(new AppError(422, message)); pending.delete(id); }
}

function getChild(): ChildProcess {
  if (child && child.connected) return child;
  // Same file type as this one: .ts under tsx (tests, dev), .js in the build
  const file = path.join(__dirname, `localBillWorker${path.extname(__filename)}`);
  const c = fork(file, [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  c.on('message', (m: { id: number; ok: boolean; result?: LocalRead; status?: number; message?: string }) => {
    const p = pending.get(m.id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(m.id);
    if (m.ok) p.resolve(m.result!);
    else p.reject(new AppError(m.status ?? 422, m.message ?? 'The bill could not be read'));
  });
  c.on('exit', () => {
    if (child === c) child = null;
    failAll('Reading the bill failed — please try again, or upload a clearer photo or the original PDF');
  });
  child = c;
  return c;
}

export function readBillInWorker(file: { buffer: Buffer; mimetype: string; originalname?: string }): Promise<LocalRead> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new AppError(422, 'Reading this bill took too long — try a smaller or clearer file'));
      child?.kill('SIGKILL');
    }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    getChild().send({ id, buffer: file.buffer.toString('base64'), mimetype: file.mimetype, originalname: file.originalname });
  });
}
