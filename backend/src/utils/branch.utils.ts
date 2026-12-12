import { AuthRequest } from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';

/**
 * Resolve the branch a request operates on. Branch users are always pinned to
 * their own branch; a master admin must name one with ?branchId=.
 */
export const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN') {
    if (req.query.branchId) return String(req.query.branchId);
    throw new AppError(400, 'Select a branch (branchId query parameter is required)');
  }
  if (!req.user?.branchId) throw new AppError(403, 'No branch assigned to this user');
  return req.user.branchId;
};

/**
 * Inclusive date range from ?from=&to= query values. A bare date for `to`
 * (YYYY-MM-DD) covers that whole day rather than stopping at midnight.
 */
export const dateRange = (from?: unknown, to?: unknown): { gte?: Date; lte?: Date } | undefined => {
  if (!from && !to) return undefined;
  const range: { gte?: Date; lte?: Date } = {};
  if (from) range.gte = new Date(String(from));
  if (to) {
    const end = new Date(String(to));
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(to))) end.setHours(23, 59, 59, 999);
    range.lte = end;
  }
  return range;
};
