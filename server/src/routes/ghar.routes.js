const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
const { z } = require('zod');
const store = require('../db/store');
const clock = require('../ghar/clock');
const auth = require('../ghar/auth');
const svc = require('../ghar/service');
const { readMenuPhoto } = require('../ghar/menuReader');
const { fail, HttpError } = require('../ghar/errors');
const picks = require('../ghar/picks');
const board = require('../ghar/board');
const payments = require('../ghar/payments');
const { savedAddresses } = require('../ghar/liveKitchens');
const { allColleges, publicCollege, placeName, collegeInAddress, requestCollege, reviewCollege, findCollege } = require('../ghar/colleges');
const { SETTINGS, SLOT_TYPES, demoMode } = require('../ghar/config');
const { getSessionFromReq } = require('./swiggy.routes');
const { rateLimit } = require('../middleware/rateLimit');
const { dataFile, nodeEnv } = require('../config/env');

const router = express.Router();
const student = auth.requireRole('student');
const provider = auth.requireRole('provider');
const ops = auth.requireRole('ops');

const scale = nodeEnv === 'test' ? 100 : 1;
const limitAuth = rateLimit({ name: 'auth', windowMs: 10 * 6e4, max: 30 * scale });
const limitOrder = rateLimit({ name: 'order', windowMs: 6e4, max: 30 * scale });
const limitVote = rateLimit({ name: 'vote', windowMs: 6e4, max: 20 * scale });
const limitUpload = rateLimit({ name: 'upload', windowMs: 10 * 6e4, max: 20 * scale });
const limitHandover = rateLimit({ name: 'handover', windowMs: 6e4, max: 60 * scale });

const handle = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(req, res));
  } catch (err) {
    next(err);
  }
};

const text = (max, label) => z.string().trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);
const email = z.string().trim().toLowerCase().email('Enter a valid college email.');
const phone = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number.');

/* ---------- Shared ---------- */

router.get('/config', (_req, res) => {
  const today = clock.today();
  res.json({
    settings: SETTINGS,
    slots: SLOT_TYPES,
    colleges: allColleges().map(publicCollege),
    demoMode,
    payments: payments.live() ? 'razorpay' : 'simulated',
    now: clock.now(),
    dates: Array.from({ length: SETTINGS.publishAheadDays + 1 }, (_, i) => clock.addDays(today, i)),
  });
});

router.post('/logout', (req, res) => {
  auth.endSession(req);
  res.json({ ok: true });
});

/* ---------- Student ---------- */

router.post('/student/code', limitAuth, handle((req) => auth.requestOtp(z.object({ email }).parse(req.body).email)));

const publicStudent = (st) => ({ collegeId: st.campusId, address: st.address || '', ...picks.badgeFor(st) });

