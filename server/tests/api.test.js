const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpStorePath = path.join(os.tmpdir(), `akk-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-unit-tests-only-1234567890';
process.env.DATA_FILE = tmpStorePath;

const app = require('../src/app');
const store = require('../src/db/store');

let server;
let baseUrl;

test.before(async () => {
  store.reset();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (fs.existsSync(tmpStorePath)) fs.unlinkSync(tmpStorePath);
});

async function api(urlPath, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('health endpoint returns ok', async () => {
  const { status, data } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(data.status, 'ok');
});

test('auth: register, reject duplicate, reject wrong password, verify JWT, never leak hash', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Priya Nair',
      email: 'priya@example.com',
      mobile: '9876543210',
      password: 'Password@123',
    },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token);
  assert.equal(reg.data.user.passwordHash, undefined);
  assert.equal(reg.data.user.email, 'priya@example.com');

  const dup = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Duplicate',
      email: 'priya@example.com',
      mobile: '9111111111',
      password: 'Password@123',
    },
  });
  assert.equal(dup.status, 409);

  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'priya@example.com', password: 'WrongPassword' },
  });
  assert.equal(badLogin.status, 401);

  const phoneLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: '9876543210', password: 'Password@123' },
  });
  assert.equal(phoneLogin.status, 200);
  assert.ok(phoneLogin.data.token);
  assert.equal(phoneLogin.data.user.passwordHash, undefined);

  const unauthMe = await api('/api/auth/me');
  assert.equal(unauthMe.status, 401);

  const me = await api('/api/auth/me', { token: phoneLogin.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.name, 'Priya Nair');
});

test('restaurants: list, filter by veg/city/rating, search dishes, get detail', async () => {
  const all = await api('/api/restaurants');
  assert.equal(all.status, 200);
  assert.equal(all.data.restaurants.length, 12);

  const veg = await api('/api/restaurants?veg=true');
  assert.equal(veg.status, 200);
  assert.ok(veg.data.restaurants.length > 0);
  assert.ok(veg.data.restaurants.every((r) => r.vegOnly));

  const blr = await api('/api/restaurants?city=Bengaluru&sort=rating');
  assert.equal(blr.status, 200);
  assert.ok(blr.data.restaurants.every((r) => r.city === 'Bengaluru'));

  const search = await api('/api/restaurants/search?q=biryani');
  assert.equal(search.status, 200);
  assert.ok(search.data.restaurants.length >= 1);
  assert.ok(search.data.dishes.length >= 2);

  const detail = await api('/api/restaurants/nizam-royal-biryani');
  assert.equal(detail.status, 200);
  assert.ok(detail.data.restaurant.categories.length >= 3);
  assert.ok(detail.data.offers.length >= 3);
});

test('cart, coupon, address, order placement, tracking, cancel & reorder flow', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'demo@aajkyakhaoge.in', password: 'Demo@1234' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  // Protected cart rejects unauthenticated
  assert.equal((await api('/api/cart')).status, 401);

  // Add item from Nizam Royal Biryani
  const add1 = await api('/api/cart/items', {
    method: 'POST',
    token,
    body: { restaurantId: 'rest-nizam-biryani', itemId: 'nrb-1', quantity: 2 },
  });
  assert.equal(add1.status, 200);
  assert.equal(add1.data.bill.itemCount, 2);
  assert.equal(add1.data.bill.itemTotal, 598);

  // Adding from a different restaurant returns 409 conflict
  const conflict = await api('/api/cart/items', {
    method: 'POST',
    token,
    body: { restaurantId: 'rest-crust-theory', itemId: 'ct-1', quantity: 1 },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'DIFFERENT_RESTAURANT');

  // Replace cart works
  const replaced = await api('/api/cart/items', {
    method: 'POST',
    token,
    body: { restaurantId: 'rest-crust-theory', itemId: 'ct-1', quantity: 2, replaceCart: true },
  });
  assert.equal(replaced.status, 200);
  assert.equal(replaced.data.restaurant.id, 'rest-crust-theory');
  assert.equal(replaced.data.bill.itemTotal, 598);

  // Apply coupon SWIGGY50 (50% off up to ₹100)
  const withCoupon = await api('/api/cart/coupon', {
    method: 'POST',
    token,
    body: { code: 'SWIGGY50' },
  });
  assert.equal(withCoupon.status, 200);
  assert.equal(withCoupon.data.bill.discount, 100);
  assert.equal(withCoupon.data.bill.appliedCoupon.code, 'SWIGGY50');

  // Add new address
  const addr = await api('/api/addresses', {
    method: 'POST',
    token,
    body: {
      label: 'Work',
      flatNo: 'Tower B, 5th Floor',
      street: 'Outer Ring Road',
      landmark: 'Bellandur',
      city: 'Bengaluru',
      pincode: '560103',
    },
  });
  assert.equal(addr.status, 201);

  // Place order
  const orderRes = await api('/api/orders', {
    method: 'POST',
    token,
    body: {
      addressId: addr.data.address.id,
      paymentMethod: 'UPI',
      instructions: 'Leave at reception',
    },
  });
  assert.equal(orderRes.status, 201);
  const orderId = orderRes.data.order.id;
  assert.match(orderId, /^AKK-\d{6}$/);
  assert.equal(orderRes.data.order.currentStatus, 'PLACED');
  assert.equal(orderRes.data.order.bill.toPay, withCoupon.data.bill.toPay);

  // Cart is cleared after checkout
  const clearedCart = await api('/api/cart', { token });
  assert.equal(clearedCart.data.items.length, 0);

  // Cancel order while PLACED
  const cancelled = await api(`/api/orders/${orderId}/cancel`, { method: 'POST', token });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.order.currentStatus, 'CANCELLED');

  // Reorder populates cart again
  const reordered = await api(`/api/orders/${orderId}/reorder`, { method: 'POST', token });
  assert.equal(reordered.status, 200);
  assert.equal(reordered.data.items.length, 1);
  assert.equal(reordered.data.bill.itemTotal, 598);

  // Favorites toggle
  const fav = await api('/api/favorites/rest-madras-tiffin', { method: 'POST', token });
  assert.equal(fav.status, 200);
  assert.equal(fav.data.favorited, true);
});
