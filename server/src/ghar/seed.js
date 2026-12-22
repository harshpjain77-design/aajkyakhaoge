const crypto = require('crypto');
const { demoMode } = require('./config');

function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(secret, salt, 32).toString('hex')}`;
}

function verifySecret(secret, stored) {
  const [salt, hash] = String(stored).split(':');
  const a = crypto.scryptSync(secret, salt, 32);
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const demoProvider = (id, phone, kitchen, about) => ({
  id, phone, kitchen, about, collegeId: 'iit-bombay', pack: { meals: 5, price: 450, cap: 120, validDays: 14, active: true }, ownerName: 'Demo owner', fssai: null, isDemo: true,
  passwordHash: hashSecret('demo1234'), status: 'APPROVED', createdAt: new Date().toISOString(),
});

function createGharSeed() {
  return {
    version: 2,
    // Keys the one-way hash that stands in for a student's email.
    identityKey: crypto.randomBytes(32).toString('hex'),
    sessions: {},
    otps: {},
    students: {},
    providers: demoMode
      ? [
          demoProvider('prov-annapurna', '9000000001', 'Annapurna Mess', 'Everyday veg thalis and khichdi'),
          demoProvider('prov-aai', '9000000002', "Aai's Tiffin", 'Home-style Maharashtrian tiffin'),
        ]
      : [],
    colleges: [], // colleges students asked us to add
    passes: [], // meal packs students bought
    reports: {},
    dishes: {},
    menus: [],
    orders: [],
    votes: {}, // starts empty on purpose: rankings only ever come from delivered orders
    extractions: {},
    views: {},
    counters: { picksViews: 0, votesRejected: 0 },
    containsSimulatedVotes: false,
  };
}

module.exports = { createGharSeed, hashSecret, verifySecret };
