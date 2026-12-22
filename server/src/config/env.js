const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret === 'replace-with-a-long-random-secret-in-production') {
  if (isProd) {
    throw new Error('JWT_SECRET must be set to a strong secret in production.');
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  if (nodeEnv !== 'test') {
    console.warn('[config] JWT_SECRET not set; using an ephemeral dev secret. Tokens reset on restart.');
  }
}

module.exports = {
  nodeEnv,
  isProd,
  port: Number(process.env.PORT) || 5000,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  dataFile: process.env.DATA_FILE
    ? path.resolve(process.env.DATA_FILE)
    : path.resolve(__dirname, '../../data/store.json'),
};
