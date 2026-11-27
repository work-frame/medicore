// Route parameters such as /api/visits/:id arrive as text. A value that is not a
// positive whole number can never match a row, so it gets a plain 404.

import { AppError } from '../errors.js';

export function idParam(value, label = 'Record') {
  if (!/^[1-9]\d{0,17}$/.test(String(value))) {
    throw new AppError(404, 'NOT_FOUND', `${label} not found.`);
  }
  return Number(value);
}
