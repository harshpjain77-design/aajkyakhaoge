const crypto = require('crypto');
const store = require('../db/store');
const clock = require('./clock');
const { fail } = require('./errors');
const { hashSecret, verifySecret } = require('./seed');
const { demoMode, opsPasscode } = require('./config');
const { collegeForEmail } = require('./colleges');
const { hasMail, sendCode } = require('./mailer');

const SESSION_DAYS = 30;
const OTP_MINUTES = 10;
const db = () => store.getData().ghar;
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const safeEqual = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

// The email itself is never stored. The same email always maps to the same student,
// so a new browser or guest ID cannot be used to vote twice.
const studentKeyFor = (email) =>
  crypto.createHmac('sha256', db().identityKey).update(email.trim().toLowerCase()).digest('hex').slice(0, 32);

function startSession(role, subject) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = clock.now();
  for (const [k, s] of Object.entries(db().sessions)) if (s.expiresAt < now) delete db().sessions[k];
  db().sessions[sha(token)] = { role, subject, expiresAt: now + SESSION_DAYS * 864e5 };
  store.persist();
  return token;
}

function readSession(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer ([\w-]{20,})$/);
  if (!m) return null;
  const s = db().sessions[sha(m[1])];
  return s && s.expiresAt > clock.now() ? { ...s, key: sha(m[1]) } : null;
}

function requireRole(role) {
  return (req, _res, next) => {
    try {
      const s = readSession(req);
      if (!s || s.role !== role) fail(401, 'Please sign in to continue.');
      if (role === 'student') {
        req.student = db().students[s.subject] || fail(401, 'Please sign in to continue.');
      }
      if (role === 'provider') {
        req.provider = db().providers.find((p) => p.id === s.subject) || fail(401, 'Please sign in to continue.');
      }
      req.session = s;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function optionalStudent(req, _res, next) {
  const s = readSession(req);
  req.student = s?.role === 'student' ? db().students[s.subject] || null : null;
  next();
}

const NOT_LISTED = 'This email does not belong to a college we serve yet. You can ask us to add yours from the location menu.';

async function requestOtp(email) {
  const college = collegeForEmail(email) || fail(400, NOT_LISTED);
  if (!hasMail() && !demoMode) fail(503, 'Email delivery is not set up on this server yet.');
  const code = String(crypto.randomInt(100000, 1000000));
  db().otps[studentKeyFor(email)] = { hash: sha(code), attempts: 0, expiresAt: clock.now() + OTP_MINUTES * 6e4 };
  store.persist();
  const answer = { sent: true, collegeId: college.id };
  if (!hasMail()) return { ...answer, demoCode: code };
  try {
    await sendCode(email, code);
  } catch (err) {
    console.error('[mail]', err.message);
    fail(502, 'We could not send the email. Please try again.');
  }
  return answer;
}

function verifyStudent({ email, code }) {
  const college = collegeForEmail(email) || fail(400, NOT_LISTED);
  const key = studentKeyFor(email);
  const otp = db().otps[key];
  if (!otp || otp.expiresAt < clock.now() || otp.attempts >= 5) fail(400, 'That code has expired. Request a new one.');
  if (otp.hash !== sha(code)) {
    otp.attempts += 1;
    store.persist();
    fail(400, 'That code is not right. Check it and try again.');
  }
  delete db().otps[key];
  // The college comes from the email, never from what the browser says, so votes land on the right campus.
  const student = { key, campusId: college.id, dropPointId: college.id, address: db().students[key]?.address || '', verifiedAt: clock.iso() };
  db().students[key] = student;
  return { token: startSession('student', key), student };
}

function registerProvider(input) {
  if (db().providers.some((p) => p.phone === input.phone)) fail(409, 'This phone number is already registered. Sign in instead.');
  const provider = {
    id: `prov-${crypto.randomBytes(5).toString('hex')}`,
    phone: input.phone,
    kitchen: input.kitchen,
    ownerName: input.ownerName,
    about: input.about || '',
    collegeId: input.collegeId,
    pack: null,
    fssai: input.fssai,
    isDemo: false,
    passwordHash: hashSecret(input.password),
    status: 'PENDING',
    createdAt: clock.iso(),
  };
  db().providers.push(provider);
  return { token: startSession('provider', provider.id), provider: publicProvider(provider) };
}

function loginProvider({ phone, password }) {
  const provider = db().providers.find((p) => p.phone === phone);
  if (!provider || !verifySecret(password, provider.passwordHash)) fail(401, 'Phone number or password is not right.');
  return { token: startSession('provider', provider.id), provider: publicProvider(provider) };
}

function loginOps(passcode) {
  if (!opsPasscode) fail(503, 'Set OPS_PASSCODE on the server to enable operations sign-in.');
  if (!safeEqual(passcode, opsPasscode)) fail(401, 'That passcode is not right.');
  return { token: startSession('ops', 'ops') };
}

function endSession(req) {
  const s = readSession(req);
  if (s) {
    delete db().sessions[s.key];
    store.persist();
  }
}

const publicProvider = ({ passwordHash, ...p }) => p;

module.exports = {
  requireRole, optionalStudent, requestOtp, verifyStudent, registerProvider,
  loginProvider, loginOps, endSession, publicProvider,
};
