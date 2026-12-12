import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';

/**
 * Validate and replace req.body with the parsed result.
 *
 * Multipart forms send blank inputs as ''. On create those mean "not provided"
 * (undefined); on update (`emptyAs: 'null'`) they mean "clear this field".
 */
export const validate = (schema: ZodSchema, opts: { emptyAs?: 'undefined' | 'null' } = {}) => {
  const empty = opts.emptyAs === 'null' ? null : undefined;
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? Object.fromEntries(Object.entries(req.body).map(([k, v]) => [k, v === '' ? empty : v]))
        : req.body;
      req.body = schema.parse(body);
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        const messages = err.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
        return res.status(400).json({ success: false, message: messages });
      }
      return next(err);
    }
  };
};
