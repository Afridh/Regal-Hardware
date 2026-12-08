export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Wrap an async route handler so rejections reach the error middleware. */
export const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err, _req, res, _next) {
  // postgres unique violation
  if (err.code === '23505') return res.status(409).json({ error: 'Duplicate value: ' + (err.detail || err.constraint) });
  if (err.code === '23503') return res.status(409).json({ error: 'Record is referenced by other data and cannot be deleted' });
  const status = err.status || 500;
  // A server fault is logged for us but never described to the browser — its message can carry
  // SQL fragments, file paths or other internals. Only the deliberate 4xx messages reach the client.
  if (status >= 500) { console.error(err); return res.status(status).json({ error: 'Something went wrong. Please try again, or ring the shop.' }); }
  res.status(status).json({ error: err.message || 'Request failed', details: err.details });
}
