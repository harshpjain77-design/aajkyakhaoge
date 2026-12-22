const crypto = require('crypto');
const store = require('../db/store');
const clock = require('./clock');
const { fail } = require('./errors');
const payments = require('./payments');
const live = require('./liveKitchens');
const { SETTINGS, SLOT_TYPES, demoMode } = require('./config');
const { findCollege, placeName, distanceKm } = require('./colleges');

const db = () => store.getData().ghar;
const newId = (prefix) => `${prefix}-${crypto.randomBytes(6).toString('hex')}`;

const CONFIRMED = ['PLACED', 'PREPARING', 'READY', 'PICKED_UP', 'DELIVERED', 'MISSED'];
const ACTIVE = ['PLACED', 'PREPARING', 'READY', 'PICKED_UP'];

/* ---------- Menus and availability ---------- */

const slotType = (id) => SLOT_TYPES.find((s) => s.id === id) || null;
const getMenu = (id) => db().menus.find((m) => m.id === id) || live.cachedMenu(id) || fail(404, 'This menu has changed. Refresh the page and try again.');
const ownMenu = (provider, id) => {
  const menu = getMenu(id);
  return menu.providerId === provider.id ? menu : fail(404, 'Menu not found.');
};
const providerOf = (menu) => db().providers.find((p) => p.id === menu.providerId) || live.cachedProvider(menu.providerId);
const ordersFor = (menuId) => db().orders.filter((o) => o.menuId === menuId);

function isHoldLive(order) {
  return order.status === 'HELD' && order.holdExpiresAt > clock.now();
}

// Portions are counted from orders every time rather than kept in a separate counter,
// so a cancelled or expired order can never leave the number wrong.
function reserved(menu, itemId) {
  return ordersFor(menu.id)
    .filter((o) => CONFIRMED.includes(o.status) || isHoldLive(o))
    .flatMap((o) => o.items)
    .filter((i) => i.itemId === itemId)
    .reduce((sum, i) => sum + i.quantity, 0);
}

function menuState(menu) {
  if (menu.status === 'CANCELLED') return 'CANCELLED';
  if (menu.status === 'CLOSED' || clock.now() >= menu.cutoffAt) return 'CLOSED';
  if (providerOf(menu)?.status !== 'APPROVED') return 'CLOSED';
  return 'OPEN';
}

function itemView(menu, item, fee = SETTINGS.fees.DROP) {
  const remaining = Math.max(0, item.capacity - reserved(menu, item.id));
  const state = menuState(menu) !== 'OPEN' ? 'CLOSED' : item.paused ? 'PAUSED' : remaining === 0 ? 'SOLD_OUT' : 'AVAILABLE';
  return { ...item, remaining, state, fee, total: item.price + fee };
}

// Sample menus exist only for demos, so they follow the student to any college.
const serves = (menu, collegeId) => Boolean(menu.sample) || menu.dropPointIds.includes(collegeId);

/** Where a kitchen's closest drop is, for students whose own college it does not serve. */
function nearestDrop(menu, collegeId) {
  const here = findCollege(collegeId);
  return menu.dropPointIds
    .map(findCollege).filter(Boolean)
    .map((c) => ({ college: c, km: distanceKm(here, c) }))
    .sort((a, b) => a.km - b.km)[0] || null;
}

/** The ways this student can get this meal. A shared drop needs the kitchen to serve their college. */
function modesFor(menu, collegeId) {
  if (serves(menu, collegeId)) return ['DROP', 'PICKUP', 'DELIVERY'];
  const near = nearestDrop(menu, collegeId);
  return near && near.km <= SETTINGS.nearbyKm ? ['PICKUP', 'DELIVERY'] : [];
}

