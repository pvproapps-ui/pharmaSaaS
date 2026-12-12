import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from './error.middleware';
import { AuthRequest } from './auth.middleware';

const KEY_RE = /^[A-Za-z0-9._:-]{8,100}$/;

/**
 * Replay protection for create endpoints. A client that may retry (flaky
 * network, offline queue) sends `Idempotency-Key: <uuid>`; the first request
 * runs, later ones with the same key get the stored response instead of
 * creating a second invoice. A key is claimed by inserting a row first, so two
 * copies arriving together cannot both run. Requests without the header behave
 * as before.
 */
export const idempotent = (scope: string) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  const key = req.header('Idempotency-Key');
  if (!key || !req.user) return next();
  if (!KEY_RE.test(key)) return next(new AppError(400, 'Idempotency-Key must be 8–100 letters, digits or . _ : -'));
  const userId = req.user.userId;

  try {
    await prisma.idempotencyKey.create({ data: { userId, scope, key } });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) return next(e);
    const prev = await prisma.idempotencyKey.findUnique({ where: { userId_scope_key: { userId, scope, key } } });
    if (prev && prev.status > 0) {
      res.setHeader('Idempotent-Replay', 'true');
      return res.status(prev.status).json(prev.response);
    }
    return next(new AppError(409, 'This request is still being processed — wait a moment and check before retrying'));
  }

  // Keep the response of a successful first run; free the key if it failed so a retry can run
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    const status = res.statusCode;
    const store = status < 300
      ? prisma.idempotencyKey.update({ where: { userId_scope_key: { userId, scope, key } }, data: { status, response: body as Prisma.InputJsonValue } })
      : prisma.idempotencyKey.delete({ where: { userId_scope_key: { userId, scope, key } } });
    // Save before replying so an immediate retry already finds the stored result
    store.catch(() => { /* best effort: the original response still goes out */ }).finally(() => json(body));
    return res;
  };
  return next();
};
