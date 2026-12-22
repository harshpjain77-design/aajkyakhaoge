/**
 * Fills Campus Picks for a presentation by running simulated students through the real order flow.
 * The app shows a "simulated data" notice wherever these votes appear.
 * Stop the server first, then run: npm --prefix server run demo:picks
 */
const net = require('net');
const { port } = require('../src/config/env');
const { demoMode } = require('../src/ghar/config');

const REVIEWS = ['Tastes like home, portion is good', 'Fresh and hot, worth the price', 'Bit oily but filling', 'Good portion for the price', 'Homely taste, not too spicy'];

async function run() {
  const store = require('../src/db/store');
  const clock = require('../src/ghar/clock');
  const auth = require('../src/ghar/auth');
  const svc = require('../src/ghar/service');
  const picks = require('../src/ghar/picks');
  const board = require('../src/ghar/board');
  const realNow = clock.now;
  const db = store.getData().ghar;
  if (db.containsSimulatedVotes) return console.log('Simulated votes are already there. Delete server/data/store.json to start over.');

  const yesterday = clock.addDays(clock.today(), -1);
  const at = (t) => { const ms = clock.at(yesterday, t); clock.now = () => ms; };
  const provider = db.providers.find((p) => p.id === 'prov-annapurna');

  at('10:00');
  const students = [];
  for (const [collegeId, count] of [['iit-bombay', 8], ['iim-mumbai', 6]]) {
    for (let i = 1; i <= count; i += 1) {
      const email = `simulated${i}@${collegeId}.example`;
      const { demoCode } = await auth.requestOtp(email);
      auth.verifyStudent({ email, code: demoCode });
      students.push(Object.values(db.students).at(-1));
    }
  }
  svc.listMenus({ collegeId: 'iit-bombay' });
  for (const menu of db.menus.filter((m) => m.date === yesterday && m.providerId === provider.id)) {
    at('10:05');
    const orders = [];
    for (const s of students) {
      const items = menu.items.filter((i) => svc.itemView(menu, i).remaining > 0).map((i) => ({ itemId: i.id, quantity: 1 }));
      if (!items.length) continue;
      const hold = svc.createHold(s, { menuId: menu.id, source: 'menu', items });
      orders.push([s, svc.payOrder(s, hold.id, { method: 'UPI' })]);
    }
    svc.closeMenu(provider, menu.id);
    svc.setBatchStatus(provider, menu.id, 'PREPARING');
    svc.setBatchStatus(provider, menu.id, 'READY');
    board.opsPickup(menu.id);
    clock.now = () => menu.dropAt;
    orders.forEach(([s, o], n) => {
      board.handover(o.id, o.handoverCode);
      picks.submitFeedback(s, o.id, o.items.map((i, k) => ({
        dishId: i.dishId, worth: (n * 3 + k) % 8 > k, filling: (n * 5 + k * 2) % 8 > 3 - k, reorder: (n + k * 3) % 8 > 2,
        text: k === n % o.items.length ? REVIEWS[n % REVIEWS.length] : '',
      })));
    });
  }
  clock.now = realNow;
  db.containsSimulatedVotes = true;
  store.persist();
  return console.log('Done. Campus Picks for IIT Bombay and IIM Mumbai now has simulated votes, and the app labels them as simulated.');
}

if (!demoMode) {
  console.error('This only runs in demo mode.');
  process.exit(1);
}
net.connect(port, '127.0.0.1')
  .on('connect', () => { console.error(`Stop the server on port ${port} first, or it will overwrite this data.`); process.exit(1); })
  .on('error', () => run().catch((err) => { console.error(err); process.exit(1); }));