function menuView(menu, collegeId) {
  const p = providerOf(menu);
  const modes = collegeId ? modesFor(menu, collegeId) : ['DROP', 'PICKUP', 'DELIVERY'];
  const near = collegeId && !modes.includes('DROP') ? nearestDrop(menu, collegeId) : null;
  return {
    id: menu.id,
    provider: { id: p.id, kitchen: p.kitchen, about: p.about, fssai: p.fssai, isDemo: p.isDemo, swiggy: p.swiggy || null, pack: p.pack?.active ? p.pack : null },
    live: Boolean(menu.live),
    sample: Boolean(menu.sample),
    fetchedAt: menu.fetchedAt || null,
    date: menu.date,
    slot: menu.slot,
    slotLabel: menu.slotLabel,
    cutoffAt: menu.cutoffAt,
    dropAt: menu.dropAt,
    dropPointIds: menu.dropPointIds,
    modes,
    near: near ? { km: Number(near.km.toFixed(1)), place: placeName(near.college) } : null,
    state: menuState(menu),
    items: menu.items.map((i) => itemView(menu, i, SETTINGS.fees[modes[0]] ?? SETTINGS.fees.DROP)),
  };
}

function recordViews(menus, student) {
  let changed = false;
  for (const m of student ? menus : []) {
    const k = `${m.id}::${student.key}`;
    if (!db().views[k]) {
      db().views[k] = 1;
      changed = true;
    }
  }
  if (changed) store.persist();
}

const upcoming = (m) => m.status !== 'CANCELLED' && m.dropAt > clock.now();

function listMenus({ collegeId, student = null, nearby = false, hideSamples = false }) {
  if (!findCollege(collegeId)) fail(400, 'Choose your college first.');
  ensureDemoMenus();
  const menus = db().menus
    .filter((m) => upcoming(m) && !m.live && !(hideSamples && m.sample))
    .filter((m) => serves(m, collegeId) || (nearby && modesFor(m, collegeId).length))
    .sort((a, b) => a.dropAt - b.dropAt);
  recordViews(menus, student);
  return menus.map((m) => menuView(m, collegeId));
}

async function listLiveMenus(session, { collegeId, slotId, date, student }) {
  const { menus, at } = await live.liveMenus(session, { collegeId, slotId, date });
  recordViews(menus, student);
  return { fetchedAt: at, menus: menus.filter(upcoming).map((m) => menuView(m, collegeId)) };
}

/** Every upcoming menu a college can see right now, including live ones. */
function menusAt(collegeId) {
  const saved = db().menus.filter((m) => upcoming(m) && serves(m, collegeId));
  const extra = live.cachedFor(collegeId).filter((m) => upcoming(m) && !saved.some((x) => x.id === m.id));
  return [...saved, ...extra].sort((a, b) => a.dropAt - b.dropAt);
}

/** A live menu is saved the first time someone books from it. */
function keepMenu(menu) {
  if (db().menus.some((m) => m.id === menu.id)) return;
  const provider = live.cachedProvider(menu.providerId);
  if (!db().providers.some((p) => p.id === provider.id)) db().providers.push(provider);
  for (const i of menu.items) {
    db().dishes[i.dishId] = { id: i.dishId, providerId: provider.id, name: i.name, diet: i.diet, photo: i.photo, price: i.price, portion: '' };
  }
  db().menus.push(menu);
}

const dishKey = (name) => name.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '');

// Menus change daily but "Veg Thali from Annapurna" is the same dish tomorrow, so feedback follows the dish.
function dishFor(providerId, item) {
  const id = `${providerId}--${dishKey(item.name)}`;
  db().dishes[id] = { id, providerId, name: item.name, diet: item.diet, photo: item.photo || db().dishes[id]?.photo || null, price: item.price, portion: item.portion };
  return id;
}

