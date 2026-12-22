const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghar-test-'));
process.env.NODE_ENV = 'test';
process.env.DATA_FILE = path.join(dir, 'store.json');
for (const k of ['MENU_VISION_API_KEY', 'ANTHROPIC_API_KEY', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'SMTP_URL']) delete process.env[k];

const app = require('../src/app');
const store = require('../src/db/store');
const clock = require('../src/ghar/clock');
const { parseMenuLines } = require('../src/ghar/menuParser');
const { aggregateVotes, rankDishes } = require('../src/ghar/ranking');
const { closeReader } = require('../src/ghar/menuReader');
const swiggy = require('../src/services/swiggyMcp');
const live = require('../src/ghar/liveKitchens');
const { collegeForEmail, collegeInAddress, findCollege } = require('../src/ghar/colleges');

const DATE = '2027-01-15';
const setTime = (hhmm, date = DATE) => { const t = clock.at(date, hhmm); clock.now = () => t; };

let server;
let base;
let kitchen; // Aai's Tiffin: approved, with no automatic menus
let ops;

test.before(async () => {
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/ghar`;
});
test.beforeEach(async () => {
  store.reset();
  setTime('10:00');
  kitchen = (await api('/provider/login', { body: { phone: '9000000002', password: 'demo1234' } })).data.token;
  ops = (await api('/ops/login', { body: { passcode: 'ops-demo' } })).data.token;
});
test.after(async () => {
  await closeReader();
  await new Promise((r) => { server.close(r); });
  fs.rmSync(dir, { recursive: true, force: true });
});

async function api(url, { method, body, token, form, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method: method || (body || form ? 'POST' : 'GET'),
    headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const post = (url, token, body = {}) => api(url, { token, body });

async function signIn(name, collegeId = 'iit-bombay') {
  const email = `${name}@${collegeId}.example`;
  const { data } = await api('/student/code', { body: { email } });
  const r = await api('/student/verify', { body: { email, code: data.demoCode } });
  assert.equal(r.status, 200, r.data.error);
  assert.equal(r.data.student.collegeId, collegeId);
  return r.data.token;
}
const item = (name, price, capacity = 10) => ({ name, price, capacity, diet: 'veg', portion: 'One plate' });
async function publish(items, { slot = 'dinner', date = DATE, dropPointIds = ['iit-bombay'], token = kitchen, ...rest } = {}) {
  const r = await post('/provider/menus', token, { slot, date, dropPointIds, confirmed: true, items, ...rest });
  return r;
}
async function order(token, menu, itemIndex = 0, quantity = 1, source = 'menu') {
  const hold = await post('/orders', token, { menuId: menu.id, source, items: [{ itemId: menu.items[itemIndex].id, quantity }] });
  if (hold.status !== 201) return hold;
  return post(`/orders/${hold.data.order.id}/pay`, token, { method: 'UPI' });
}
async function deliver(menu, orders) {
  await post(`/provider/menus/${menu.id}/close`, kitchen);
  await post(`/provider/menus/${menu.id}/status`, kitchen, { status: 'PREPARING' });
  await post(`/provider/menus/${menu.id}/status`, kitchen, { status: 'READY' });
  await post(`/ops/menus/${menu.id}/pickup`, ops);
  for (const o of orders) {
    const r = await post(`/ops/orders/${o.id}/handover`, ops, { code: o.handoverCode });
    assert.equal(r.status, 200, r.data.error);
  }
}

test('menu parser reads the guide example and flags anything unclear', () => {
  const read = parseMenuLines([{ text: 'Dal Khichdi — ₹80; 2 Roti + Sabzi — ₹90; Veg Thali — ₹120' }]);
  assert.deepEqual(read.map((i) => [i.name, i.price, i.flags.length]), [['Dal Khichdi', 80, 0], ['2 Roti + Sabzi', 90, 0], ['Veg Thali', 120, 0]]);

  const [misread, none, two, blurry] = parseMenuLines([
    { text: 'Poha 280' }, { text: 'Upma' }, { text: 'Misal Pav 60/90' }, { text: 'Idli Rs 40', confidence: 50 },
  ]);
  assert.match(misread.flags[0], /₹80/);
  assert.equal(none.price, null);
  assert.equal(two.price, null);
  assert.equal(two.name, 'Misal Pav');
  assert.ok(blurry.flags.length > 0);
});

test('a menu photo becomes a draft, and flagged lines block publishing until checked', async () => {
  const form = new FormData();
  form.append('photo', new Blob([fs.readFileSync(path.join(__dirname, 'fixtures/menu-board.jpg'))]), 'menu.jpg');
  const { status, data } = await api('/provider/menu-photo', { token: kitchen, form });
  assert.equal(status, 200, data.error);
  const byName = Object.fromEntries(data.items.map((i) => [i.name, i]));
  assert.equal(byName['Dal Khichdi']?.price, 80);
  assert.equal(byName['Veg Thali']?.price, 120);
  assert.equal(byName['Gulab Jamun']?.price, null);
  assert.equal(store.getData().ghar.menus.filter((m) => m.providerId === 'prov-aai').length, 0); // reading never publishes

  const items = data.items.map((i) => ({ ...item(i.name, i.price ?? 30), lineId: i.id }));
  assert.equal((await publish(items, { extractionId: data.extractionId })).status, 400);
  const ok = await publish(items.map((i) => ({ ...i, reviewed: true })), { extractionId: data.extractionId });
  assert.equal(ok.status, 201, ok.data.error);

  const bad = new FormData();
  bad.append('photo', new Blob(['<script>not an image</script>']), 'menu.jpg');
  assert.equal((await api('/provider/menu-photo', { token: kitchen, form: bad })).status, 400);
});

test('publishing needs an approved kitchen, confirmation and a slot that is still open', async () => {
  const reg = await api('/provider/register', { body: { kitchen: 'New Mess', ownerName: 'Owner', phone: '9876543210', password: 'longenough', fssai: '12345678901234', collegeId: 'vjti' } });
  assert.equal(reg.data.provider.status, 'PENDING');
  assert.equal(reg.data.provider.passwordHash, undefined);
  assert.equal((await publish([item('Poha', 40)], { token: reg.data.token })).status, 403);
  await post(`/ops/providers/${reg.data.provider.id}/status`, ops, { status: 'APPROVED' });
  assert.equal((await publish([item('Poha', 40)], { token: reg.data.token })).status, 201);

  assert.equal((await publish([item('Poha', 40)], { confirmed: false })).status, 400);
  assert.equal((await publish([item('Poha', 40)], { slot: 'breakfast' })).status, 400); // 10:00 is past 07:30
  assert.equal((await publish([item('Poha', null)])).status, 400);
});

test('price is all-in and locked; menus show only for the right college and day', async () => {
  const { data } = await publish([item('Roti Sabzi', 90)]);
  const s = await signIn('asha');
  const paid = await order(s, data.menu);
  assert.deepEqual(paid.data.order.bill, { itemTotal: 90, fee: 7, total: 97 });
  assert.match(paid.data.order.handoverCode, /^\d{4}$/);

  const mine = async (collegeId) => (await api(`/menus?collegeId=${collegeId}`)).data.menus.filter((m) => m.id === data.menu.id);
  assert.equal((await mine('iit-bombay')).length, 1);
  assert.equal((await mine('vjti')).length, 0);
  setTime('10:00', '2027-01-16');
  assert.equal((await mine('iit-bombay')).length, 0); // yesterday's menu is gone
  assert.equal((await api('/orders', { token: s })).data.orders.length, 1); // but the order is kept
});

test('20 simultaneous students cannot oversell 3 portions', async () => {
  const { data } = await publish([item('Thali', 120, 3)]);
  const tokens = await Promise.all(Array.from({ length: 20 }, (_, i) => signIn(`s${i}`)));
  const results = await Promise.all(tokens.map((t) => order(t, data.menu)));
  assert.equal(results.filter((r) => r.status === 200).length, 3);
  assert.equal(results.filter((r) => r.status === 409).length, 17);
  const view = (await api('/menus?collegeId=iit-bombay')).data.menus.find((m) => m.id === data.menu.id);
  assert.equal(view.items[0].state, 'SOLD_OUT');
});

test('unpaid holds expire, release portions and cannot be paid late; paying twice charges once', async () => {
  const { data } = await publish([item('Thali', 120, 1)]);
  const [a, b] = [await signIn('a1'), await signIn('b1')];
  const body = { menuId: data.menu.id, items: [{ itemId: data.menu.items[0].id, quantity: 1 }] };
  const hold = await post('/orders', a, body);
  assert.equal((await post('/orders', b, body)).status, 409);
  setTime('10:06');
  assert.equal((await post(`/orders/${hold.data.order.id}/pay`, a, { method: 'UPI' })).status, 409);
  const second = await order(b, data.menu);
  assert.equal(second.status, 200);
  const again = await post(`/orders/${second.data.order.id}/pay`, b, { method: 'UPI' });
  assert.equal(again.data.order.handoverCode, second.data.order.handoverCode);
});

test('cut-off locks orders, stops cancelling and stops new orders', async () => {
  const { data } = await publish([item('Thali', 120)]);
  const [a, b] = [await signIn('a2'), await signIn('b2')];
  const one = (await order(a, data.menu)).data.order;
  const two = (await order(b, data.menu)).data.order;
  const cancelled = await post(`/orders/${one.id}/cancel`, a);
  assert.equal(cancelled.data.order.refund.amount, 127);
  setTime('19:30');
  assert.equal((await api(`/orders/${two.id}`, { token: b })).data.order.status, 'LOCKED');
  assert.equal((await post(`/orders/${two.id}/cancel`, b)).status, 409);
  assert.equal((await order(a, data.menu)).status, 409);
});

test('provider can pause and resize but not below what is reserved, and only on their own menu', async () => {
  const { data } = await publish([item('Thali', 120, 5)]);
  const s = await signIn('c1');
  await order(s, data.menu, 0, 3);
  const url = `/provider/menus/${data.menu.id}/items/${data.menu.items[0].id}`;
  const patch = (body, token = kitchen) => api(url, { method: 'PATCH', body, token });
  assert.equal((await patch({ capacity: 2 })).status, 409);
  assert.equal((await patch({ capacity: 3 })).data.menu.items[0].state, 'SOLD_OUT');
  assert.equal((await patch({ capacity: 9, paused: true })).data.menu.items[0].state, 'PAUSED');
  assert.equal((await order(await signIn('c2'), data.menu)).status, 409);
  const other = (await api('/provider/login', { body: { phone: '9000000001', password: 'demo1234' } })).data.token;
  assert.equal((await patch({ paused: false }, other)).status, 404);
});

test('substitution needs consent; declining refunds; a swapped dish cannot be rated', async () => {
  const { data } = await publish([item('Paneer', 110)]);
  const [a, b] = [await signIn('d1'), await signIn('d2')];
  const one = (await order(a, data.menu)).data.order;
  const two = (await order(b, data.menu)).data.order;
  await post(`/provider/menus/${data.menu.id}/items/${data.menu.items[0].id}/substitute`, kitchen, { name: 'Chole' });
  await post(`/provider/menus/${data.menu.id}/close`, kitchen);
  await post(`/provider/menus/${data.menu.id}/status`, kitchen, { status: 'PREPARING' });
  assert.equal((await post(`/provider/menus/${data.menu.id}/status`, kitchen, { status: 'READY' })).status, 409);
  assert.equal((await post(`/orders/${one.id}/substitution`, a, { accept: false })).data.order.status, 'CANCELLED');
  await post(`/orders/${two.id}/substitution`, b, { accept: true });
  await post(`/provider/menus/${data.menu.id}/status`, kitchen, { status: 'READY' });
  await post(`/ops/menus/${data.menu.id}/pickup`, ops);
  await post(`/ops/orders/${two.id}/handover`, ops, { code: two.handoverCode });
  assert.equal((await post(`/orders/${two.id}/feedback`, b, { votes: [{ dishId: two.items[0].dishId, worth: true }] })).status, 403);
});

test('handover needs the right code, and kitchens never see it', async () => {
  const { data } = await publish([item('Thali', 120)]);
  const s = await signIn('e1');
  const o = (await order(s, data.menu)).data.order;
  const dash = JSON.stringify((await api('/provider/dashboard', { token: kitchen })).data);
  const overview = JSON.stringify((await api('/ops/overview', { token: ops })).data);
  for (const view of [dash, overview]) assert.ok(!view.includes('handoverCode') && !view.includes('studentKey'));
  await deliver(data.menu, []);
  const wrong = o.handoverCode === '1111' ? '2222' : '1111';
  assert.equal((await post(`/ops/orders/${o.id}/handover`, ops, { code: wrong })).status, 400);
  assert.equal((await post(`/ops/orders/${o.id}/missed`, ops)).status, 409); // before the waiting period
  assert.equal((await post(`/ops/orders/${o.id}/handover`, kitchen, { code: o.handoverCode })).status, 401);
  assert.equal((await post(`/ops/orders/${o.id}/handover`, ops, { code: o.handoverCode })).status, 200);
});

test('kitchen cancellation refunds every active order', async () => {
  const { data } = await publish([item('Thali', 120)]);
  const s = await signIn('f1');
  const o = (await order(s, data.menu)).data.order;
  assert.equal((await post(`/provider/menus/${data.menu.id}/cancel`, kitchen)).status, 200);
  const after = (await api(`/orders/${o.id}`, { token: s })).data.order;
  assert.equal(after.status, 'CANCELLED');
  assert.equal(after.refund.amount, 127);
});

test('only delivered buyers vote, once each, even from a second sign-in', async () => {
  const { data } = await publish([item('Thali', 120)]);
  const [a, outsider] = [await signIn('g1'), await signIn('g2')];
  const o = (await order(a, data.menu)).data.order;
  const vote = (token, worth) => post(`/orders/${o.id}/feedback`, token, { votes: [{ dishId: o.items[0].dishId, worth }] });
  assert.equal((await vote(a, true)).status, 403); // not delivered yet
  await deliver(data.menu, [o]);
  assert.equal((await vote(outsider, true)).status, 404);
  assert.equal((await vote(a, true)).status, 200);
  assert.equal((await vote(await signIn('g1'), false)).status, 200); // same email, new session
  const votes = Object.values(store.getData().ghar.votes);
  assert.equal(votes.length, 1);
  assert.equal(votes[0].answers.worth, false);
  assert.ok(!JSON.stringify(store.getData().ghar).includes('g1@'));
});

test('Campus Picks: threshold, budget on the all-in total, campus isolation, late-night and availability', async () => {
  const dinner = (await publish([item('Thali', 93), item('Khichdi', 94), item('Poha', 40), item('Upma', 45)])).data.menu;
  const students = await Promise.all(['1', '2', '3', '4', '5'].map((n) => signIn(`h${n}`)));
  const orders = [];
  for (const t of students) {
    const hold = await post('/orders', t, { menuId: dinner.id, items: dinner.items.map((i) => ({ itemId: i.id, quantity: 1 })) });
    orders.push((await post(`/orders/${hold.data.order.id}/pay`, t, { method: 'UPI' })).data.order);
  }
  await deliver(dinner, orders);
  const rateAll = (n) => post(`/orders/${orders[n].id}/feedback`, students[n], {
    votes: orders[n].items.map((i, k) => ({ dishId: i.dishId, worth: n >= k, filling: true, reorder: true })),
  });
  const picks = async (q = '') => (await api(`/picks?collegeId=iit-bombay${q}`)).data;

  for (const n of [0, 1, 2, 3]) await rateAll(n);
  assert.equal((await picks()).lists.budget.enough, false); // four voters is not five
  await rateAll(4);

  const all = (await picks()).lists.budget;
  assert.deepEqual(all.items.map((i) => [i.name, i.percent, i.voters]), [['Thali', 100, 5], ['Khichdi', 80, 5], ['Poha', 60, 5], ['Upma', 40, 5]]);
  assert.equal(all.items[0].available, false);
  assert.equal(all.items[0].reason, 'Ordering has closed');

  // ₹94 + ₹7 = ₹101, so a ₹100 budget leaves Khichdi out even though its menu price fits.
  assert.deepEqual((await picks('&maxTotal=100')).lists.budget.items.map((i) => i.name), ['Thali', 'Poha', 'Upma']);
  assert.equal((await api('/picks?collegeId=ltce')).data.lists.budget.qualified, 0);

  await publish([item('Thali', 93), item('Khichdi', 94), item('Poha', 40)], { slot: 'late-night' });
  const after = await picks();
  assert.equal(after.lists.lateNight.items.length, 3);
  assert.equal(after.lists.lateNight.items[0].available, true);
  assert.equal(after.lists.filling.items.find((i) => i.name === 'Upma').available, false);
});

test('ranking ties use would-reorder, then voters, then id', () => {
  const make = (dishId, total, reorderYes) => Array.from({ length: total }, (_, i) => ({ dishId, worth: true, filling: true, reorder: i < reorderYes }));
  const votes = [...make('c', 5, 5), ...make('b', 6, 6), ...make('a', 5, 4), ...make('d', 6, 6)];
  const ranked = rankDishes(['a', 'b', 'c', 'd'].map((dishId) => ({ dishId })), aggregateVotes(votes), 'filling', 5);
  assert.deepEqual(ranked.map((r) => r.dishId), ['b', 'd', 'c', 'a']);
});

test('a student can delete their data once nothing is active', async () => {
  const { data } = await publish([item('Thali', 120)]);
  const s = await signIn('k1');
  const o = (await order(s, data.menu)).data.order;
  assert.equal((await api('/me', { method: 'DELETE', token: s })).status, 409);
  await deliver(data.menu, [o]);
  assert.equal((await api('/me', { method: 'DELETE', token: s })).status, 200);
  assert.equal((await api('/orders', { token: s })).status, 401);
  assert.equal((await api('/ops/overview', { token: ops })).status, 200);
});

/* ---------- Colleges ---------- */

test('colleges come from the email, and saved addresses are matched to a college', async () => {
  assert.equal(collegeForEmail('x@iitb.ac.in').id, 'iit-bombay');
  assert.equal(collegeForEmail('x@cse.iitb.ac.in').id, 'iit-bombay');
  assert.equal(collegeForEmail('x@goa.bits-pilani.ac.in').id, 'bits-goa');
  assert.equal(collegeForEmail('x@gmail.com'), null);
  assert.equal(collegeForEmail('x@notiitb.ac.in'), null);
  assert.equal(collegeInAddress('Room 212, Hostel 5, IIT Bombay, Powai, Mumbai 400076').id, 'iit-bombay');
  assert.equal(collegeInAddress('Flat 4, Sector 4, Koparkhairane, Navi Mumbai 400709').id, 'ltce');
  assert.equal(collegeInAddress('12 MG Road, Indore'), null);

  const { colleges } = (await api('/config')).data;
  assert.ok(colleges.length > 60 && colleges.every((c) => c.lat && c.lng && !/hostel [ab]\b/i.test(c.name)));

  const wanted = { name: 'New College', area: 'Thane West', city: 'Thane', pincode: '400601', lat: 19.2, lng: 72.97, emailDomain: 'newcollege.ac.in' };
  assert.equal((await post('/colleges/request', null, { ...wanted, emailDomain: 'gmail.com' })).status, 400);
  assert.equal((await post('/colleges/request', null, wanted)).status, 200);
  const [pending] = (await api('/ops/overview', { token: ops })).data.colleges;
  assert.equal(findCollege(pending.id), null);
  await post(`/ops/colleges/${pending.id}/status`, ops, { status: 'APPROVED' });
  assert.equal(collegeForEmail('x@newcollege.ac.in').name, 'New College');
});

/* ---------- Real board photos ---------- */

test('one board photo with lunch and dinner fills both slots; chalk on black is readable', async () => {
  const read = async (file) => {
    const form = new FormData();
    form.append('photo', new Blob([fs.readFileSync(path.join(__dirname, file))]), 'b.jpg');
    const r = await api('/provider/menu-photo', { token: kitchen, form });
    assert.equal(r.status, 200, r.data.error);
    return r.data;
  };
  const day = await read('../src/ghar/sample-board.jpg');
  assert.deepEqual(day.items.map((i) => [i.section, i.name, i.price]), [
    ['lunch', 'Rajma Rice', 85], ['lunch', 'Roti Sabzi', 90], ['lunch', 'Curd Rice', 60],
    ['dinner', 'Dal Khichdi', 80], ['dinner', 'Veg Thali', 120], ['dinner', 'Egg Curry Rice', 95],
  ]);
  for (const slot of ['lunch', 'dinner']) {
    const items = day.items.filter((i) => i.section === slot).map((i) => ({ ...item(i.name, i.price), lineId: i.id, reviewed: true }));
    const r = await publish(items, { slot, extractionId: day.extractionId });
    assert.equal(r.status, 201, r.data.error);
  }
  const chalk = await read('fixtures/chalk-board.jpg');
  assert.deepEqual(chalk.items.slice(0, 4).map((i) => i.price), [80, 90, 120, 95]);
  assert.equal(chalk.items[4].price, null);
});

/* ---------- Ways to get the meal ---------- */

test('drop, pickup and room delivery change the total; delivery needs an address; kitchens hand over pickups by code', async () => {
  const { data } = await publish([item('Thali', 100)]);
  const s = await signIn('m1');
  const hold = (await post('/orders', s, { menuId: data.menu.id, items: [{ itemId: data.menu.items[0].id, quantity: 1 }] })).data.order;
  const mode = (body) => api(`/orders/${hold.id}`, { method: 'PATCH', token: s, body });
  assert.equal(hold.bill.total, 107);
  assert.equal((await mode({ mode: 'DELIVERY' })).status, 400);
  assert.equal((await mode({ mode: 'DELIVERY', address: 'Hostel 5, room 212' })).data.order.bill.total, 130);
  assert.equal((await mode({ mode: 'PICKUP' })).data.order.bill.total, 100);
  const paid = (await post(`/orders/${hold.id}/pay`, s, { method: 'UPI' })).data.order;
  assert.equal((await mode({ mode: 'DROP' })).status, 409); // paid orders are fixed

  await post(`/provider/menus/${data.menu.id}/close`, kitchen);
  await post(`/provider/menus/${data.menu.id}/status`, kitchen, { status: 'PREPARING' });
  assert.equal((await post(`/provider/orders/${paid.id}/handover`, kitchen, { code: paid.handoverCode })).status, 409);
  await post(`/provider/menus/${data.menu.id}/status`, kitchen, { status: 'READY' });
  assert.equal((await post(`/ops/menus/${data.menu.id}/pickup`, ops)).status, 409); // nothing for the rider
  assert.equal((await post(`/provider/orders/${paid.id}/handover`, kitchen, { code: paid.handoverCode })).status, 200);
});

test('kitchens near another college can be booked for pickup or delivery, not for a drop', async () => {
  const { data } = await publish([item('Thali', 100)]); // serves IIT Bombay only
  const far = await signIn('n1', 'vjti');
  const near = await signIn('n2', 'iim-mumbai');
  const seen = async (token, q) => (await api(`/menus?${q}`, { token })).data.menus.find((m) => m.id === data.menu.id);
  assert.equal(await seen(near, ''), undefined);
  const view = await seen(near, 'nearby=1');
  assert.deepEqual(view.modes, ['PICKUP', 'DELIVERY']);
  assert.equal(view.near.place, 'IIT Bombay, Powai');
  assert.equal(view.items[0].total, 100);
  assert.equal(await seen(far, 'nearby=1'), undefined);
  const paid = (await order(near, data.menu)).data.order;
  assert.equal(paid.mode, 'PICKUP');
  assert.equal((await order(far, data.menu)).status, 400);
});

/* ---------- Meal packs ---------- */

test('a meal pack pays for plates, books by itself when asked, and gives meals back on cancel', async () => {
  const s = await signIn('p1');
  const { offers } = (await api('/packs', { token: s })).data;
  assert.ok(offers.some((o) => o.providerId === 'prov-aai'));
  const bought = (await post('/packs', s, { providerId: 'prov-aai' })).data;
  assert.equal(bought.mode, 'simulated');
  const pass = (await post(`/packs/${bought.passId}/confirm`, s)).data.pack;
  assert.equal(pass.left, 5);
  assert.equal((await api(`/packs/${pass.id}`, { method: 'PATCH', token: s, body: { auto: { slot: 'dinner', diet: 'veg' } } })).status, 200);

  await publish([{ ...item('Egg Curry', 95), diet: 'egg' }, item('Khichdi', 80)]);
  let [o] = (await api('/orders', { token: s })).data.orders;
  assert.equal(o.items[0].name, 'Khichdi');
  assert.equal(o.bill.total, 0);
  const left = async () => (await api('/packs', { token: s })).data.mine[0].left;
  assert.equal(await left(), 4);
  await post(`/orders/${o.id}/cancel`, s);
  assert.equal(await left(), 5);

  const lunch = (await publish([item('Special', 150), item('Rice', 60)], { slot: 'lunch' })).data.menu;
  const hold = async (n) => (await post('/orders', s, { menuId: lunch.id, items: [{ itemId: lunch.items[n].id, quantity: 1 }] })).data.order;
  assert.equal((await post(`/orders/${(await hold(0)).id}/pay`, s, { passId: pass.id })).status, 409); // above the ₹120 cap
  assert.equal((await post(`/orders/${(await hold(1)).id}/pay`, s, { passId: pass.id })).status, 200);
  assert.equal((await post(`/orders/${(await order(await signIn('p2'), lunch, 1)).data.order.id}/cancel`, s)).status, 404);
  assert.equal((await post(`/packs/${pass.id}/refund`, s)).data.amount, 360); // 4 of 5 meals from ₹450
});

/* ---------- Reviews, suggestions, nearby picks ---------- */

test('reviews are anonymous, tied to a delivered order, and hidden after three reports', async () => {
  const { data } = await publish([item('Thali', 100)]);
  const students = await Promise.all(['1', '2', '3', '4'].map((n) => signIn(`r${n}`)));
  const orders = [];
  for (const t of students) orders.push((await order(t, data.menu)).data.order);
  await deliver(data.menu, orders);
  const dishId = orders[0].items[0].dishId;
  const say = (n, text) => post(`/orders/${orders[n].id}/feedback`, students[n], { votes: [{ dishId, worth: true, reorder: true, text }] });
  assert.equal((await say(0, 'x'.repeat(241))).status, 400);
  await say(0, 'Very spicy but tasty'); await say(1, 'Spicy and fresh'); await say(2, 'Fresh, good portion');
  const get = async () => (await api(`/dishes/${encodeURIComponent(dishId)}?collegeId=iit-bombay`)).data;
  let d = await get();
  assert.equal(d.reviews.length, 3);
  assert.equal(d.shares, null); // three voters is below the minimum
  assert.match(d.summary.text, /spicy \(2\)/);
  assert.ok(!/studentKey|orderId|GK-/.test(JSON.stringify(d)));
  for (const t of students.slice(1)) await post(`/reviews/${d.reviews[0].id}/report`, t);
  assert.equal((await get()).reviews.length, 2);
  const [rep] = (await api('/ops/overview', { token: ops })).data.reports;
  await post(`/ops/reviews/${rep.id}`, ops, { hidden: false });
  assert.equal((await get()).reviews.length, 3);
  assert.equal((await api('/me', { token: students[0] })).data.student.badge, 'First taste');

  // Suggestions: avoid what they would not order again, explain the rest, and respect a typed budget and diet.
  await post(`/orders/${orders[3].id}/feedback`, students[3], { votes: [{ dishId, reorder: false }] });
  await publish([item('Thali', 100), item('Jeera Rice', 70), { ...item('Egg Rice', 65), diet: 'egg' }], { slot: 'late-night' });
  const names = async (t, q) => (await api(`/suggestions?q=${encodeURIComponent(q)}`, { token: t })).data.items;
  assert.ok(!(await names(students[3], '')).some((i) => i.dishId === dishId));
  assert.ok((await names(students[0], '')).find((i) => i.dishId === dishId).why.includes('order it again'));
  const asked = await names(students[0], 'veg jeera rice under 80');
  assert.equal(asked[0].name, 'Jeera Rice');
  assert.ok(asked.every((i) => i.diet === 'veg' && i.total <= 80));
});

test('recent votes decide the order, but the shown percentage stays a plain count', () => {
  const votes = [
    ...Array.from({ length: 6 }, (_, i) => ({ dishId: 'old', filling: true, reorder: true, weight: i < 3 ? 0.01 : 0.01 })),
    ...Array.from({ length: 6 }, (_, i) => ({ dishId: 'fading', filling: i < 3, reorder: true, weight: i < 3 ? 0.01 : 1 })),
  ];
  const [first, second] = rankDishes([{ dishId: 'old' }, { dishId: 'fading' }], aggregateVotes(votes), 'filling', 5);
  assert.deepEqual([first.dishId, first.percent], ['old', 100]);
  assert.deepEqual([second.dishId, second.percent], ['fading', 50]);
});

/* ---------- Payments ---------- */

test('Razorpay payments need a valid signature, and cancelling sends the money back', async (t) => {
  process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
  process.env.RAZORPAY_KEY_SECRET = 'secret';
  const realFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.razorpay.com')) return realFetch(url, init);
    calls.push([String(url), JSON.parse(init.body)]);
    return new Response(JSON.stringify({ id: String(url).endsWith('/orders') ? 'order_1' : 'rfnd_1' }), { status: 200 });
  };
  t.after(() => { global.fetch = realFetch; delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET; });

  const { data } = await publish([item('Thali', 100)]);
  const s = await signIn('z1');
  const hold = (await post('/orders', s, { menuId: data.menu.id, items: [{ itemId: data.menu.items[0].id, quantity: 1 }] })).data.order;
  assert.equal((await post(`/orders/${hold.id}/pay`, s, { method: 'UPI' })).status, 402); // cannot skip paying
  const started = (await post(`/orders/${hold.id}/payment`, s)).data;
  assert.equal(started.amount, 10700);
  const sign = (id) => require('node:crypto').createHmac('sha256', 'secret').update(`order_1|${id}`).digest('hex');
  const pay = (signature) => post(`/orders/${hold.id}/pay`, s, { method: 'RAZORPAY', proof: { paymentId: 'pay_1', signature } });
  assert.equal((await pay(sign('pay_2'))).status, 402);
  assert.equal((await pay(sign('pay_1'))).status, 200);
  await post(`/orders/${hold.id}/cancel`, s);
  await new Promise((r) => { setTimeout(r, 30); });
  assert.deepEqual(calls.at(-1), ['https://api.razorpay.com/v1/payments/pay_1/refund', { amount: 10700 }]);
  assert.equal((await api(`/orders/${hold.id}`, { token: s })).data.order.refund.status, 'REFUNDED');
});

/* ---------- Live Swiggy restaurants ---------- */

test('real Swiggy restaurants near the college become bookable menus, without touching any Swiggy order tool', async (t) => {
  live.clearCache();
  const calls = [];
  const original = { getSession: swiggy.getSession, ensure: swiggy.ensureInitializedAndTools, callTool: swiggy.callTool };
  t.after(() => { Object.assign(swiggy, { getSession: original.getSession, ensureInitializedAndTools: original.ensure, callTool: original.callTool }); live.clearCache(); });
  const props = (...names) => ({ inputSchema: { properties: Object.fromEntries(names.map((n) => [n, {}])) } });
  swiggy.getSession = (sid) => (sid === 'sid1' ? { ok: true } : null);
  swiggy.ensureInitializedAndTools = async () => [
    { name: 'search_restaurants', ...props('query', 'latitude', 'longitude', 'addressId') },
    { name: 'get_restaurant_menu', ...props('restaurantId', 'latitude', 'longitude', 'page', 'pageSize') },
    { name: 'get_addresses', ...props() }, { name: 'place_food_order', ...props('addressId') },
  ];
  // Shapes follow Swiggy's published reference for each tool.
  swiggy.callTool = async (_s, name, args) => {
    calls.push([name, args]);
    const data = {
      search_restaurants: { restaurants: [
        { id: '11', name: 'Real Thali House', cuisines: ['North Indian'], avgRating: 4.3, areaName: 'Powai', distanceKm: 1.2, availabilityStatus: 'OPEN' },
        { id: '12', name: 'Shut Kitchen', cuisines: ['Thalis'], availabilityStatus: 'CLOSED' },
        { id: '13', name: 'Far Kitchen', cuisines: ['Thalis'], distanceKm: 14, availabilityStatus: 'OPEN' },
      ] },
      get_restaurant_menu: { restaurant: { id: '11', name: 'Real Thali House' }, categories: [
        { title: 'Thalis', items: [{ id: 'a', name: 'Mini Veg Thali', price: 129, isVeg: true, inStock: 1 }, { id: 'b', name: 'Dal Khichdi', price: 110, isVeg: true }, { id: 'c', name: 'Sold Out Thali', price: 99, inStock: 0 }] },
        { title: 'More', subcategories: [{ title: 'Rice', items: [{ id: 'd', name: 'Chicken Rice', price: 160, isVeg: false }, { id: 'e', name: 'Party Platter', price: 900 }] }] },
      ] },
      get_addresses: { addresses: [{ id: 'x', addressLine: 'Hostel 5, IIT Bombay, Powai', phoneNumber: '99999', addressTag: 'Hostel' }] },
    }[name];
    return { data: { success: true, data } };
  };
  const cookie = { headers: { cookie: 'swiggy_live_sid=sid1' } };
  const url = `/live-menus?collegeId=iit-bombay&slot=dinner&date=${DATE}`;
  assert.equal((await api(url)).status, 401);
  const { menus } = (await api(url, cookie)).data;
  assert.equal(menus.length, 1);
  assert.equal(menus[0].provider.kitchen, 'Real Thali House');
  assert.deepEqual(menus[0].items.map((i) => [i.name, i.price, i.diet]), [['Dal Khichdi', 110, 'veg'], ['Mini Veg Thali', 129, 'veg'], ['Chicken Rice', 160, 'non-veg']]);
  assert.equal(calls[0][1].latitude, findCollege('iit-bombay').lat);

  const before = calls.length;
  await api(url, cookie);
  assert.equal(calls.length, before); // cached, so Swiggy is not asked again

  // Booking uses the server's copy of the price, and operations moves it along.
  const s = await signIn('w1');
  const o = (await order(s, menus[0], 1)).data.order;
  assert.equal(o.bill.total, 136);
  assert.equal(o.live, true);
  await post(`/ops/menus/${menus[0].id}/advance`, ops);
  await post(`/ops/menus/${menus[0].id}/advance`, ops);
  await post(`/ops/menus/${menus[0].id}/pickup`, ops);
  assert.equal((await post(`/ops/orders/${o.id}/handover`, ops, { code: o.handoverCode })).status, 200);
  assert.ok(calls.every(([n]) => /^(search_|get_)/.test(n)));

  const { addresses } = (await api('/swiggy-addresses', cookie)).data;
  assert.equal(addresses[0].college.place, 'IIT Bombay, Powai');
  assert.ok(!JSON.stringify(addresses).includes('99999'));
});
