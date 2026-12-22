const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStorePath = path.join(os.tmpdir(), `swiggy-live-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.DATA_FILE = tmpStorePath;

const swiggy = require('../src/services/swiggyMcp');
const { resolveReturnTo } = require('../src/routes/swiggy.routes');
const app = require('../src/app');

let server;
let baseUrl;

test.before(async () => {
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

test('PKCE S256 creates valid unpadded base64url verifier and challenge', () => {
  const { codeVerifier, codeChallenge } = swiggy.generatePkce();
  assert.ok(codeVerifier.length >= 43);
  assert.ok(codeChallenge.length >= 43);
  assert.notEqual(codeVerifier, codeChallenge);
  assert.ok(!/[+/=]/.test(codeVerifier));
  assert.ok(!/[+/=]/.test(codeChallenge));
});

test('parseMcpResponseBody supports JSON and SSE event streams', () => {
  const jsonRes = swiggy.parseMcpResponseBody('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', 'application/json');
  assert.equal(jsonRes.result.ok, true);

  const sseRaw = 'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"get_addresses"}]}}\n\n';
  const sseRes = swiggy.parseMcpResponseBody(sseRaw, 'text/event-stream');
  assert.equal(sseRes.result.tools[0].name, 'get_addresses');
});

test('isSafeReadOnlyTool strictly blocks mutations and allows read-only calls', () => {
  assert.equal(swiggy.isSafeReadOnlyTool('get_addresses'), true);
  assert.equal(swiggy.isSafeReadOnlyTool('search_restaurants'), true);
  assert.equal(swiggy.isSafeReadOnlyTool('get_restaurant_menu'), true);
  assert.equal(swiggy.isSafeReadOnlyTool('track_food_order'), true);

  assert.equal(swiggy.isSafeReadOnlyTool('place_food_order'), false);
  assert.equal(swiggy.isSafeReadOnlyTool('update_food_cart'), false);
  assert.equal(swiggy.isSafeReadOnlyTool('apply_food_coupon'), false);
  assert.equal(swiggy.isSafeReadOnlyTool('clear_food_cart'), false);
  assert.equal(swiggy.isSafeReadOnlyTool('cancel_order'), false);
});

test('findTool & mapArgsToSchema map live schemas defensively', () => {
  const tools = [
    {
      name: 'search_restaurants',
      inputSchema: { properties: { address_id: { type: 'string' }, query: { type: 'string' } } },
    },
  ];
  const tool = swiggy.findTool(tools, ['search_restaurants']);
  assert.equal(tool.name, 'search_restaurants');
  const args = swiggy.mapArgsToSchema(tool, { addressId: 'a1', address_id: 'a1', query: 'dosa', extra: 'ignored' });
  assert.deepEqual(args, { address_id: 'a1', query: 'dosa' });
});

test('resolveReturnTo blocks open redirects and supports /campus-drop', () => {
  assert.equal(resolveReturnTo('https://evil.example.com'), 'http://localhost:5000/live');
  assert.equal(resolveReturnTo('http://localhost:5173'), 'http://localhost:5173/live');
  assert.equal(resolveReturnTo('http://localhost:5000', '/campus-drop'), 'http://localhost:5000/campus-drop');
  assert.equal(resolveReturnTo('http://localhost:5000', '/evil'), 'http://localhost:5000/live');
});

test('swiggyNormalizer parses live MCP restaurant & categorized menu shapes cleanly', () => {
  const { normalizeMenuPayload, normalizeRestaurantsPayload } = require('../src/utils/swiggyNormalizer');

  const menuRes = normalizeMenuPayload({
    data: {
      restaurant: { id: '815277', name: 'Meghana Foods' },
      categories: [
        {
          name: 'Recommended',
          items: [
            { id: 'm1', name: 'Boneless Chicken Biryani', price: 32500, isVeg: 0, description: 'Signature biryani' },
            { id: 'm2', name: 'Paneer Biryani', price_in_rupees: 280, veg: true },
          ],
        },
      ],
      totalCategories: 5,
      page: 1,
      pageSize: 100,
      hasMore: true,
    },
  });

  assert.equal(menuRes.categories.length, 1);
  assert.equal(menuRes.totalItems, 2);
  assert.equal(menuRes.items[0].price, 325);
  assert.equal(menuRes.items[0].veg, false);
  assert.equal(menuRes.items[1].price, 280);
  assert.equal(menuRes.items[1].veg, true);
  assert.equal(menuRes.hasMore, true);

  const restRes = normalizeRestaurantsPayload({
    data: {
      restaurants: [
        { info: { id: '10787', name: 'MTR', avgRating: 4.5, cuisines: ['South Indian'] } },
      ],
    },
  });
  assert.equal(restRes.length, 1);
  assert.equal(restRes[0].name, 'MTR');
});

test('callToolCached deduplicates concurrent calls and serves cached results', async () => {
  const session = {};
  let calls = 0;
  const executor = async (_s, name, args) => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { name, args, calls };
  };

  // Concurrent calls share 1 upstream execution
  const [a, b] = await Promise.all([
    swiggy.callToolCached(session, 'get_addresses', {}, { ttlMs: 60_000, executor }),
    swiggy.callToolCached(session, 'get_addresses', {}, { ttlMs: 60_000, executor }),
  ]);
  assert.equal(calls, 1);
  assert.equal(a.calls, 1);
  assert.equal(b.calls, 1);

  // Subsequent call within TTL uses cache
  const c = await swiggy.callToolCached(session, 'get_addresses', {}, { ttlMs: 60_000, executor });
  assert.equal(calls, 1);
  assert.equal(c.calls, 1);

  // fresh=true bypasses cache
  const d = await swiggy.callToolCached(session, 'get_addresses', {}, { ttlMs: 60_000, fresh: true, executor });
  assert.equal(calls, 2);
  assert.equal(d.calls, 2);
});

test('optional live Swiggy endpoints stay cleanly disconnected by default and never block zero-auth routes', async () => {
  // Regular zero-auth Swiggy home API still works 100% unauthenticated
  const rests = await fetch(`${baseUrl}/api/restaurants`).then((r) => r.json());
  assert.equal(rests.restaurants.length, 12);

  // Live MCP reports disconnected cleanly
  const status = await fetch(`${baseUrl}/api/swiggy/status`).then((r) => r.json());
  assert.equal(status.connected, false);
  assert.equal(status.serverUrl, 'https://mcp.swiggy.com/food');

  // Guarded live endpoints return 401 SWIGGY_NOT_CONNECTED
  for (const ep of ['/api/swiggy/addresses', '/api/swiggy/restaurants?query=biryani', '/api/swiggy/menu?restaurantId=123']) {
    const r = await fetch(`${baseUrl}${ep}`);
    assert.equal(r.status, 401);
    const data = await r.json();
    assert.equal(data.code, 'SWIGGY_NOT_CONNECTED');
  }
});
