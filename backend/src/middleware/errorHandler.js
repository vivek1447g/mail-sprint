export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('API Error:', err?.message || err);
  }

  // Support both Zod v3 (err.errors) and Zod v4 (err.issues)
  const zodIssues = err?.name === 'ZodError' ? err.issues || err.errors || [] : null;
  if (zodIssues) {
    return res.status(400).json({
      error: 'Validation failed',
      details: zodIssues.map((e) => `${(e.path || []).join('.') || 'field'}: ${e.message}`),
    });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid ID format' });
  }

  if (err?.code === 11000) {
    return res.status(409).json({ error: 'A record with that unique value already exists.' });
  }

  if (err?.name === 'MulterError' || err?.code === 'LIMIT_FILE_SIZE') {
    const msg =
      err?.code === 'LIMIT_FILE_SIZE'
        ? 'Resume file is too large (max 5 MB).'
        : err?.message || 'File upload failed.';
    return res.status(400).json({ error: msg });
  }

  const status = Number(err?.status) || 500;
  return res.status(status).json({
    error: status >= 500 ? 'Internal server error' : err?.message || 'Request failed',
  });
}