router.post('/student/verify', limitAuth, handle((req) => {
  const { token, student: s } = auth.verifyStudent(z.object({ email, code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') }).parse(req.body));
  return { token, student: publicStudent(s) };
}));

router.get('/me', student, handle((req) => ({ student: publicStudent(req.student) })));

router.delete('/me', student, handle((req) => {
  svc.deleteStudent(req.student);
  return { deleted: true };
}));

const coord = { lat: z.number().min(6).max(38), lng: z.number().min(68).max(98) }; // India
router.post('/colleges/request', limitAuth, handle((req) => {
  requestCollege(z.object({
    name: text(80, 'College name'), area: text(60, 'Area'), city: text(40, 'City'),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit PIN code.'),
    emailDomain: z.string().trim().toLowerCase().regex(/^(?!gmail\.|yahoo\.|outlook\.|hotmail\.)[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Enter your college email domain, for example iitb.ac.in.'),
    ...coord,
  }).parse(req.body));
  return { ok: true };
}));

// A signed-in student is always at their own college. Anyone else can look around.
const placeOf = (req) => req.student?.dropPointId || String(req.query.collegeId || '');

router.get('/menus', auth.optionalStudent, handle((req) => ({
  menus: svc.listMenus({
    collegeId: placeOf(req), student: req.student, nearby: req.query.nearby === '1',
    hideSamples: req.query.live === '1' && Boolean(getSessionFromReq(req).session),
  }),
})));

const swiggySession = (req) => getSessionFromReq(req).session || fail(401, 'Connect Swiggy to see real restaurants near your college.');
const viaSwiggy = async (fn) => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.warn('[swiggy]', err.message);
    if (err.status === 429) return fail(429, 'Swiggy is busy. Wait a few seconds and try again.');
    return fail(err.status === 401 ? 401 : 502, err.status === 401 ? 'Your Swiggy connection has ended. Connect again.' : 'Swiggy could not answer. Try again in a minute.');
  }
};
const limitLive = rateLimit({ name: 'live', windowMs: 6e4, max: 20 * scale });
router.get('/live-menus', auth.optionalStudent, limitLive, handle((req) => viaSwiggy(() => {
  const session = swiggySession(req);
  const { slot, date } = z.object({ slot: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
  const today = clock.today();
  if (date < today || date > clock.addDays(today, SETTINGS.publishAheadDays)) fail(400, 'Choose today or one of the next days.');
  return svc.listLiveMenus(session, { collegeId: placeOf(req), slotId: slot, date, student: req.student });
})));
// Matches saved Swiggy addresses to colleges. The address text goes to its owner's screen and is not stored.
router.get('/swiggy-addresses', limitLive, handle((req) => viaSwiggy(async () => ({
  addresses: (await savedAddresses(swiggySession(req))).map((a) => {
    const c = collegeInAddress(a.text);
    return { ...a, college: c ? { id: c.id, place: placeName(c) } : null };
  }),
}))));

router.get('/suggestions', auth.optionalStudent, handle((req) =>
  picks.suggest({ student: req.student, collegeId: placeOf(req), query: String(req.query.q || '').slice(0, 120) })));

const holdSchema = z.object({
  menuId: z.string(),
  source: z.enum(['menu', 'picks']).default('menu'),
  items: z.array(z.object({ itemId: z.string(), quantity: z.number().int().min(1).max(5) })).min(1, 'Add at least one item.').max(SETTINGS.maxItemsPerMenu),
});
router.post('/orders', student, limitOrder, handle((req, res) => {
  const order = svc.createHold(req.student, holdSchema.parse(req.body));
  res.status(201);
  return { order };
}));
router.get('/orders', student, handle((req) => ({ orders: svc.listOrders(req.student) })));
router.get('/orders/:id', student, handle((req) => ({ order: svc.orderView(svc.ownOrder(req.student, req.params.id)) })));
const proofSchema = z.object({ paymentId: z.string().max(100), signature: z.string().regex(/^[a-f0-9]{64}$/) }).optional();
router.patch('/orders/:id', student, limitOrder, handle((req) => ({
  order: svc.setMode(req.student, req.params.id, z.object({ mode: z.enum(['DROP', 'PICKUP', 'DELIVERY']), address: z.string().trim().max(120).default('') }).parse(req.body)),
})));
router.post('/orders/:id/payment', student, limitOrder, handle((req) => svc.startPayment(req.student, req.params.id)));
router.post('/orders/:id/pay', student, limitOrder, handle((req) => ({
  order: svc.payOrder(req.student, req.params.id, z.object({
    method: z.enum(['UPI', 'CARD', 'WALLET', 'RAZORPAY']).default('UPI'), passId: z.string().optional(), proof: proofSchema,
  }).parse(req.body)),
})));
router.post('/orders/:id/release', student, handle((req) => {
  svc.releaseHold(req.student, req.params.id);
  return { ok: true };
}));
router.post('/orders/:id/cancel', student, limitOrder, handle((req) => ({ order: svc.cancelOrder(req.student, req.params.id) })));
router.post('/orders/:id/substitution', student, handle((req) => {
  const { accept } = z.object({ accept: z.boolean() }).parse(req.body);
  return { order: svc.answerSubstitution(req.student, req.params.id, accept) };
}));

const answer = z.boolean().nullable().optional();
const reviewPhoto = z.string().regex(/^\/api\/ghar\/photos\/food-[a-f0-9]{12}\.(jpg|png|webp)$/).nullish();
const feedbackSchema = z.object({
  votes: z.array(
    z.object({ dishId: z.string(), worth: answer, filling: answer, reorder: answer, text: z.string().trim().max(240, 'Keep the review under 240 characters.').default(''), photo: reviewPhoto })
      .refine((v) => [v.worth, v.filling, v.reorder].some((a) => typeof a === 'boolean'), 'Answer at least one question.')
  ).min(1).max(SETTINGS.maxItemsPerMenu),
});
router.post('/orders/:id/feedback', student, limitVote, handle((req) => ({
  order: picks.submitFeedback(req.student, req.params.id, feedbackSchema.parse(req.body).votes),
})));

router.get('/picks', auth.optionalStudent, handle((req) => {
  const maxTotal = req.query.maxTotal === undefined ? undefined : z.coerce.number().min(1).max(5000).parse(req.query.maxTotal);
  const own = placeOf(req);
  const result = picks.getPicks({ collegeId: String(req.query.showing || own), fromId: own, maxTotal });
  if (req.query.opened === '1') {
    store.getData().ghar.counters.picksViews += 1;
    store.persist();
  }
  return result;
}));
router.get('/dishes/:id', auth.optionalStudent, handle((req) => picks.dishDetails(req.params.id, String(req.query.showing || placeOf(req)))));
router.post('/reviews/:id/report', student, limitVote, handle((req) => {
  picks.reportReview(req.student, req.params.id);
  return { ok: true };
}));

router.get('/packs', auth.optionalStudent, handle((req) => svc.listPacks(req.student, placeOf(req))));
router.post('/packs', student, limitOrder, handle((req) => svc.startPack(req.student, z.object({ providerId: z.string() }).parse(req.body).providerId)));
router.post('/packs/:id/confirm', student, limitOrder, handle((req) => ({ pack: svc.confirmPack(req.student, req.params.id, z.object({ proof: proofSchema }).parse(req.body).proof) })));
router.patch('/packs/:id', student, handle((req) => ({
  pack: svc.setAuto(req.student, req.params.id, z.object({
    auto: z.object({ slot: z.enum(SLOT_TYPES.map((x) => x.id)), diet: z.enum(['any', 'veg', 'egg', 'non-veg']) }).nullable(),
  }).parse(req.body).auto),
})));
router.post('/packs/:id/refund', student, handle((req) => svc.refundPack(req.student, req.params.id)));

/* ---------- Provider ---------- */

router.post('/provider/register', limitAuth, handle((req) => auth.registerProvider(z.object({
  kitchen: text(60, 'Kitchen name'),
  ownerName: text(60, 'Your name'),
  about: z.string().trim().max(120).optional(),
  phone,
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(100),
  fssai: z.string().trim().regex(/^\d{14}$/, 'Enter the 14-digit FSSAI number.'),
  collegeId: z.string().refine((id) => findCollege(id), 'Choose the college closest to your kitchen.'),
}).parse(req.body))));

router.post('/provider/login', limitAuth, handle((req) =>
  auth.loginProvider(z.object({ phone, password: z.string().max(100) }).parse(req.body))));

router.get('/provider/dashboard', provider, handle((req) => ({
  provider: auth.publicProvider(req.provider),
  ...board.providerDashboard(req.provider),
})));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const singlePhoto = (req, res, next) => upload.single('photo')(req, res, (err) => {
  if (!err) return next();
  return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'That photo is larger than 8 MB.' : 'The photo could not be uploaded.'));
});

// Checks the file's own bytes; the name and type sent by a browser can be anything.
function imageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}
const checkedImage = (req) => imageType(req.file?.buffer) || fail(400, 'Upload a JPG, PNG or WebP photo.');

router.post('/provider/menu-photo', provider, limitUpload, singlePhoto, handle(async (req) => {
  checkedImage(req);
  const startedAt = clock.now();
  let result;
  try {
    result = await readMenuPhoto(req.file.buffer);
  } catch (err) {
    console.error('[menu-reader]', err);
    fail(422, 'We could not read this photo. Try another one, or type the menu in.');
  }
  if (!result.items.length) fail(422, 'We could not find any dishes in this photo. Retake it straight on in good light, or type the menu in.');
  const items = result.items.slice(0, 20).map((i, n) => ({ id: `line-${n + 1}`, ...i }));
  const { extractions } = store.getData().ghar;
  for (const [k, e] of Object.entries(extractions)) if (e.startedAt < clock.now() - 864e5) delete extractions[k];
  const extractionId = svc.newId('read');
  extractions[extractionId] = { providerId: req.provider.id, startedAt, items };
  store.persist();
  return { extractionId, engine: result.engine, items }; // a draft only: nothing is published here
}));

// Demo helper: a board photo to try the reader with.
router.get('/sample-board', (_req, res, next) => (demoMode ? res.sendFile('sample-board.jpg', { root: path.join(__dirname, '../ghar') }) : next()));

const photoDir = path.join(path.dirname(dataFile), 'ghar-photos');
const savePhoto = handle(async (req) => {
  checkedImage(req);
  // Re-encoding shrinks the file and drops hidden details such as where the photo was taken.
  const jpeg = await sharp(req.file.buffer, { limitInputPixels: 60e6 }).rotate().resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
    .catch(() => fail(400, 'This photo could not be opened. Try another one.'));
  fs.mkdirSync(photoDir, { recursive: true });
  const name = `${svc.newId('food')}.jpg`;
  fs.writeFileSync(path.join(photoDir, name), jpeg);
  return { photo: `/api/ghar/photos/${name}` };
});
router.post('/provider/food-photo', provider, limitUpload, singlePhoto, savePhoto);
router.post('/review-photo', student, limitUpload, singlePhoto, savePhoto);
router.get('/photos/:name', (req, res, next) => {
  if (!/^food-[a-f0-9]{12}\.(jpg|png|webp)$/.test(req.params.name)) return next();
  return res.sendFile(req.params.name, { root: photoDir, maxAge: '7d', headers: { 'X-Content-Type-Options': 'nosniff' } }, (err) => err && next());
});

const price = z.number({ invalid_type_error: 'Every item needs a price.' }).int('Use whole rupees.').min(10, 'Prices start at ₹10.').max(1000);
const capacity = z.number({ invalid_type_error: 'Enter how many portions you can make.' }).int().min(1, 'Portions must be at least 1.').max(500);
const publishSchema = z.object({
  slot: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dropPointIds: z.array(z.string()).min(1, 'Choose at least one college.').max(30),
  removedLines: z.number().int().min(0).max(40).optional(),
  extractionId: z.string().optional(),
  confirmed: z.literal(true, { errorMap: () => ({ message: 'Confirm the names, prices and portions before publishing.' }) }),
  items: z.array(z.object({
    lineId: z.string().optional(),
    reviewed: z.boolean().optional(),
    name: text(60, 'Item name'),
    price,
    capacity,
    diet: z.enum(['veg', 'egg', 'non-veg', 'unspecified']),
    portion: z.string().trim().max(80).default(''),
    photo: z.string().regex(/^\/api\/ghar\/photos\/food-[a-f0-9]{12}\.(jpg|png|webp)$/).nullish(),
  })).min(1, 'Add at least one item.').max(SETTINGS.maxItemsPerMenu, `A slot menu can have up to ${SETTINGS.maxItemsPerMenu} items.`),
});
router.post('/provider/menus', provider, handle((req, res) => {
  const menu = svc.publishMenu(req.provider, publishSchema.parse(req.body));
  res.status(201);
  return { menu };
}));
router.patch('/provider/menus/:id/items/:itemId', provider, handle((req) => ({
  menu: svc.updateItem(req.provider, req.params.id, req.params.itemId,
    z.object({ paused: z.boolean().optional(), capacity: capacity.optional() }).parse(req.body)),
})));
router.post('/provider/menus/:id/close', provider, handle((req) => ({ menu: svc.closeMenu(req.provider, req.params.id) })));
router.post('/provider/menus/:id/status', provider, handle((req) => {
  svc.setBatchStatus(req.provider, req.params.id, z.object({ status: z.enum(['PREPARING', 'READY']) }).parse(req.body).status);
  return { ok: true };
}));
router.post('/provider/menus/:id/cancel', provider, handle((req) => {
  svc.cancelMenu(svc.ownMenu(req.provider, req.params.id), 'The kitchen could not fulfil this slot.');
  return { ok: true };
}));
router.post('/provider/menus/:id/items/:itemId/substitute', provider, handle((req) =>
  svc.proposeSubstitution(req.provider, req.params.id, req.params.itemId,
    z.object({ name: text(60, 'Replacement name'), note: z.string().trim().max(160).default('') }).parse(req.body))));

router.put('/provider/pack', provider, handle((req) => {
  svc.setPack(req.provider, z.object({
    meals: z.number().int().min(2, 'A pack needs at least 2 meals.').max(60), price: z.number().int().min(50).max(10000), cap: z.number().int().min(20).max(1000),
    validDays: z.number().int().min(3).max(90), active: z.boolean(),
  }).parse(req.body));
  return { ok: true };
}));
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{4}$/, 'Enter the 4-digit code.') });
router.post('/provider/orders/:id/handover', provider, limitHandover, handle((req) => {
  board.handover(req.params.id, codeSchema.parse(req.body).code, req.provider);
  return { ok: true };
}));

