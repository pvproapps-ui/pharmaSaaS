import { Response, NextFunction } from 'express';
import { InsightStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';
import { refreshInsights } from '../utils/insights';
import { askAssistant, assistantConfigured } from '../utils/assistant';

const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;

/** GET /insights?status=OPEN */
export const listInsights = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const status = String(req.query.status ?? 'OPEN').toUpperCase();
    const where = status === 'ALL' ? { branchId } : { branchId, status: status as InsightStatus };
    const rows = await prisma.insight.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 200 });
    rows.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
    const counts = await prisma.insight.groupBy({ by: ['status'], where: { branchId }, _count: true });
    return res.json({ success: true, data: rows, meta: { counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) } });
  } catch (err) {
    return next(err);
  }
};

/** POST /insights/refresh — run the rules now (they also run nightly) */
export const runInsights = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await refreshInsights(getBranchId(req));
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

/** PATCH /insights/:id { status: REVIEWED | RESOLVED | DISMISSED | OPEN, note } */
export const updateInsight = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const status = String(req.body?.status ?? '').toUpperCase() as InsightStatus;
    if (!Object.values(InsightStatus).includes(status)) return next(new AppError(400, 'Unknown status'));
    const ins = await prisma.insight.findFirst({ where: { id: req.params.id, branchId } });
    if (!ins) return next(new AppError(404, 'Insight not found'));
    const updated = await prisma.insight.update({
      where: { id: ins.id },
      data: { status, note: req.body?.note ? String(req.body.note).slice(0, 500) : ins.note, reviewedById: req.user!.userId, reviewedAt: new Date() },
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'Insight', entityId: ins.id, description: `Insight "${ins.title}" marked ${status.toLowerCase()}` });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
};

/** GET /assistant/status */
export const assistantStatus = (_req: AuthRequest, res: Response) => res.json({ success: true, data: { configured: assistantConfigured() } });

/** POST /assistant/ask { question, history? } */
export const ask = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const question = String(req.body?.question ?? '').trim();
    if (question.length < 3) return next(new AppError(400, 'Ask a question'));
    if (question.length > 1000) return next(new AppError(400, 'Keep the question under 1,000 characters'));
    const history = Array.isArray(req.body?.history)
      ? (req.body.history as { role: string; content: string }[])
        .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .map((h) => ({ role: h.role as 'user' | 'assistant', content: h.content }))
      : [];
    // The conversation must alternate and start with the user
    while (history.length && history[0].role !== 'user') history.shift();
    if (history.length && history[history.length - 1].role !== 'assistant') history.pop();
    const result = await askAssistant({ branchId, userId: req.user!.userId, role: req.user!.role, question, history });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};
