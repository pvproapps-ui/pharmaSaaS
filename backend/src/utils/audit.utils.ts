import { prisma } from '../lib/prisma';
import { AuditAction } from '@prisma/client';
import { AuthRequest } from '../middleware/auth.middleware';

interface AuditParams {
  req?: AuthRequest;
  branchId?: string | null;
  userId?: string | null;
  userName?: string | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  description?: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

export async function writeAuditLog(params: AuditParams): Promise<void> {
  try {
    const branchId = params.branchId ?? params.req?.user?.branchId ?? null;
    const userId = params.userId ?? params.req?.user?.userId ?? null;
    const ipAddress = params.req?.ip ?? null;
    const userAgent = params.req?.headers['user-agent'] ?? null;

    await prisma.auditLog.create({
      data: {
        branchId,
        userId,
        userName: params.userName ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId ?? null,
        description: params.description ?? null,
        oldValues: (params.oldValues ?? undefined) as never,
        newValues: (params.newValues ?? undefined) as never,
        ipAddress,
        userAgent,
      },
    });
  } catch {
    // Audit log failure must never crash the main request
  }
}
