const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config/env');
const store = require('../db/store');

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  try {
    const payload = jwt.verify(token, jwtSecret);
    const user = store.getData().users.find((u) => u.id === payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'User session is no longer valid.' });
    }
    req.user = sanitizeUser(user);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token. Please log in again.' });
  }
}

module.exports = {
  requireAuth,
  sanitizeUser,
};
