const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStorePath = path.join(os.tmpdir(), `swiggy-allin-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.DATA_FILE = tmpStorePath;

const app = require('../src/app');
const store = require('../src/db/store');

let server;
let baseUrl;
const GUEST = 'guest-allin-qa';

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

test('regular restaurants & search strictly filter by actual all-in checkout total for Delivery vs Pickup', async () => {
  // Under ₹150 off-peak normal delivery
  const del150 = await api('/api/restaurants?maxTotal=150&fulfillment=DELIVERY&timeTier=off_peak&demandTier=normal');
  assert.equal(del150.status, 200);
  assert.ok(del150.data.restaurants.length > 0);
  for (const r of del150.data.restaurants) {
    assert.ok(r.allInSummary.minAllIn <= 150, `Expected minAllIn <= 150, got ${r.allInSummary.minAllIn}`);
    assert.ok(r.allInSummary.matchingCount >= 1);
  }

  // Self-Pickup removes ₹39 delivery fee, unlocking at least as many (actually more) restaurants/dishes
  const pick150 = await api('/api/restaurants?maxTotal=150&fulfillment=PICKUP&timeTier=peak&demandTier=surge');
  assert.equal(pick150.status, 200);
  assert.ok(pick150.data.restaurants.length >= del150.data.restaurants.length);
  for (const r of pick150.data.restaurants) {
    assert.equal(r.allInSummary.pricingFactors.timeFee, 0);
    assert.equal(r.allInSummary.pricingFactors.demandFee, 0);
    assert.equal(r.allInSummary.pricingFactors.baseDeliveryFee, 0);
    assert.ok(r.allInSummary.minAllIn <= 150);
  }

  // Peak + Surge delivery raises mandatory charges and shrinks matching dishes
  const searchCalm = await api('/api/restaurants/search?q=dosa&maxTotal=175&fulfillment=DELIVERY&timeTier=off_peak&demandTier=normal');
  const searchSurge = await api('/api/restaurants/search?q=dosa&maxTotal=175&fulfillment=DELIVERY&timeTier=peak&demandTier=surge');
  assert.ok(searchCalm.data.dishes.length >= searchSurge.data.dishes.length);
  for (const d of searchCalm.data.dishes) {
    assert.ok(d.allInBreakdown.allInTotal <= 175);
  }
  for (const d of searchSurge.data.dishes) {
    assert.ok(d.allInBreakdown.allInTotal <= 175);
    assert.equal(d.allInBreakdown.timeFee, 10);
    assert.equal(d.allInBreakdown.demandFee, 22);
  }

  // Restaurant detail menu strictly filters dishes and exposes pickupMatchingCount
  const detail = await api('/api/restaurants/madras-tiffin-express?maxTotal=150&fulfillment=DELIVERY&timeTier=off_peak&demandTier=normal');
  assert.equal(detail.status, 200);
  for (const cat of detail.data.restaurant.categories) {
    for (const item of cat.items) {
      assert.ok(item.allInBreakdown.allInTotal <= 150);
    }
  }
  assert.ok(detail.data.restaurant.pickupMatchingCount >= detail.data.restaurant.filteredMenuCount);
});

test('regular checkout detects price changes from address, time & demand and guards stale payment with 409 PRICE_CHANGED', async () => {
  // Add an outer-area address in Bengaluru (Whitefield -> +₹10) and confirm default Indiranagar address
  const addrs = await api('/api/addresses');
  const homeAddr = addrs.data.addresses[0];

  const outerRes = await api('/api/addresses', {
    method: 'POST',
    body: {
      label: 'Work',
      flatNo: 'Tower 4',
      street: 'ITPL Main Road, Whitefield',
      landmark: '',
      city: 'Bengaluru',
      pincode: '560066',
    },
  });
  const outerAddr = outerRes.data.address;

  // Add item from Crust Theory (Indiranagar)
  const add = await api('/api/cart/items', {
    method: 'POST',
    body: {
      restaurantId: 'rest-crust-theory',
      itemId: 'ct-1',
      quantity: 1,
      fulfillmentMethod: 'DELIVERY',
      timeTier: 'off_peak',
      demandTier: 'normal',
    },
  });
  assert.equal(add.status, 200);
  const baseToPay = add.data.bill.toPay;

  // Same neighborhood address -> ₹0 distance fee (no increase)
  const sameCtx = await api('/api/cart/context', {
    method: 'PATCH',
    body: { addressId: homeAddr.id, timeTier: 'off_peak', demandTier: 'normal', maxAllIn: 360 },
  });
  assert.equal(sameCtx.data.bill.distanceFee, 0);
  assert.equal(sameCtx.data.bill.toPay, baseToPay);

  // Switch to outer address (Whitefield +₹10) + peak (+₹10) + surge (+₹22) = +₹42
  const changed = await api('/api/cart/context', {
    method: 'PATCH',
    body: { addressId: outerAddr.id, timeTier: 'peak', demandTier: 'surge', maxAllIn: 360 },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.bill.distanceFee, 10);
  assert.equal(changed.data.bill.timeFee, 10);
  assert.equal(changed.data.bill.demandFee, 22);
  assert.equal(changed.data.bill.toPay, baseToPay + 42);
  assert.ok(changed.data.priceChange);
  assert.equal(changed.data.priceChange.increased, true);
  assert.equal(changed.data.priceChange.delta, 42);
  assert.equal(changed.data.priceChange.exceedsLimit, true);
  assert.ok(changed.data.priceChange.reasons.length >= 3);

  // Stale expectedToPay without confirmation is rejected with 409 PRICE_CHANGED
  const rejected = await api('/api/orders', {
    method: 'POST',
    body: {
      addressId: outerAddr.id,
      fulfillmentMethod: 'DELIVERY',
      timeTier: 'peak',
      demandTier: 'surge',
      expectedToPay: baseToPay,
      priceChangeConfirmed: false,
      paymentMethod: 'UPI',
    },
  });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.data.code, 'PRICE_CHANGED');

  // Confirming updated total allows checkout to succeed
  const confirmed = await api('/api/orders', {
    method: 'POST',
    body: {
      addressId: outerAddr.id,
      fulfillmentMethod: 'DELIVERY',
      timeTier: 'peak',
      demandTier: 'surge',
      expectedToPay: baseToPay,
      priceChangeConfirmed: true,
      paymentMethod: 'UPI',
    },
  });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.data.order.bill.toPay, baseToPay + 42);

  // Self-Pickup order succeeds with ₹0 delivery/distance/time/demand even under peak + surge and no addressId
  await api('/api/cart/items', {
    method: 'POST',
    body: {
      restaurantId: 'rest-crust-theory',
      itemId: 'ct-1',
      quantity: 1,
      fulfillmentMethod: 'PICKUP',
      timeTier: 'peak',
      demandTier: 'surge',
    },
  });
  const pickupOrder = await api('/api/orders', {
    method: 'POST',
    body: {
      fulfillmentMethod: 'PICKUP',
      timeTier: 'peak',
      demandTier: 'surge',
      paymentMethod: 'UPI',
    },
  });
  assert.equal(pickupOrder.status, 201);
  assert.equal(pickupOrder.data.order.fulfillmentMethod, 'PICKUP');
  assert.equal(pickupOrder.data.order.bill.deliveryFee, 0);
  assert.equal(pickupOrder.data.order.bill.distanceFee, 0);
  assert.equal(pickupOrder.data.order.bill.timeFee, 0);
  assert.equal(pickupOrder.data.order.bill.demandFee, 0);
});

test('Campus Drop all-in filter & Budget Buddy respond to fulfilment, hostel cluster, time, and demand', async () => {
  // Overview under North Cluster off-peak vs South Cluster (+₹5) peak (+₹5) surge (+₹12)
  const calm = await api('/api/campus/overview?slotId=dinner-2030&fulfillment=DROP&hostelId=hostel-a&timeTier=off_peak&demandTier=normal&maxTotal=150');
  const surge = await api('/api/campus/overview?slotId=dinner-2030&fulfillment=DROP&hostelId=pg-c&timeTier=peak&demandTier=surge&maxTotal=150');
  const pickup = await api('/api/campus/overview?slotId=dinner-2030&fulfillment=PICKUP&hostelId=pg-c&timeTier=peak&demandTier=surge&maxTotal=150');

  assert.ok(calm.data.totalMatchingItems >= surge.data.totalMatchingItems);
  assert.ok(pickup.data.totalMatchingItems >= surge.data.totalMatchingItems);
  assert.equal(surge.data.pricingMeta.distanceFee, 5);
  assert.equal(surge.data.pricingMeta.timeFee, 5);
  assert.equal(surge.data.pricingMeta.demandFee, 12);
  assert.equal(pickup.data.pricingMeta.feeTotal ?? pickup.data.pricingMeta.studentFee, 0);

  // Budget Buddy respects surge fees strictly
  const buddy = await api('/api/campus/budget-buddy', {
    method: 'POST',
    body: {
      query: 'Veg, under ₹150',
      slotId: 'dinner-2030',
      fulfillmentMethod: 'DROP',
      hostelId: 'pg-c',
      timeTier: 'peak',
      demandTier: 'surge',
      budget: 150,
    },
  });
  assert.equal(buddy.status, 200);
  for (const s of buddy.data.suggestions) {
    assert.ok(s.priceBreakdown.allInTotal <= 150);
    assert.equal(s.priceBreakdown.distanceFee, 5);
    assert.equal(s.priceBreakdown.timeFee, 5);
    assert.equal(s.priceBreakdown.demandFee, 12);
  }

  // Cart context change triggers priceChange diff & stale expectedToPay returns 409
  await api('/api/campus/cart/items', {
    method: 'POST',
    body: {
      slotId: 'dinner-2030',
      hostelId: 'hostel-a',
      fulfillmentMethod: 'DROP',
      timeTier: 'off_peak',
      demandTier: 'normal',
      itemId: 'cd-rajma-bowl',
      quantity: 1,
    },
  });
  const baseCart = await api('/api/campus/cart?slotId=dinner-2030');
  const before = baseCart.data.bill.toPay;

  const shift = await api('/api/campus/cart/context', {
    method: 'PATCH',
    body: {
      slotId: 'dinner-2030',
      hostelId: 'pg-c',
      timeTier: 'peak',
      demandTier: 'surge',
      maxAllIn: 140,
    },
  });
  assert.equal(shift.status, 200);
  assert.equal(shift.data.priceChange.delta, 22);
  assert.equal(shift.data.priceChange.exceedsLimit, true);

  const staleOrder = await api('/api/campus/orders', {
    method: 'POST',
    body: {
      slotId: 'dinner-2030',
      hostelId: 'pg-c',
      fulfillmentMethod: 'DROP',
      timeTier: 'peak',
      demandTier: 'surge',
      expectedToPay: before,
      priceChangeConfirmed: false,
      paymentMethod: 'UPI',
    },
  });
  assert.equal(staleOrder.status, 409);
  assert.equal(staleOrder.data.code, 'PRICE_CHANGED');

  const okOrder = await api('/api/campus/orders', {
    method: 'POST',
    body: {
      slotId: 'dinner-2030',
      hostelId: 'pg-c',
      fulfillmentMethod: 'DROP',
      timeTier: 'peak',
      demandTier: 'surge',
      expectedToPay: before,
      priceChangeConfirmed: true,
      paymentMethod: 'UPI',
    },
  });
  assert.equal(okOrder.status, 201);
  assert.equal(okOrder.data.order.bill.toPay, before + 22);
});
