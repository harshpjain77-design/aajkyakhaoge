// Zero-auth guest session middleware: isolates cart, addresses, orders & favorites per browser ID
function guestSession(req, _res, next) {
  const raw = String(req.headers['x-guest-id'] || '').trim();
  const valid = /^[a-zA-Z0-9_-]{4,64}$/.test(raw);
  req.guestId = valid ? raw : 'guest-default';
  next();
}

module.exports = { guestSession };
