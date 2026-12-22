const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStorePath = path.join(os.tmpdir(), `akk-swiggy-test-${Date.now()}.json`);
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'swiggy-test-secret-0123456789abcdef';
process.env.DATA_FILE = tmpStorePath;

const swiggy = require('../src/services/swiggyMcp');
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

test('PKCE generator creates valid S256 verifier and challenge', () => {
  const { codeVerifier, codeChallenge } = swiggy.generatePkce();
  assert.ok(codeVerifier.length >= 43);
  assert.ok(codeChallenge.length >= 43);
  assert.notEqual(codeVerifier, codeChallenge);
  assert.ok(!/[+/=]/.test(codeVerifier));
  assert.ok(!/[+/=]/.test(codeChallenge));
});

test('parseMcpResponseBody handles plain JSON and SSE event streams', () => {
  const jsonRes = swiggy.parseMcpResponseBody('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', 'application/json');
  assert.equal(jsonRes.result.ok, true);

  const sseRaw = 'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"get_addresses"}]}}\n\n';
  const sseRes = swiggy.parseMcpResponseBody(sseRaw, 'text/event-stream');
  assert.equal(sseRes.result.tools[0].name, 'get_addresses');
});

test('isSafeReadOnlyTool allows reads and blocks order/cart mutations', () => {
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

test('/api/swiggy endpoints report disconnected and guard live routes cleanly', async () => {
  const status = await fetch(`${baseUrl}/api/swiggy/status`).then((r) => r.json());
  assert.equal(status.connected, false);
  assert.equal(status.serverUrl, 'https://mcp.swiggy.com/food');

  const restRes = await fetch(`${baseUrl}/api/swiggy/restaurants?query=biryani`);
  assert.equal(restRes.status, 401);
  const restData = await restRes.json();
  assert.equal(restData.code, 'SWIGGY_NOT_CONNECTED');

  const blocked = await fetch(`${baseUrl}/api/swiggy/call`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ toolName: 'place_food_order', args: {} }),
  });
  assert.equal(blocked.status, 401);
});
