const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStorePath = path.join(os.tmpdir(), `swiggy-62-65-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.DATA_FILE = tmpStorePath;

const app = require('../src/app');
const store = require('../src/db/store');
const { buildThreeWayAllowance } = require('../src/utils/pricingContext');

let server;
let baseUrl;
const GUEST = 'guest-62-65-qa';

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

test('Section 6.5: ₹149 meal under ₹200 ceiling leaves ₹51 allowance and falls back to Pickup / Scheduled Campus Drop', () => {
  // Regular flow: ₹149 + ₹39 + ₹6 + ₹7 = ₹201 (charges ₹52 > ₹51 allowance!)
  const reg = buildThreeWayAllowance({
    itemPrice: 149,
    maxTotal: 200,
    activeMethod: 'DELIVERY',
    flow: 'regular',
    timeTier: 'off_peak',
    demandTier: 'normal',
  });
  assert.equal(reg.remainingAllowance, 51);
  assert.equal(reg.options.DELIVERY.mandatoryCharges, 52);
  assert.equal(reg.options.DELIVERY.allInTotal, 201);
  assert.equal(reg.qualifies, false);
  assert.equal(reg.overBy, 1);
  assert.equal(reg.options.DROP.allInTotal, 163);
  assert.equal(reg.options.DROP.qualifies, true);
  assert.equal(reg.options.PICKUP.allInTotal, 162);
  assert.equal(reg.options.PICKUP.qualifies, true);
  assert.equal(reg.fallbackOptions.length, 2);
  assert.equal(reg.fallbackOptions[0].method, 'PICKUP'); // cheapest fallback first

  // Campus flow: Chicken Dum Biryani Mini Bucket ₹149
  const camp = buildThreeWayAllowance({
    itemPrice: 149,
    maxTotal: 200,
    activeMethod: 'DELIVERY',
    flow: 'campus',
    timeTier: 'off_peak',
    demandTier: 'normal',
  });
  assert.equal(camp.remainingAllowance, 51);
  assert.equal(camp.options.DELIVERY.allInTotal, 201);
  assert.equal(camp.options.DROP.allInTotal, 163);
  assert.equal(camp.options.PICKUP.allInTotal, 156);
  assert.equal(camp.fallbackOptions.length, 2);
});

test('Section 6.2 & 6.5 API: 3 fulfilment choices and overBudget fallback arrays on Regular & Campus Drop', async () => {
  // Campus Drop Individual Delivery under ₹200 excludes ₹149 Chicken Biryani and exposes it in overBudgetItems
  const ov = await api('/api/campus/overview?slotId=dinner-2030&fulfillment=DELIVERY&hostelId=hostel-a&timeTier=off_peak&demandTier=normal&maxTotal=200');
  assert.equal(ov.status, 200);
  const overBiryani = ov.data.overBudgetItems.find((i) => i.id === 'cd-chicken-bowl');
  assert.ok(overBiryani, 'Expected ₹149 Chicken Dum Biryani Mini Bucket in overBudgetItems');
  assert.equal(overBiryani.allowance.remainingAllowance, 51);
  assert.equal(overBiryani.allowance.overBy, 1);
  assert.ok(overBiryani.allowance.fallbackOptions.some((f) => f.method === 'PICKUP'));
  assert.ok(overBiryani.allowance.fallbackOptions.some((f) => f.method === 'DROP'));

  // Regular search returns ₹149 Peri-Peri Fries in overBudgetDishes for DELIVERY under ₹200, and in dishes for DROP
  const regDel = await api('/api/restaurants/search?q=fries&fulfillment=DELIVERY&timeTier=off_peak&demandTier=normal&maxTotal=200');
  assert.ok(regDel.data.overBudgetDishes.some((d) => d.price === 149));

  const regDrop = await api('/api/restaurants/search?q=fries&fulfillment=DROP&timeTier=off_peak&demandTier=normal&maxTotal=200');
  assert.ok(regDrop.data.dishes.some((d) => d.price === 149 && d.allInBreakdown.allInTotal === 163));

  // Regular DROP checkout succeeds without requiring a home address
  await api('/api/cart/items', {
    method: 'POST',
    body: {
      restaurantId: 'rest-smash-house',
      itemId: 'sh-5',
      quantity: 1,
      fulfillmentMethod: 'DROP',
      timeTier: 'off_peak',
      demandTier: 'normal',
    },
  });
  const dropOrder = await api('/api/orders', {
    method: 'POST',
    body: {
      fulfillmentMethod: 'DROP',
      timeTier: 'off_peak',
      demandTier: 'normal',
      paymentMethod: 'UPI',
    },
  });
  assert.equal(dropOrder.status, 201);
  assert.equal(dropOrder.data.order.fulfillmentMethod, 'DROP');
  assert.equal(dropOrder.data.order.bill.deliveryFee, 7);
});

test('Sections 6.3 & 6.4: Weekly/Monthly meal plans, skip cut-off guardrail, pause/resume, cancel refund, and live Provider Forecast aggregation', async () => {
  // Baseline forecast on Monday
  const fc0 = await api('/api/campus/forecast?day=MON');
  assert.equal(fc0.status, 200);
  const baseMonCommitted = fc0.data.totals.committedPlanPortions;
  assert.ok(baseMonCommitted > 0);

  // Plans catalog has curated options with defined rotation & safety policy
  const plansMeta = await api('/api/campus/plans');
  assert.equal(plansMeta.status, 200);
  assert.equal(plansMeta.data.catalog.length, 3);
  assert.ok(plansMeta.data.policy.safetyGuarantee.includes('operating window'));

  // Subscribe to Weekly Lunch+Dinner plan (MON, TUE, WED)
  const sub = await api('/api/campus/plans/subscribe', {
    method: 'POST',
    body: {
      planId: 'plan-annapurna',
      cadence: 'WEEKLY',
      slotType: 'BOTH',
      days: ['MON', 'TUE', 'WED'],
      fulfillmentMethod: 'DROP',
      hostelId: 'hostel-a',
      paymentMethod: 'UPI',
    },
  });
  assert.equal(sub.status, 201);
  const plan = sub.data.plan;
  assert.equal(plan.totalMeals, 6);
  assert.equal(plan.allInPerMeal, 90 + 7 + Math.round(90 * 0.05));
  assert.equal(plan.totalPaid, plan.allInPerMeal * 6);

  // Provider Forecast immediately adds +2 portions on MON (1 Lunch + 1 Dinner)
  const fc1 = await api('/api/campus/forecast?day=MON');
  assert.equal(fc1.data.totals.committedPlanPortions, baseMonCommitted + 2);

  // Skip past cut-off is rejected with 400 CUTOFF_PASSED
  const badSkip = await api(`/api/campus/plans/${plan.id}/skip`, {
    method: 'POST',
    body: { day: 'MON', slot: 'LUNCH', simulatePastCutoff: true },
  });
  assert.equal(badSkip.status, 400);
  assert.equal(badSkip.data.code, 'CUTOFF_PASSED');

  // Skip before cut-off refunds 1 meal and removes 1 portion from Provider Forecast!
  const goodSkip = await api(`/api/campus/plans/${plan.id}/skip`, {
    method: 'POST',
    body: { day: 'MON', slot: 'LUNCH', simulatePastCutoff: false },
  });
  assert.equal(goodSkip.status, 200);
  assert.equal(goodSkip.data.refundAmount, plan.allInPerMeal);

  const fc2 = await api('/api/campus/forecast?day=MON');
  assert.equal(fc2.data.totals.committedPlanPortions, baseMonCommitted + 1);
  assert.equal(fc2.data.totals.skippedMealsExcluded, 1);

  // Pause removes remaining Dinner portion from Monday forecast
  const paused = await api(`/api/campus/plans/${plan.id}/pause`, { method: 'POST' });
  assert.equal(paused.data.plan.status, 'PAUSED');
  const fc3 = await api('/api/campus/forecast?day=MON');
  assert.equal(fc3.data.totals.committedPlanPortions, baseMonCommitted);
  assert.equal(fc3.data.totals.pausedPlansExcluded, 1);

  // Resume restores portion
  const resumed = await api(`/api/campus/plans/${plan.id}/pause`, { method: 'POST' });
  assert.equal(resumed.data.plan.status, 'ACTIVE');

  // Cancel computes pro-rata refund for remaining 5 meals
  const cancelled = await api(`/api/campus/plans/${plan.id}/cancel`, { method: 'POST' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.cancelRefund, plan.allInPerMeal * 5);
  assert.equal(cancelled.data.plan.status, 'CANCELLED');

  // Monthly plan check (4 weeks × 5 days × 1 slot = 20 meals)
  const monthly = await api('/api/campus/plans/subscribe', {
    method: 'POST',
    body: {
      planId: 'plan-dakshin',
      cadence: 'MONTHLY',
      slotType: 'LUNCH',
      days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      fulfillmentMethod: 'PICKUP',
      hostelId: 'hostel-b',
      paymentMethod: 'UPI',
    },
  });
  assert.equal(monthly.status, 201);
  assert.equal(monthly.data.plan.totalMeals, 20);
  assert.equal(monthly.data.plan.dropFeePerMeal, 0);
});