function publishMenu(provider, input) {
  if (provider.status !== 'APPROVED') fail(403, 'Your kitchen is waiting for approval. You can publish once it is approved.');
  const slot = slotType(input.slot) || fail(400, 'That meal slot is not available.');
  const today = clock.today();
  if (input.date < today || input.date > clock.addDays(today, SETTINGS.publishAheadDays)) {
    fail(400, `Choose today or one of the next ${SETTINGS.publishAheadDays} days.`);
  }
  const cutoffAt = clock.at(input.date, slot.cutoff);
  if (cutoffAt <= clock.now()) fail(400, `Orders for this ${slot.label.toLowerCase()} slot have already closed. Choose a later slot or date.`);
  if (input.dropPointIds.some((id) => !findCollege(id))) fail(400, 'Choose the colleges you deliver to.');
  if (db().menus.some((m) => m.providerId === provider.id && m.date === input.date && m.slot === slot.id && m.status !== 'CANCELLED')) {
    fail(409, 'You already have a menu for this slot. Manage it from your dashboard.');
  }
  const keys = input.items.map((i) => dishKey(i.name));
  if (keys.some((k) => !k)) fail(400, 'Every item needs a name.');
  if (new Set(keys).size !== keys.length) fail(400, 'Two items have the same name.');

  let upload = null;
  if (input.extractionId) {
    const ex = db().extractions[input.extractionId];
    if (!ex || ex.providerId !== provider.id) fail(400, 'That menu photo was not found. Upload it again.');
    for (const line of ex.items) {
      const item = input.items.find((i) => i.lineId === line.id);
      if (item && line.flags.length && !item.reviewed) fail(400, `Check "${item.name}" and mark it as checked before publishing.`);
    }
    // One board often lists the whole day, so the photo stays usable for the other meals.
    const used = ex.items.map((l) => [l, input.items.find((i) => i.lineId === l.id)]).filter(([, i]) => i);
    upload = {
      seconds: Math.round((clock.now() - ex.startedAt) / 1000),
      linesRead: used.length + (input.removedLines || 0),
      linesCorrected: used.filter(([l, i]) => i.name !== l.name || i.price !== l.price).length + (input.removedLines || 0),
    };
  }

  const menu = {
    id: newId('menu'),
    providerId: provider.id,
    date: input.date,
    slot: slot.id,
    slotLabel: slot.label,
    cutoffAt,
    dropAt: clock.at(input.date, slot.drop),
    dropPointIds: [...new Set(input.dropPointIds)],
    status: 'OPEN',
    sample: Boolean(input.sample),
    upload,
    publishedAt: clock.iso(),
    items: input.items.map((i) => ({
      id: newId('item'),
      dishId: dishFor(provider.id, i),
      name: i.name, price: i.price, diet: i.diet, portion: i.portion, photo: i.photo || null,
      capacity: i.capacity, paused: false,
    })),
  };
  db().menus.push(menu);
  autoBook(menu);
  store.persist();
  return menuView(menu);
}

function updateItem(provider, menuId, itemId, { paused, capacity }) {
  const menu = ownMenu(provider, menuId);
  if (menuState(menu) !== 'OPEN') fail(409, 'This slot is closed, so its items can no longer be changed.');
  const item = menu.items.find((i) => i.id === itemId) || fail(404, 'Item not found.');
  if (capacity !== undefined) {
    const taken = reserved(menu, itemId);
    if (capacity < taken) fail(409, `${taken} portions are already reserved, so the limit cannot go below ${taken}.`);
    item.capacity = capacity;
  }
  if (paused !== undefined) item.paused = paused;
  store.persist();
  return menuView(menu);
}

function closeMenu(provider, menuId) {
  const menu = ownMenu(provider, menuId);
  if (menuState(menu) !== 'OPEN') fail(409, 'This slot is already closed.');
  menu.status = 'CLOSED';
  releaseHolds(menu);
  store.persist();
  return menuView(menu);
}

function releaseHolds(menu) {
  for (const o of ordersFor(menu.id)) if (o.status === 'HELD') o.status = 'EXPIRED';
}

