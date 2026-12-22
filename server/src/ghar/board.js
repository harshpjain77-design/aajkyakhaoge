const store = require('../db/store');
const clock = require('./clock');
const { fail } = require('./errors');
const { SETTINGS } = require('./config');
const { findCollege, placeName } = require('./colleges');
const { aggregateVotes, percent, QUESTIONS } = require('./ranking');
const { reportedReviews } = require('./picks');
const {
  CONFIRMED, ACTIVE, getMenu, providerOf, ordersFor, reserved, menuState, menuView, stamp, canRate, ensureDemoMenus,
} = require('./service');

const db = () => store.getData().ghar;

function providerDashboard(provider) {
  ensureDemoMenus();
  const cut = SETTINGS.commissionPct / 100;
  const view = (menu) => {
    const live = ordersFor(menu.id).filter((o) => CONFIRMED.includes(o.status));
    const itemSales = live.reduce((s, o) => s + o.bill.itemTotal, 0);
    const deduction = Math.round(itemSales * cut);
    return {
      ...menuView(menu),
      counts: live.reduce((acc, o) => ({ ...acc, [o.status]: (acc[o.status] || 0) + 1 }), {}),
      cookList: menu.items.map((i) => ({
        itemId: i.id,
        name: i.name,
        quantity: live.flatMap((o) => o.items).filter((x) => x.itemId === i.id).reduce((s, x) => s + x.quantity, 0),
      })),
      // Bag labels only. The pickup code stays with the student, so a kitchen cannot fake a delivery.
      packingList: live.map((o) => ({
        bag: o.id, status: o.status, mode: o.mode, goesTo: placeName(findCollege(o.dropPointId)),
        items: o.items.map((i) => {
          const swapped = o.substitution?.status === 'ACCEPTED' && o.substitution.itemId === i.itemId;
          return { name: swapped ? o.substitution.to : i.name, quantity: i.quantity };
        }),
        substitution: o.substitution?.status || null,
      })),
      earnings: { itemSales, deduction, estimated: itemSales - deduction, commissionPct: SETTINGS.commissionPct },
    };
  };
  const mine = db().menus.filter((m) => m.providerId === provider.id);
  const isPast = (m) => m.date < clock.today() || m.status === 'CANCELLED';
  return {
    analytics: analytics(provider, mine),
    menus: mine.filter((m) => !isPast(m)).sort((a, b) => a.dropAt - b.dropAt).map(view),
    history: mine.filter(isPast).sort((a, b) => b.dropAt - a.dropAt).slice(0, 20).map(view),
  };
}

function opsPickup(menuId) {
  const menu = getMenu(menuId);
  const ready = ordersFor(menuId).filter((o) => o.status === 'READY' && o.mode !== 'PICKUP');
  if (!ready.length) fail(409, 'No bags are ready for pickup from this kitchen.');
  for (const o of ready) stamp(o, 'PICKED_UP');
  store.persist();
  return menuView(menu);
}

const atHandover = (o) => o.status === 'PICKED_UP' || (o.mode === 'PICKUP' && o.status === 'READY');

/** Only the student knows the code, so entering it proves they are standing there. */
function handover(orderId, code, provider) {
  const order = db().orders.find((o) => o.id === orderId) || fail(404, 'Order not found.');
  if (provider && (order.providerId !== provider.id || order.mode !== 'PICKUP')) fail(404, 'Order not found.');
  if (!atHandover(order)) fail(409, 'This bag is not ready to hand over yet.');
  if (order.handoverAttempts >= 5) fail(429, 'Too many wrong codes for this bag. Check the student’s order screen with support.');
  if (order.handoverCode !== code) {
    order.handoverAttempts += 1;
    store.persist();
    fail(400, 'That code does not match this bag.');
  }
  stamp(order, 'DELIVERED');
  store.persist();
}

function opsMissed(orderId) {
  const order = db().orders.find((o) => o.id === orderId) || fail(404, 'Order not found.');
  if (!atHandover(order)) fail(409, 'This bag is not ready to hand over yet.');
  if (clock.now() < getMenu(order.menuId).dropAt + SETTINGS.gateWaitMinutes * 6e4) {
    fail(409, `Wait ${SETTINGS.gateWaitMinutes} minutes after the drop time before marking a bag as missed.`);
  }
  stamp(order, 'MISSED');
  store.persist();
}

