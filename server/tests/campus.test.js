const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStorePath = path.join(os.tmpdir(), `swiggy-campus-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.DATA_FILE = tmpStorePath;

const app = require('../src/app');
const store = require('../src/db/store');
const { calculateContributionModel, computeAllInItemPrice } = require('../src/utils/campusBilling');
const { recommendBudgetMeals } = require('../src/utils/budgetBuddy');
const { getAllCampusItems, SLOTS } = require('../src/data/campusSeed');

let server;
let baseUrl;
const GUEST = 'guest-campus-qa';

test.before(async () => {
  store.reset();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (fs.existsSync(tmpStorePath)) fs.unlinkSync(tmpStorePath);
});

async function api(urlPath, { method = 'GET', body, guestId = GUEST } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Guest-Id': guestId },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('unit economics formula matches Campus Drop PDF Page 3 exactly', () => {
  assert.equal(calculateContributionModel({ ordersPerTrip: 1 }).swiggyContribution, -35);
  assert.equal(calculateContributionModel({ ordersPerTrip: 2 }).swiggyContribution, -5);
  assert.equal(calculateContributionModel({ ordersPerTrip: 3 }).swiggyContribution, 5);
  assert.equal(calculateContributionModel({ ordersPerTrip: 5 }).swiggyContribution, 13);
  assert.equal(calculateContributionModel({ ordersPerTrip: 10 }).swiggyContribution, 19);
  assert.equal(calculateContributionModel({ ordersPerTrip: 5 }).breakEvenOrders, 2.4);

  // Discount rules from Page 4
  assert.equal(calculateContributionModel({ ordersPerTrip: 10, discountType: 'swiggy_15' }).swiggyContribution, 1);
  assert.equal(calculateContributionModel({ ordersPerTrip: 10, discountType: 'restaurant_10' }).swiggyContribution, 17);
});

test('Budget Buddy enforces hard all-in budget, diet, stock, and returns top 3 without inventing items', () => {
  const slot = { ...SLOTS[1], isOpen: true };
  const result = recommendBudgetMeals({
    items: getAllCampusItems(),
    slot,
    query: 'Veg, under ₹150',
  });
  assert.equal(result.suggestions.length, 3);
  assert.ok(result.allSuggestions.length >= 3);
  for (const s of result.allSuggestions) {
    assert.equal(s.veg, true);
    const verifyPrice = computeAllInItemPrice(s.priceBreakdown.mealPrice, 7, 0.05);
    assert.equal(s.priceBreakdown.allInTotal, verifyPrice.allInTotal);
    assert.ok(s.priceBreakdown.allInTotal <= 150, `Expected <= 150, got ${s.priceBreakdown.allInTotal}`);
    assert.ok(s.reason.length > 10);
  }
});

test('full Campus Drop lifecycle: verify, separate slot cart, bag code handover, rating -> Campus Picks, menu vote, missed pickup, privacy delete', async () => {
  const ov = await api('/api/campus/overview');
  assert.equal(ov.status, 200);
  assert.equal(ov.data.slots.length, 2);
  assert.equal(ov.data.partners.length, 6);

  // Student verification
  const ver = await api('/api/campus/verify', {
    method: 'POST',
    body: { email: 'student@iitb.ac.in', hostelId: 'hostel-a', collegeName: 'IIT Demo Campus' },
  });
  assert.equal(ver.status, 200);
  assert.equal(ver.data.student.verified, true);

  // Multi-restaurant individual ordering inside the SAME dinner drop slot!
  const add1 = await api('/api/campus/cart/items', {
    method: 'POST',
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', itemId: 'cd-rajma-bowl', quantity: 1 },
  });
  assert.equal(add1.status, 200);
  const add2 = await api('/api/campus/cart/items', {
    method: 'POST',
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', itemId: 'cd-masala-dosa', quantity: 1 },
  });
  assert.equal(add2.status, 200);
  assert.equal(add2.data.items.length, 2);
  assert.equal(add2.data.bill.studentFee, 7);

  // Lunch slot cart remains strictly separate!
  const lunchCart = await api('/api/campus/cart?slotId=lunch-1230');
  assert.equal(lunchCart.data.items.length, 0);

  // Place order with Phase 2 Closing-Time Special bundled inside existing drop
  const placed = await api('/api/campus/orders', {
    method: 'POST',
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', paymentMethod: 'UPI', includeClosingSpecialId: 'cs-1' },
  });
  assert.equal(placed.status, 201);
  const order = placed.data.order;
  assert.match(order.id, /^DROP-\d{6}$/);
  assert.match(order.bagCode, /^[A-Z][2-9]-[A-Z][2-9]$/);
  assert.equal(order.items.length, 3);

  // Advance order to AT_GATE
  for (const expected of ['SLOT_LOCKED', 'BATCH_PREPARING', 'DISPATCHED', 'AT_GATE']) {
    const step = await api(`/api/campus/orders/${order.id}/advance`, { method: 'POST' });
    assert.equal(step.status, 200);
    assert.equal(step.data.order.status, expected);
  }

  // Wrong bag code rejected
  const badCode = await api(`/api/campus/orders/${order.id}/handover`, {
    method: 'POST',
    body: { bagCode: 'XX-00' },
  });
  assert.equal(badCode.status, 400);

  // Exact sealed bag code succeeds
  const collected = await api(`/api/campus/orders/${order.id}/handover`, {
    method: 'POST',
    body: { bagCode: order.bagCode },
  });
  assert.equal(collected.status, 200);
  assert.equal(collected.data.order.status, 'COLLECTED');

  // Quick-tag rating updates Campus Picks
  const rated = await api(`/api/campus/orders/${order.id}/rate`, {
    method: 'POST',
    body: { tags: ['On-time drop', 'Value for money'] },
  });
  assert.equal(rated.status, 200);

  // Menu Vote toggle
  const vote = await api('/api/campus/menu-votes/mv-1', { method: 'POST' });
  assert.equal(vote.status, 200);
  assert.equal(vote.data.items.find((i) => i.id === 'mv-1').hasVoted, true);

  // Missed pickup support ticket flow
  await api('/api/campus/cart/items', {
    method: 'POST',
    body: { slotId: 'lunch-1230', hostelId: 'hostel-b', itemId: 'cd-podi-idli', quantity: 1 },
  });
  const ord2 = await api('/api/campus/orders', {
    method: 'POST',
    body: { slotId: 'lunch-1230', hostelId: 'hostel-b', paymentMethod: 'UPI' },
  });
  const missed = await api(`/api/campus/orders/${ord2.data.order.id}/missed-pickup`, {
    method: 'POST',
    body: { resolution: 'REDROP_NEXT_SLOT', note: 'In lab meeting' },
  });
  assert.equal(missed.status, 200);
  assert.equal(missed.data.order.status, 'MISSED_PICKUP');
  assert.match(missed.data.ticket.id, /^SUP-\d{4}$/);

  // Economics dashboard endpoint
  const econ = await api('/api/campus/economics');
  assert.equal(econ.status, 200);
  assert.equal(econ.data.tableRows.length, 5);
  assert.ok(econ.data.cutFromMvp.length >= 4);

  // Privacy deletion wipes guest data cleanly
  const wiped = await api('/api/campus/privacy/data', { method: 'DELETE' });
  assert.equal(wiped.status, 200);
  const ordersAfter = await api('/api/campus/orders');
  assert.equal(ordersAfter.data.orders.length, 0);
});

test('spatial-temporal batch planner auto-splits trips, staggers kitchen prep, and flags crisp items', async () => {
  const { buildBatchPlan } = require('../src/utils/batchPlanner');
  const { SLOTS: s, HOSTELS: h, CAMPUS_PARTNERS: p } = require('../src/data/campusSeed');

  // 14 bags in one cluster must auto-split into 2 trips (max 10 bags/trip)
  const plan = buildBatchPlan({
    slots: [s[1]],
    hostels: h,
    partners: p,
    seedBatches: [
      { id: 't1', slotId: 'dinner-2030', hostelId: 'hostel-a', restaurantId: 'cp-haldirams', orderCount: 7 },
      { id: 't2', slotId: 'dinner-2030', hostelId: 'hostel-b', restaurantId: 'cp-mtr', orderCount: 7 },
    ],
    liveOrders: [],
    maxBagsPerTrip: 10,
  });

  assert.equal(plan.trips.length, 2);
  assert.equal(plan.trips[0].bagCount, 10);
  assert.equal(plan.trips[1].bagCount, 4);
  assert.equal(plan.slotClusterSummary[0].splitRequired, true);

  // Kitchen tickets sorted slowest prepLeadMins first so food finishes together
  assert.ok(plan.kitchenTickets.length === 2);
  assert.ok(plan.kitchenTickets[0].prepLeadMins >= plan.kitchenTickets[1].prepLeadMins);

  // Dosa ticket must flag CRISP_SENSITIVE
  const mtr = plan.kitchenTickets.find((k) => k.partnerId === 'cp-mtr');
  assert.equal(mtr.hasCrispSensitive, true);

  // Ops endpoint returns mitigations & live batch tickets
  const ops = await api('/api/campus/ops');
  assert.equal(ops.status, 200);
  assert.ok(ops.data.trips.length >= 1);
  assert.ok(ops.data.mitigations.length >= 4);
});

test('live Swiggy MCP dishes can be added straight into Campus Drop cart and checked out', async () => {
  const added = await api('/api/campus/cart/live-item', {
    method: 'POST',
    guestId: 'guest-live-bridge',
    body: {
      slotId: 'dinner-2030',
      hostelId: 'hostel-a',
      itemId: 'swiggy-998811',
      restaurantName: 'Meghana Foods (Live)',
      name: 'Meghana Special Chicken Biryani',
      price: 320,
      veg: false,
      quantity: 1,
    },
  });
  assert.equal(added.status, 200);
  assert.equal(added.data.items.length, 1);
  assert.equal(added.data.items[0].isLiveSwiggy, true);
  assert.equal(added.data.bill.studentFee, 7);

  const ord = await api('/api/campus/orders', {
    method: 'POST',
    guestId: 'guest-live-bridge',
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', paymentMethod: 'UPI' },
  });
  assert.equal(ord.status, 201);
  assert.equal(ord.data.order.items[0].isLiveSwiggy, true);
  assert.match(ord.data.order.bagCode, /^[A-Z][2-9]-[A-Z][2-9]$/);
});

test('Budget Buddy shows closest in-stock diet-matching alternatives clearly marked when few options fit under budget', () => {
  const slot = { ...SLOTS[1], isOpen: true };
  const result = recommendBudgetMeals({
    items: getAllCampusItems(),
    slot,
    dietOverride: 'veg',
    budgetOverride: 60,
  });
  assert.equal(result.suggestions.length, 0);
  assert.equal(result.fewOptionsUnderBudget, true);
  assert.equal(result.closestAlternatives.length, 3);
  for (const alt of result.closestAlternatives) {
    assert.equal(alt.veg, true);
    assert.equal(alt.isClosestAlternative, true);
    assert.ok(alt.overBudgetBy > 0);
    assert.equal(alt.priceBreakdown.allInTotal, 60 + alt.overBudgetBy);
  }
});

test('Budget Buddy optional weekly budget and search-to-order conversion tracking work end-to-end', async () => {
  const guest = 'guest-buddy-mvp';

  const setWeekly = await api('/api/campus/budget-buddy/settings', {
    method: 'PUT',
    guestId: guest,
    body: { weeklyBudget: 600 },
  });
  assert.equal(setWeekly.status, 200);
  assert.equal(setWeekly.data.weeklyBudgetStatus.weeklyBudget, 600);

  const searchRes = await api('/api/campus/budget-buddy', {
    method: 'POST',
    guestId: guest,
    body: { slotId: 'dinner-2030', diet: 'veg', budget: 150, query: 'veg', trackSearch: true },
  });
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.stats.totalSearches >= 1);
  const pickId = searchRes.data.suggestions[0].id;

  const added = await api('/api/campus/cart/items', {
    method: 'POST',
    guestId: guest,
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', itemId: pickId, quantity: 1, source: 'budget-buddy' },
  });
  assert.equal(added.status, 200);

  const ord = await api('/api/campus/orders', {
    method: 'POST',
    guestId: guest,
    body: { slotId: 'dinner-2030', hostelId: 'hostel-a', paymentMethod: 'UPI' },
  });
  assert.equal(ord.status, 201);

  const statsRes = await api('/api/campus/budget-buddy/stats', { guestId: guest });
  assert.equal(statsRes.status, 200);
  assert.ok(statsRes.data.stats.ordersConverted >= 1);
  assert.ok(statsRes.data.stats.searchToOrderRate > 0);
  assert.equal(statsRes.data.weeklyBudgetStatus.spentThisWeek, ord.data.order.bill.toPay);
  assert.equal(statsRes.data.weeklyBudgetStatus.remainingThisWeek, 600 - ord.data.order.bill.toPay);
});

test('Budget Buddy surfaces newly unlocked higher-tier meals when budget increases', () => {
  const slot = { ...SLOTS[1], isOpen: true };
  const items = getAllCampusItems();
  const res150 = recommendBudgetMeals({
    items,
    slot,
    dietOverride: 'veg',
    budgetOverride: 150,
  });
  const res240 = recommendBudgetMeals({
    items,
    slot,
    dietOverride: 'veg',
    budgetOverride: 240,
  });

  assert.ok(res240.totalMatches > res150.totalMatches, 'Higher budget should unlock more matches');
  const hasUpgradedTopPick = res240.allSuggestions
    .slice(0, 6)
    .some((item) => item.priceBreakdown.allInTotal > 150);
  assert.equal(hasUpgradedTopPick, true, 'Top picks at ₹240 should include newly unlocked >₹150 meals');
});