function cancelMenu(menu, reason) {
  if (menu.status === 'CANCELLED') fail(409, 'This slot is already cancelled.');
  if (ordersFor(menu.id).some((o) => ['PICKED_UP', 'DELIVERED', 'MISSED'].includes(o.status))) {
    fail(409, 'Meals from this slot have already been picked up, so it cannot be cancelled.');
  }
  menu.status = 'CANCELLED';
  releaseHolds(menu);
  for (const o of ordersFor(menu.id)) if (ACTIVE.includes(o.status)) refund(o, reason);
  store.persist();
}

function setBatchStatus(provider, menuId, next) {
  const menu = ownMenu(provider, menuId);
  if (menuState(menu) !== 'CLOSED') fail(409, 'Close the slot, or wait for its cut-off, before you start cooking.');
  const from = { PREPARING: 'PLACED', READY: 'PREPARING' }[next];
  const batch = ordersFor(menu.id).filter((o) => o.status === from);
  if (!batch.length) fail(409, 'No orders are at the right stage for this.');
  if (next === 'READY' && batch.some((o) => o.substitution?.status === 'PENDING')) {
    fail(409, 'A student has not answered your substitution request yet.');
  }
  for (const o of batch) stamp(o, next);
  store.persist();
}

function proposeSubstitution(provider, menuId, itemId, { name, note }) {
  const menu = ownMenu(provider, menuId);
  const item = menu.items.find((i) => i.id === itemId) || fail(404, 'Item not found.');
  const affected = ordersFor(menuId).filter((o) => ['PLACED', 'PREPARING'].includes(o.status) && o.items.some((i) => i.itemId === itemId));
  if (!affected.length) fail(409, 'No active orders include this item.');
  if (affected.some((o) => o.substitution?.status === 'PENDING')) fail(409, 'You already have a substitution waiting for answers.');
  for (const o of affected) o.substitution = { itemId, from: item.name, to: name, note, status: 'PENDING' };
  item.paused = true; // stop new orders for something the kitchen has run out of
  store.persist();
  return { asked: affected.length };
}

/* ---------- Ordering ---------- */

function stamp(order, status) {
  order.status = status;
  order.history.push({ status, at: clock.iso() });
}

/** Sends money back through the gateway without holding up the cancellation itself. */
function sendRefund(record, amount) {
  if (!record.paymentId) return;
  record.refund.status = 'PENDING';
  payments.refund(record.paymentId, amount)
    .then(() => { record.refund.status = 'REFUNDED'; })
    .catch((err) => {
      console.error('[refund]', err.message);
      record.refund.status = 'FAILED'; // operations sees this and can try again
    })
    .finally(() => store.persist());
}

function refund(order, reason) {
  stamp(order, 'CANCELLED');
  const meals = order.bill.packMeals || 0;
  if (meals) {
    const pass = db().passes.find((p) => p.id === order.passId);
    if (pass) pass.left += meals;
  }
  order.refund = { amount: order.bill.total, meals, reason, status: meals ? 'RETURNED_TO_PACK' : 'SIMULATED', at: clock.iso() };
  sendRefund(order, order.bill.total);
}

function billFor(items, mode) {
  const itemTotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const fee = SETTINGS.fees[mode];
  return { itemTotal, fee, total: itemTotal + fee };
}

/**
 * Reserves portions while the student pays. The whole check-and-write runs without awaiting,
 * so two requests in this process cannot both take the last portion.
 */
