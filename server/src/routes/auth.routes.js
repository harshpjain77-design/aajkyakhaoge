const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const store = require('../db/store');
const { jwtSecret, jwtExpiresIn, nodeEnv } = require('../config/env');
const { requireAuth, sanitizeUser } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: nodeEnv === 'test' ? 500 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address.'),
  mobile: z.string().trim().regex(/^\d{10}$/, 'Mobile number must be exactly 10 digits.'),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or 10-digit mobile number.'),
  password: z.string().min(1, 'Password is required.'),
});

function signToken(userId) {
  return jwt.sign({ sub: userId }, jwtSecret, { expiresIn: jwtExpiresIn });
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const data = store.getData();

    if (data.users.some((u) => u.email === parsed.email)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    if (data.users.some((u) => u.mobile === parsed.mobile)) {
      return res.status(409).json({ error: 'An account with this mobile number already exists.' });
    }

    const passwordHash = await bcrypt.hash(parsed.password, 10);
    const user = {
      id: `user-${crypto.randomUUID()}`,
      name: parsed.name,
      email: parsed.email,
      mobile: parsed.mobile,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    data.users.push(user);
    store.persist();

    const token = signToken(user.id);
    return res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const identifier = parsed.identifier.toLowerCase();
    const data = store.getData();

    const user = data.users.find(
      (u) => u.email === identifier || u.mobile === parsed.identifier
    );

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const validPassword = await bcrypt.compare(parsed.password, user.passwordHash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const token = signToken(user.id);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
