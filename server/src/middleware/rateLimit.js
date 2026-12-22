const { HttpError } = require('../ghar/errors');

/** Fixed-window limiter held in memory. Use a shared store such as Redis when running more than one server. */
function rateLimit({ windowMs, max, name }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, h] of hits) if (h.resetAt < now) hits.delete(k);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = `${name}:${req.session?.subject || req.ip}`;
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.resetAt < now) hits.set(key, (h = { count: 0, resetAt: now + windowMs }));
    h.count += 1;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return next(new HttpError(429, 'Too many attempts. Please wait a moment and try again.'));
    }
    return next();
  };
}
module.exports = { rateLimit };
