const { ZodError } = require('zod');
const { HttpError } = require('../ghar/errors');

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: err.issues[0]?.message || 'Invalid request payload.',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  const status = err.status || 500;
  if (status >= 500) {
    console.error('[server error]', err);
  }
  return res.status(status).json({
    error: status >= 500 ? 'Internal server error.' : err.message,
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