/** Restaurants from Swiggy have no owner signed in here, so operations moves those demo bookings along. */
function advanceLive(menuId) {
  const menu = getMenu(menuId);
  if (!menu.live) fail(403, 'This kitchen moves its own orders along.');
  const batch = ordersFor(menuId);
  if (menuState(menu) === 'OPEN') menu.status = 'CLOSED';
  const next = batch.some((o) => o.status === 'PLACED') ? ['PLACED', 'PREPARING'] : ['PREPARING', 'READY'];
  for (const o of batch) if (o.status === next[0]) stamp(o, next[1]);
  store.persist();
}

/** What sold, what did not, and how much to cook next time. */
function analytics(provider, menus) {
  const orders = db().orders.filter((o) => o.providerId === provider.id && CONFIRMED.includes(o.status));
  if (!orders.length) return null;
  const stats = aggregateVotes(Object.values(db().votes).map((v) => ({ dishId: v.dishId, ...v.answers })));
  const closed = menus.filter((m) => m.status !== 'CANCELLED' && menuState(m) === 'CLOSED').sort((a, b) => b.dropAt - a.dropAt);
  const sold = (menu, dishId) => ordersFor(menu.id).filter((o) => CONFIRMED.includes(o.status))
    .flatMap((o) => o.items).filter((i) => i.dishId === dishId).reduce((s, i) => s + i.quantity, 0);
  const dishIds = [...new Set(menus.flatMap((m) => m.items.map((i) => i.dishId)))];
  const dishes = dishIds.map((id) => {
    const runs = closed.filter((m) => m.items.some((i) => i.dishId === id));
    const counts = runs.map((m) => sold(m, id));
    const capacity = runs.reduce((s, m) => s + m.items.find((i) => i.dishId === id).capacity, 0);
    const recent = counts.slice(0, 5);
    const st = stats.get(id);
    return {
      id, name: db().dishes[id].name, sold: menus.reduce((s, m) => s + sold(m, id), 0),
      sellThrough: rate(counts.reduce((a, b) => a + b, 0), capacity),
      cookNext: recent.length ? Math.max(1, Math.ceil((recent.reduce((a, b) => a + b, 0) / recent.length) * 1.15)) : null,
      // Below the voter minimum a percentage could point at one student, so it stays hidden.
      feedback: st && st.voters >= SETTINGS.minVoters ? Object.fromEntries(QUESTIONS.map((q) => [q, percent(st[q])])) : null,
      voters: st?.voters || 0,
    };
  }).sort((a, b) => b.sold - a.sold);
  const perStudent = orders.reduce((acc, o) => (o.studentKey ? { ...acc, [o.studentKey]: (acc[o.studentKey] || 0) + 1 } : acc), {});
  const bySlot = orders.reduce((acc, o) => {
    const label = getMenu(o.menuId).slotLabel;
    acc[label] ||= { orders: 0, sales: 0 };
    acc[label].orders += 1;
    acc[label].sales += o.bill.itemTotal;
    return acc;
  }, {});
  return { orders: orders.length, repeat: rate(Object.values(perStudent).filter((n) => n > 1).length, Object.keys(perStudent).length), bySlot, dishes };
}

function setProviderStatus(id, status) {
  const provider = db().providers.find((p) => p.id === id) || fail(404, 'Kitchen not found.');
  provider.status = status;
  store.persist();
}

const rate = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const average = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);

