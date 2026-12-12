import { Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
  }

  // Malformed JSON body / oversized payload / bad upload
  const status = (err as { status?: number; type?: string }).status;
  if (status === 400 || status === 413 || err.name === 'MulterError') {
    return res.status(status === 413 ? 413 : 400).json({ success: false, message: err.message || 'Invalid request' });
  }

  // Prisma validation errors are caused by bad input, not server faults
  if (err.constructor.name === 'PrismaClientValidationError') {
    console.error('Validation error:', err.message.split('\n').slice(-3).join(' '));
    return res.status(400).json({ success: false, message: 'Invalid or missing fields in request' });
  }

  // Prisma known errors
  if (err.constructor.name === 'PrismaClientKnownRequestError') {
    const prismaErr = err as unknown as { code: string; meta?: { target?: string[] } };
    if (prismaErr.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: `Duplicate value for: ${prismaErr.meta?.target?.join(', ')}`,
      });
    }
    if (prismaErr.code === 'P2003' || prismaErr.code === 'P2014') {
      return res.status(409).json({
        success: false,
        message: 'This record is linked to existing transactions and cannot be deleted. Deactivate it instead.',
      });
    }
    if (prismaErr.code === 'P2025') {
      return res.status(404).json({
        success: false,
        message: 'Record not found',
      });
    }
  }

  console.error('Unhandled error:', err);
  return res.status(500).json({
    success: false,
    message: 'Internal server error',
  });
};