/* ---------- Operations ---------- */

router.post('/ops/login', limitAuth, handle((req) => auth.loginOps(z.object({ passcode: z.string().max(200) }).parse(req.body).passcode)));
router.get('/ops/overview', ops, handle(() => board.opsOverview()));
router.post('/ops/providers/:id/status', ops, handle((req) => {
  board.setProviderStatus(req.params.id, z.object({ status: z.enum(['APPROVED', 'SUSPENDED']) }).parse(req.body).status);
  return { ok: true };
}));
router.post('/ops/menus/:id/pickup', ops, handle((req) => ({ menu: board.opsPickup(req.params.id) })));
router.post('/ops/menus/:id/cancel', ops, handle((req) => {
  svc.cancelMenu(svc.getMenu(req.params.id), 'Operations cancelled this slot.');
  return { ok: true };
}));
router.post('/ops/orders/:id/handover', ops, limitHandover, handle((req) => {
  board.handover(req.params.id, codeSchema.parse(req.body).code);
  return { ok: true };
}));
router.post('/ops/orders/:id/retry-refund', ops, handle((req) => {
  svc.retryRefund(req.params.id);
  return { ok: true };
}));
router.post('/ops/menus/:id/advance', ops, handle((req) => {
  board.advanceLive(req.params.id);
  return { ok: true };
}));
router.post('/ops/colleges/:id/status', ops, handle((req) => {
  reviewCollege(req.params.id, z.object({ status: z.enum(['APPROVED', 'REJECTED']) }).parse(req.body).status);
  return { ok: true };
}));
router.post('/ops/reviews/:id', ops, handle((req) => {
  picks.moderateReview(req.params.id, z.object({ hidden: z.boolean() }).parse(req.body).hidden);
  return { ok: true };
}));
router.post('/ops/orders/:id/missed', ops, handle((req) => {
  board.opsMissed(req.params.id);
  return { ok: true };
}));

module.exports = router;