function metrics() {
  const { orders, menus, votes, views, counters, dishes } = db();
  const placed = orders.filter((o) => o.history.some((h) => h.status === 'PLACED'));
  const delivered = orders.filter((o) => o.status === 'DELIVERED');
  const menuById = new Map(menus.map((m) => [m.id, m]));
  const uploads = menus.map((m) => m.upload).filter(Boolean);
  const buyers = new Set(placed.map((o) => `${o.menuId}::${o.studentKey}`));
  const trips = new Set(delivered.map((o) => { const m = menuById.get(o.menuId); return `${m.date}|${m.slot}|${o.dropPointId}`; }));
  const onTime = delivered.filter((o) => Date.parse(o.history.at(-1).at) <= menuById.get(o.menuId).dropAt + 10 * 6e4);
  const perStudent = placed.reduce((acc, o) => (o.studentKey ? { ...acc, [o.studentKey]: (acc[o.studentKey] || 0) + 1 } : acc), {});
  const fromPicks = placed.filter((o) => o.source === 'picks');
  const repeatPicks = fromPicks.filter((p) => placed.some((o) => o.studentKey && o.studentKey === p.studentKey && o.createdAt > p.createdAt
    && o.items.some((i) => p.items.some((x) => x.dishId === i.dishId))));
  const eligible = new Set(delivered.filter((o) => o.studentKey).flatMap((o) => o.items.filter((i) => canRate(o, i)).map((i) => `${o.studentKey}::${i.dishId}`)));
  const votesByDish = Object.values(votes).reduce((acc, v) => ({ ...acc, [v.dishId]: (acc[v.dishId] || 0) + 1 }), {});
  return {
    slots: {
      menuUploadSeconds: average(uploads.map((u) => u.seconds)),
      correctionRate: rate(uploads.reduce((s, u) => s + u.linesCorrected, 0), uploads.reduce((s, u) => s + u.linesRead, 0)),
      menuToOrder: rate(Object.keys(views).filter((k) => buyers.has(k)).length, Object.keys(views).length),
      fulfilment: rate(delivered.length, placed.length),
      oversold: menus.filter((m) => m.items.some((i) => reserved(m, i.id) > i.capacity)).length,
      onTime: rate(onTime.length, delivered.length),
      ordersPerTrip: trips.size ? Number((delivered.length / trips.size).toFixed(1)) : null,
      repeatStudents: rate(Object.values(perStudent).filter((n) => n > 1).length, Object.keys(perStudent).length),
    },
    picks: {
      opens: counters.picksViews,
      ordersFromPicks: fromPicks.length,
      pickToOrder: rate(fromPicks.length, counters.picksViews),
      repeatPicks: rate(repeatPicks.length, fromPicks.length),
      voteRate: rate(Object.keys(votes).filter((k) => eligible.has(k)).length, eligible.size),
      dishesPastThreshold: Object.keys(dishes).filter((id) => (votesByDish[id] || 0) >= SETTINGS.minVoters).length,
      votesRejected: counters.votesRejected,
    },
  };
}

function opsOverview() {
  const upcoming = db().menus.filter((m) => m.status !== 'CANCELLED' && m.date >= clock.addDays(clock.today(), -1));
  const drops = {};
  for (const m of upcoming) {
    for (const o of ordersFor(m.id).filter((x) => CONFIRMED.includes(x.status) && x.mode !== 'PICKUP')) {
      const key = `${m.date}|${m.slot}|${o.dropPointId}`;
      drops[key] ||= { key, date: m.date, slotLabel: m.slotLabel, dropAt: m.dropAt, place: placeName(findCollege(o.dropPointId)), bags: [] };
      drops[key].bags.push({
        id: o.id, kitchen: providerOf(m).kitchen, status: o.status, mode: o.mode, address: ACTIVE.includes(o.status) ? o.address : '',
        items: o.items.map((i) => `${i.quantity} × ${o.substitution?.status === 'ACCEPTED' && o.substitution.itemId === i.itemId ? o.substitution.to : i.name}`),
      });
    }
  }
  return {
    providers: db().providers.filter((p) => p.source !== 'swiggy').map(({ passwordHash, ...p }) => ({ ...p, place: placeName(findCollege(p.collegeId)) })),
    colleges: db().colleges.filter((c) => c.status === 'PENDING'),
    reports: reportedReviews(),
    menus: upcoming.sort((a, b) => a.dropAt - b.dropAt).map((m) => ({
      id: m.id, kitchen: providerOf(m).kitchen, date: m.date, slotLabel: m.slotLabel, state: menuState(m),
      orders: ordersFor(m.id).filter((o) => CONFIRMED.includes(o.status)).length,
      live: Boolean(m.live),
      placed: ordersFor(m.id).filter((o) => o.status === 'PLACED').length,
      preparing: ordersFor(m.id).filter((o) => o.status === 'PREPARING').length,
      ready: ordersFor(m.id).filter((o) => o.status === 'READY' && o.mode !== 'PICKUP').length,
    })),
    drops: Object.values(drops).sort((a, b) => a.dropAt - b.dropAt),
    refunds: db().orders.filter((o) => o.refund && o.refund.amount + (o.refund.meals || 0) > 0).slice(-20).reverse().map((o) => ({ id: o.id, ...o.refund })),
    metrics: metrics(),
  };
}

module.exports = { providerDashboard, opsPickup, handover, opsMissed, advanceLive, setProviderStatus, opsOverview };
