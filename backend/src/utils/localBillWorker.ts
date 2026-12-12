/**
 * Child process that reads bills (OCR / PDF / spreadsheet). Kept out of the API
 * process so a crash or runaway OCR job can never take the server down.
 */
import { readBillLocally } from './localBillReader';

interface Job { id: number; buffer: string; mimetype: string; originalname?: string }

process.on('message', async (job: Job) => {
  try {
    const result = await readBillLocally({ buffer: Buffer.from(job.buffer, 'base64'), mimetype: job.mimetype, originalname: job.originalname });
    process.send?.({ id: job.id, ok: true, result });
  } catch (e) {
    const err = e as { statusCode?: number; message?: string };
    process.send?.({ id: job.id, ok: false, status: err.statusCode ?? 422, message: err.message ?? 'The bill could not be read' });
  }
});
