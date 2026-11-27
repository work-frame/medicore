// Checks req.body against a zod schema. On success req.body is replaced with the parsed,
// trimmed data, so route code only ever sees validated values. Unknown fields are dropped.

import { AppError } from '../errors.js';

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || '(body)',
        message: issue.message,
      }));
      return next(new AppError(400, 'VALIDATION_ERROR', 'Some fields are missing or invalid.', details));
    }
    req.body = result.data;
    return next();
  };
}
