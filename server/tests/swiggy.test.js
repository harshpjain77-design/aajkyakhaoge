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

test('resolveReturnTo blocks open redirects to untrusted origins', () => {
  assert.equal(resolveReturnTo('https://evil.example.com'), 'http://localhost:5000/live');
  assert.equal(resolveReturnTo('http://localhost:5173'), 'http://localhost:5173/live');
  assert.equal(resolveReturnTo('http://localhost:5000'), 'http://localhost:5000/live');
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
