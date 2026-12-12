import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtPayload } from '../utils/jwt.utils';
import { AppError } from './error.middleware';

export interface AuthRequest extends Request {
  user?: JwtPayload;
}

export const authenticate = (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return next(new AppError(401, 'No token provided'));
  }
  const token = authHeader.split(' ')[1];
  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch {
    return next(new AppError(401, 'Invalid or expired token'));
  }
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions'));
    }
    return next();
  };
};

/** Ensures branch-scoped users can only access their own branch */
export const requireBranch = (req: AuthRequest, _res: Response, next: NextFunction) => {
  if (req.user?.role === 'MASTER_ADMIN') return next();
  if (!req.user?.branchId) {
    return next(new AppError(403, 'No branch assigned to this user'));
  }
  return next();
};

/** Role hierarchy — a user may only manage users strictly below their own rank */
export const ROLE_RANK: Record<string, number> = { MASTER_ADMIN: 4, BRANCH_ADMIN: 3, MANAGER: 2, SALESMAN: 1 };

/** True when the caller may read/write data for the given branch */
export const canAccessBranch = (req: AuthRequest, branchId: string | undefined | null): boolean =>
  req.user?.role === 'MASTER_ADMIN' || (!!branchId && req.user?.branchId === branchId);

/** Route guard for /:id or /:branchId params that name a branch */
export const requireOwnBranchParam = (param: string) =>
  (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!canAccessBranch(req, req.params[param])) {
      return next(new AppError(403, 'You do not have access to this branch'));
    }
    return next();
  };

export const ADMIN_ROLES = ['MASTER_ADMIN', 'BRANCH_ADMIN'] as const;
export const MANAGER_ROLES = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'] as const;