function createHold(student, { menuId, items, source }) {
  const menu = getMenu(menuId);
  const [mode] = modesFor(menu, student.dropPointId);
  if (!mode) fail(400, 'This kitchen is too far from your college.');
  if (menuState(menu) !== 'OPEN') fail(409, 'Ordering for this slot has closed.');

  const wanted = new Map();
  for (const i of items) wanted.set(i.itemId, (wanted.get(i.itemId) || 0) + i.quantity);

  // A student has one checkout per menu; starting again replaces it.
  const previous = ordersFor(menuId).filter((o) => o.studentKey === student.key && o.status === 'HELD');
  const previousStates = previous.map((o) => o.status);
  for (const o of previous) o.status = 'EXPIRED';

  try {
    const lines = [...wanted].map(([itemId, quantity]) => {
      const item = menu.items.find((x) => x.id === itemId) || fail(404, 'That item is not on this menu.');
      const view = itemView(menu, item);
      if (view.state !== 'AVAILABLE') fail(409, `${item.name} is ${view.state === 'PAUSED' ? 'paused' : 'sold out'} right now.`);
      if (view.remaining < quantity) fail(409, `Only ${view.remaining} of ${item.name} left.`);
      // Copied, not referenced: later menu changes cannot alter what was bought or its price.
      return { itemId, dishId: item.dishId, name: item.name, price: item.price, portion: item.portion, diet: item.diet, quantity };
    });
    if (menu.live) keepMenu(menu);
    const order = {
      id: `GK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      studentKey: student.key,
      campusId: student.campusId,
      dropPointId: student.dropPointId,
      providerId: menu.providerId,
      menuId,
      items: lines,
      mode,
      address: '',
      bill: billFor(lines, mode),
      source,
      status: 'HELD',
      holdExpiresAt: Math.min(clock.now() + SETTINGS.holdMinutes * 6e4, menu.cutoffAt),
      handoverCode: null,
      handoverAttempts: 0,
      history: [],
      refund: null,
      substitution: null,
      createdAt: clock.iso(),
    };
    db().orders.push(order);
    store.persist();
    return orderView(order);
  } catch (err) {
    previous.forEach((o, i) => { o.status = previousStates[i]; });
    throw err;
  }
}

const ownOrder = (student, id) =>
  db().orders.find((o) => o.id === id && o.studentKey === student.key) || fail(404, 'Order not found.');

function liveHold(order) {
  if (order.status === 'HELD' && !isHoldLive(order)) order.status = 'EXPIRED';
  if (order.status !== 'HELD') fail(409, 'Your reservation ran out, so nothing was charged. Please order again.');
  if (menuState(getMenu(order.menuId)) !== 'OPEN') fail(409, 'Ordering for this slot has closed. Nothing was charged.');
  return order;
}

/** Changes how a held order reaches the student. The total is worked out again before anyone pays. */
function setMode(student, id, { mode, address }) {
  const order = liveHold(ownOrder(student, id));
  if (!modesFor(getMenu(order.menuId), order.dropPointId).includes(mode)) fail(400, 'That option is not available from this kitchen.');
  if (mode === 'DELIVERY' && !address) fail(400, 'Enter your hostel and room so the rider can find you.');
  order.mode = mode;
  order.address = mode === 'DELIVERY' ? address : '';
  if (address) student.address = address;
  order.bill = billFor(order.items, mode);
  order.gateway = null;
  store.persist();
  return orderView(order);
}

async function startPayment(student, id) {
  const order = liveHold(ownOrder(student, id));
  const started = await payments.start(order, order.bill.total);
  store.persist();
  return started;
}

function confirm(order) {
  order.handoverCode = String(crypto.randomInt(1000, 10000));
  stamp(order, 'PLACED');
}

function payOrder(student, id, { method, passId, proof }) {
  const order = ownOrder(student, id);
  if (CONFIRMED.includes(order.status)) return orderView(order); // a repeated tap must not charge twice

  if (passId) {
    liveHold(order);
    usePack(order, db().passes.find((p) => p.id === passId && p.studentKey === student.key));
  } else {
    order.paymentId = payments.verify(order, order.bill.total, proof);
    try {
      liveHold(order);
    } catch (err) {
      // They paid, but the hold ended while the payment window was open: send the money back.
      if (order.paymentId && !order.refund) {
        order.refund = { amount: order.bill.total, meals: 0, reason: 'The reservation ended before payment finished.', at: clock.iso() };
        sendRefund(order, order.bill.total);
        store.persist();
        fail(409, 'Your reservation ended before the payment finished. Your money is on its way back.');
      }
      throw err;
    }
    order.paymentMethod = method;
  }
  confirm(order);
  store.persist();
  return orderView(order);
}

function retryRefund(orderId) {
  const order = db().orders.find((o) => o.id === orderId);
  if (order?.refund?.status !== 'FAILED') fail(409, 'This refund does not need another try.');
  sendRefund(order, order.refund.amount);
  store.persist();
}

/* ---------- Meal packs and auto-booking ---------- */

const activePasses = (key) => db().passes.filter((p) => p.studentKey === key && p.status === 'ACTIVE' && p.expiresAt > clock.now());

function usePack(order, pass) {
  if (!pass || pass.status !== 'ACTIVE' || pass.expiresAt <= clock.now()) fail(409, 'This meal pack is no longer active.');
  if (pass.providerId !== order.providerId) fail(400, 'This meal pack belongs to another kitchen.');
  if (order.mode === 'DELIVERY') fail(400, 'Meal packs cover the college drop and pickup, not delivery to your room.');
  const meals = order.items.reduce((s, i) => s + i.quantity, 0);
  if (order.items.some((i) => i.price > pass.cap)) fail(409, `This pack covers dishes up to ₹${pass.cap}.`);
  if (pass.left < meals) fail(409, `Only ${pass.left} ${pass.left === 1 ? 'meal' : 'meals'} left in this pack.`);
  pass.left -= meals;
  order.passId = pass.id;
  order.paymentMethod = 'PACK';
  order.bill = { itemTotal: Math.round((pass.price / pass.meals) * meals), fee: 0, total: 0, packMeals: meals };
}

function setPack(provider, input) {
  provider.pack = input;
  store.persist();
}

function passView(p) {
  const provider = db().providers.find((x) => x.id === p.providerId);
  const { studentKey, gateway, paymentId, ...rest } = p;
  return { ...rest, kitchen: provider.kitchen };
}

function listPacks(student, collegeId) {
  ensureDemoMenus();
  const kitchens = new Set(menusAt(collegeId).filter((m) => !m.live).map((m) => m.providerId));
  return {
    offers: db().providers
      .filter((p) => p.status === 'APPROVED' && p.pack?.active && (kitchens.has(p.id) || p.collegeId === collegeId))
      .map((p) => ({ providerId: p.id, kitchen: p.kitchen, about: p.about, ...p.pack })),
    mine: student ? activePasses(student.key).map(passView) : [],
  };
}

async function startPack(student, providerId) {
  const provider = db().providers.find((p) => p.id === providerId);
  if (provider?.status !== 'APPROVED' || !provider.pack?.active) fail(404, 'This kitchen does not sell a meal pack.');
  const { meals, price, cap, validDays } = provider.pack; // copied: later changes do not affect packs already sold
  const pass = { id: newId('pack'), studentKey: student.key, providerId, meals, left: meals, price, cap, validDays, status: 'UNPAID', auto: null, createdAt: clock.iso() };
  const started = await payments.start(pass, price);
  db().passes.push(pass);
  store.persist();
  return { passId: pass.id, ...started };
}

const ownPass = (student, id) => db().passes.find((p) => p.id === id && p.studentKey === student.key) || fail(404, 'Meal pack not found.');

function confirmPack(student, id, proof) {
  const pass = ownPass(student, id);
  if (pass.status === 'UNPAID') {
    pass.paymentId = payments.verify(pass, pass.price, proof);
    pass.status = 'ACTIVE';
    pass.expiresAt = clock.now() + pass.validDays * 864e5;
    store.persist();
  }
  return passView(pass);
}

function setAuto(student, id, auto) {
  const pass = ownPass(student, id);
  if (pass.status !== 'ACTIVE') fail(409, 'This meal pack is no longer active.');
  pass.auto = auto;
  store.persist();
  return passView(pass);
}

function refundPack(student, id) {
  const pass = ownPass(student, id);
  if (pass.status !== 'ACTIVE' || !pass.left) fail(409, 'There are no unused meals to refund.');
  const amount = Math.round((pass.price / pass.meals) * pass.left);
  pass.status = 'REFUNDED';
  pass.refund = { amount, status: 'SIMULATED', at: clock.iso() };
  sendRefund(pass, amount);
  store.persist();
  return { amount };
}

/** When a kitchen publishes a slot, students who asked for it get a plate from their pack. */
function autoBook(menu) {
  for (const pass of db().passes) {
    if (pass.providerId !== menu.providerId || pass.auto?.slot !== menu.slot || !pass.left) continue;
    if (pass.status !== 'ACTIVE' || pass.expiresAt <= menu.dropAt) continue;
    const student = db().students[pass.studentKey];
    if (!student || !serves(menu, student.dropPointId)) continue;
    const item = menu.items.find((i) => i.price <= pass.cap && (pass.auto.diet === 'any' || i.diet === pass.auto.diet) && itemView(menu, i).state === 'AVAILABLE');
    if (!item) continue;
    const { id } = createHold(student, { menuId: menu.id, items: [{ itemId: item.id, quantity: 1 }], source: 'auto' });
    const order = db().orders.find((o) => o.id === id);
    usePack(order, pass);
    confirm(order);
  }
}

function releaseHold(student, id) {
  const order = ownOrder(student, id);
  if (order.status === 'HELD') {
    order.status = 'EXPIRED';
    store.persist();
  }
}

function cancelOrder(student, id) {
  const order = ownOrder(student, id);
  if (order.status !== 'PLACED' || menuState(getMenu(order.menuId)) !== 'OPEN') {
    fail(409, 'Orders can be cancelled only before the slot closes.');
  }
  refund(order, 'You cancelled before the cut-off.');
  store.persist();
  return orderView(order);
}

function answerSubstitution(student, id, accept) {
  const order = ownOrder(student, id);
  if (order.substitution?.status !== 'PENDING' || !['PLACED', 'PREPARING'].includes(order.status)) {
    fail(409, 'There is no substitution waiting for your answer.');
  }
  order.substitution.status = accept ? 'ACCEPTED' : 'DECLINED';
  if (!accept) refund(order, 'You declined a substitution.');
  store.persist();
  return orderView(order);
}

const canRate = (order, line) =>
  order.status === 'DELIVERED' && !(order.substitution?.status === 'ACCEPTED' && order.substitution.itemId === line.itemId);

function orderView(order) {
  const menu = getMenu(order.menuId);
  const locked = order.status === 'PLACED' && menuState(menu) === 'CLOSED';
  const { studentKey, handoverAttempts, gateway, paymentId, ...rest } = order;
  const provider = providerOf(menu);
  const college = findCollege(order.dropPointId);
  return {
    ...rest,
    status: locked ? 'LOCKED' : order.status === 'HELD' && !isHoldLive(order) ? 'EXPIRED' : order.status,
    kitchen: provider.kitchen,
    live: Boolean(menu.live),
    modes: modesFor(menu, order.dropPointId),
    slotLabel: menu.slotLabel,
    date: menu.date,
    cutoffAt: menu.cutoffAt,
    dropAt: menu.dropAt,
    college: college ? { id: college.id, place: placeName(college), city: college.city } : null,
    kitchenPlace: menu.sample || menu.live ? provider.swiggy?.area || null : placeName(findCollege(menu.dropPointIds[0])),
    passes: order.status === 'HELD' && studentKey ? activePasses(studentKey).filter((p) => p.providerId === order.providerId).map(passView) : [],
    gateWaitMinutes: SETTINGS.gateWaitMinutes,
    canCancel: order.status === 'PLACED' && menuState(menu) === 'OPEN',
    items: order.items.map((i) => ({
      ...i,
      canRate: canRate(order, i),
      myVote: db().votes[`${studentKey}::${i.dishId}`]?.answers || null,
      myReview: db().votes[`${studentKey}::${i.dishId}`]?.review || null,
    })),
  };
}

const listOrders = (student) =>
  db().orders
    .filter((o) => o.studentKey === student.key && !['EXPIRED', 'HELD'].includes(o.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(orderView);

function deleteStudent(student) {
  if (db().orders.some((o) => o.studentKey === student.key && ACTIVE.includes(o.status))) {
    fail(409, 'You have an active order. Try again after it is delivered or cancelled.');
  }
  // Kitchens keep their order totals; the link back to the student is removed.
  for (const o of db().orders) if (o.studentKey === student.key) Object.assign(o, { studentKey: null, address: '' });
  for (const [k, v] of Object.entries(db().votes)) if (v.studentKey === student.key) delete db().votes[k];
  for (const k of Object.keys(db().views)) if (k.endsWith(`::${student.key}`)) delete db().views[k];
  for (const [k, s] of Object.entries(db().sessions)) if (s.role === 'student' && s.subject === student.key) delete db().sessions[k];
  db().passes = db().passes.filter((p) => p.studentKey !== student.key);
  delete db().students[student.key];
  store.persist();
}

/* ---------- Demo content ---------- */

const DEMO_MENUS = {
  lunch: [['Veg Thali', 100, 'veg', '3 rotis, dal, sabzi, rice', 24], ['Rajma Rice', 85, 'veg', 'One full bowl', 24], ['Curd Rice', 60, 'veg', 'One bowl with pickle', 24]],
  dinner: [['Dal Khichdi', 80, 'veg', 'One-person meal with papad', 24], ['2 Roti + Sabzi', 90, 'veg', '2 rotis and one sabzi', 24], ['Veg Thali', 120, 'veg', '3 rotis, dal, sabzi, rice, sweet', 24], ['Egg Curry Rice', 95, 'egg', '2 eggs with rice', 24]],
  'late-night': [['Masala Maggi', 50, 'veg', 'One bowl', 24], ['Egg Bhurji Pav', 75, 'egg', '2 pav', 24], ['Dal Khichdi', 80, 'veg', 'One-person meal with papad', 24]],
};

// Menus are date-specific, so sample ones are created for each new day instead of being seeded once.
function ensureDemoMenus() {
  if (!demoMode) return;
  const provider = db().providers.find((p) => p.id === 'prov-annapurna' && p.status === 'APPROVED');
  if (!provider) return;
  for (const date of [clock.today(), clock.addDays(clock.today(), 1)]) {
    for (const slot of SLOT_TYPES) {
      const items = DEMO_MENUS[slot.id];
      if (!items || clock.at(date, slot.cutoff) <= clock.now()) continue;
      if (db().menus.some((m) => m.providerId === provider.id && m.date === date && m.slot === slot.id)) continue;
      publishMenu(provider, {
        slot: slot.id, date, dropPointIds: [provider.collegeId], sample: true,
        items: items.map(([name, price, diet, portion, capacity]) => ({ name, price, diet, portion, capacity })),
      });
    }
  }
}

module.exports = {
  CONFIRMED, ACTIVE, getMenu, ownMenu, providerOf, ordersFor, reserved, menuState, itemView, menuView, menusAt, serves, stamp, canRate,
  listMenus, listLiveMenus, publishMenu, updateItem, closeMenu, cancelMenu, setBatchStatus, proposeSubstitution, ensureDemoMenus,
  createHold, releaseHold, setMode, startPayment, payOrder, cancelOrder, answerSubstitution, listOrders, ownOrder, orderView, retryRefund,
  setPack, listPacks, startPack, confirmPack, setAuto, refundPack, deleteStudent, newId,
};
