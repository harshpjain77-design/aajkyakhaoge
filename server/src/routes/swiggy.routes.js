const express = require('express');
const { z } = require('zod');
const { port, corsOrigins } = require('../config/env');
const swiggy = require('../services/swiggyMcp');
const {
  normalizeAddressesPayload,
  normalizeMenuPayload,
  normalizeRestaurantsPayload,
} = require('../utils/swiggyNormalizer');

const router = express.Router();
const COOKIE_NAME = 'swiggy_live_sid';

function parseCookies(header) {
  const map = {};
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    map[key] = decodeURIComponent(val);
  }
  return map;
}

function getSessionFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  const sid = cookies[COOKIE_NAME];
  return { sid, session: swiggy.getSession(sid) };
}

function requireSwiggySession(req, res, next) {
  const { sid, session } = getSessionFromReq(req);
  if (!session) {
    return res.status(401).json({
      code: 'SWIGGY_NOT_CONNECTED',
      error: 'Connect Live Swiggy first to pull real nearby restaurants and menus.',
    });
  }
  req.swiggySessionId = sid;
  req.swiggySession = session;
  return next();
}

function resolveReturnTo(rawOrigin, rawPath = '/live') {
  const safePath = ['/campus-drop', '/ghar-ka-khana', '/campus-picks'].includes(rawPath) ? rawPath : '/live';
  const fallback = `http://localhost:${port}${safePath}`;
  if (!rawOrigin) return fallback;
  try {
    const parsed = new URL(rawOrigin);
    if (
      parsed.origin === `http://localhost:${port}` ||
      parsed.origin === `http://127.0.0.1:${port}` ||
      corsOrigins.includes(parsed.origin)
    ) {
      return `${parsed.origin}${safePath}`;
    }
  } catch {
    // Reject invalid origins safely
  }
  return fallback;
}

function getRedirectUri(req) {
  if (process.env.SWIGGY_REDIRECT_URI) return process.env.SWIGGY_REDIRECT_URI;
  const host = req?.headers?.host || `localhost:${port}`;
  const proto = req?.headers?.['x-forwarded-proto'] || 'http';
  return `${proto}://${host}/api/swiggy/callback`;
}

router.get('/status', async (req, res) => {
  const { sid, session } = getSessionFromReq(req);
  if (!session) {
    return res.json({
      connected: false,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(req),
      tools: [],
    });
  }
  try {
    const tools = await swiggy.ensureInitializedAndTools(session);
    return res.json({
      connected: true,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(req),
      toolsCount: tools.length,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description || '',
        readOnly: swiggy.isSafeReadOnlyTool(t.name),
      })),
    });
  } catch (err) {
    console.error(`[swiggy/status] sid=${sid ? 'present' : 'none'} err=${err.status || 500} ${err.message}`);
    // Keep connected=true on 429 rate-limit so user isn't forced back through OTP!
    if (err.status === 429) {
      return res.json({
        connected: true,
        rateLimited: true,
        serverUrl: swiggy.SWIGGY_FOOD_URL,
        redirectUri: getRedirectUri(req),
        error: err.message,
        tools: [],
      });
    }
    return res.json({
      connected: false,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(req),
      error: err.message,
      tools: [],
    });
  }
});

router.get('/connect', async (req, res, next) => {
  try {
    const returnTo = resolveReturnTo(req.query.returnOrigin || req.headers.origin, req.query.returnPath);
    const redirectUri = getRedirectUri(req);
    console.log(`[swiggy/connect] redirectUri=${redirectUri} returnTo=${returnTo}`);
    const authUrl = await swiggy.buildAuthorizationUrl({ redirectUri, returnTo });
    if (req.query.mode === 'json') {
      return res.json({ authUrl, redirectUri, returnTo });
    }
    return res.redirect(authUrl);
  } catch (err) {
    console.error(`[swiggy/connect] error=${err.message}`);
    return next(err);
  }
});

router.get('/callback', async (req, res) => {
  const { code, state, error, error_description: desc } = req.query;
  const fallbackBase = `http://localhost:${port}/live`;

  if (error) {
    console.error(`[swiggy/callback] oauth error=${error} desc=${desc || ''}`);
    return res.redirect(`${fallbackBase}?swiggy=error&message=${encodeURIComponent(desc || error)}`);
  }
  if (!code || !state) {
    console.error('[swiggy/callback] missing code or state');
    return res.redirect(`${fallbackBase}?swiggy=error&message=${encodeURIComponent('Missing authorization code.')}`);
  }

  try {
    const { sessionId, returnTo } = await swiggy.exchangeCodeForSession({
      code: String(code),
      state: String(state),
    });
    console.log(`[swiggy/callback] success -> redirecting to ${returnTo}`);
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
    );
    return res.redirect(`${returnTo}?swiggy=connected`);
  } catch (err) {
    console.error(`[swiggy/callback] exchange error=${err.message}`);
    return res.redirect(`${fallbackBase}?swiggy=error&message=${encodeURIComponent(err.message)}`);
  }
});

router.post('/disconnect', (req, res) => {
  const { sid } = getSessionFromReq(req);
  swiggy.deleteSession(sid);
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ connected: false });
});

router.get('/tools', requireSwiggySession, async (req, res, next) => {
  try {
    const tools = await swiggy.ensureInitializedAndTools(req.swiggySession);
    res.json({
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description || '',
        inputSchema: t.inputSchema || {},
        readOnly: swiggy.isSafeReadOnlyTool(t.name),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/addresses', requireSwiggySession, async (req, res, next) => {
  try {
    const tools = await swiggy.ensureInitializedAndTools(req.swiggySession);
    const tool = swiggy.findTool(tools, ['get_addresses'], /address/i);
    if (!tool) {
      return res.status(404).json({ error: 'No address tool found on Swiggy MCP server.' });
    }
    const fresh = req.query.fresh === '1';
    const result = await swiggy.callToolCached(req.swiggySession, tool.name, {}, { ttlMs: 300_000, fresh });
    const addresses = normalizeAddressesPayload(result);
    console.log(`[swiggy/addresses] tool=${tool.name} parsed=${addresses.length} dataKeys=${result.data && typeof result.data === 'object' ? Object.keys(result.data).join(',') : 'none'}`);
    return res.json({ toolUsed: tool.name, addresses, ...result });
  } catch (err) {
    return next(err);
  }
});

function buildTypedArgs(tool, candidates) {
  const props = tool?.inputSchema?.properties || {};
  const args = {};
  for (const [key, rawVal] of Object.entries(candidates)) {
    if (rawVal === undefined || rawVal === null || rawVal === '') continue;
    if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
    const expectedType = props[key]?.type;
    if ((expectedType === 'integer' || expectedType === 'number') && typeof rawVal === 'string') {
      const n = Number(rawVal);
      args[key] = Number.isNaN(n) ? rawVal : n;
    } else if (expectedType === 'string' && typeof rawVal !== 'string') {
      args[key] = String(rawVal);
    } else {
      args[key] = rawVal;
    }
  }
  return args;
}

router.get('/restaurants', requireSwiggySession, async (req, res, next) => {
  try {
    const addressId = String(req.query.addressId || '').trim();
    const query = String(req.query.query || '').trim();
    const tools = await swiggy.ensureInitializedAndTools(req.swiggySession);
    const tool = swiggy.findTool(
      tools,
      ['search_restaurants', 'get_restaurants', 'list_restaurants'],
      /search.*restaurant|get.*restaurant/i
    );
    if (!tool) {
      return res.status(404).json({
        error: `No restaurant search tool found. Available tools: ${tools.map((t) => t.name).join(', ')}`,
      });
    }

    const schemaProps = tool.inputSchema?.properties || {};
    const effectiveQuery = query || 'restaurant';
    const args = buildTypedArgs(tool, {
      addressId,
      address_id: addressId,
      query: effectiveQuery,
      searchQuery: effectiveQuery,
      search_query: effectiveQuery,
      q: effectiveQuery,
      keyword: effectiveQuery,
      pageSize: 50,
      page_size: 50,
      limit: 50,
    });

    const requiredFields = tool.inputSchema?.required || [];
    const missingRequired = requiredFields.filter((f) => !(f in args) || args[f] === '');
    if (missingRequired.length > 0) {
      return res.status(400).json({
        code: 'MISSING_REQUIRED_ARGS',
        error: `Swiggy MCP tool "${tool.name}" requires: ${missingRequired.join(', ')}. Please pick or enter your saved Swiggy address ID first.`,
        toolUsed: tool.name,
        requiredFields,
        schemaProps: Object.keys(schemaProps),
      });
    }

    const fresh = req.query.fresh === '1';
    const result = await swiggy.callToolCached(req.swiggySession, tool.name, args, { ttlMs: 180_000, fresh });
    const normalizedRestaurants = normalizeRestaurantsPayload(result);
    return res.json({
      toolUsed: tool.name,
      argsUsed: args,
      schemaProps: Object.keys(schemaProps),
      restaurants: normalizedRestaurants,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/menu', requireSwiggySession, async (req, res, next) => {
  try {
    const restaurantId = String(req.query.restaurantId || '').trim();
    const restaurantName = String(req.query.restaurantName || '').trim();
    const addressId = String(req.query.addressId || '').trim();
    const query = String(req.query.query || '').trim();
    const page = Number(req.query.page || 1);
    if (!restaurantId) {
      return res.status(400).json({ error: 'restaurantId is required.' });
    }
    const tools = await swiggy.ensureInitializedAndTools(req.swiggySession);
    const menuTool = swiggy.findTool(
      tools,
      ['get_restaurant_menu', 'get_menu', 'search_menu'],
      /restaurant.*menu|get.*menu/i
    );
    if (!menuTool) {
      return res.status(404).json({
        error: `No menu tool found. Available tools: ${tools.map((t) => t.name).join(', ')}`,
      });
    }

    const schemaProps = menuTool.inputSchema?.properties || {};
    const args = buildTypedArgs(menuTool, {
      restaurantId,
      restaurant_id: restaurantId,
      menuId: restaurantId,
      menu_id: restaurantId,
      resId: restaurantId,
      res_id: restaurantId,
      restId: restaurantId,
      id: restaurantId,
      addressId,
      address_id: addressId,
      query,
      searchQuery: query,
      page: page > 1 ? page : undefined,
      pageSize: 100,
      page_size: 100,
      limit: 100,
    });

    const fresh = req.query.fresh === '1';
    const result = await swiggy.callToolCached(req.swiggySession, menuTool.name, args, { ttlMs: 300_000, fresh });
    const normalized = normalizeMenuPayload(result);

    // Log safe structural summary (no tokens or PII) to diagnose any field drift instantly
    const firstCat = result.data?.categories?.[0];
    const firstItem =
      firstCat?.items?.[0] || firstCat?.dishes?.[0] || firstCat?.itemCards?.[0] || null;
    console.log(
      `[swiggy/menu] rest=${restaurantId} parsedCats=${normalized.categories.length} parsedItems=${normalized.totalItems} hasMore=${normalized.hasMore} catKeys=${
        firstCat && typeof firstCat === 'object' ? Object.keys(firstCat).join(',') : 'none'
      } itemKeys=${firstItem && typeof firstItem === 'object' ? Object.keys(firstItem).join(',') : 'none'}`
    );

    return res.json({
      toolUsed: menuTool.name,
      argsUsed: args,
      schemaProps: Object.keys(schemaProps),
      restaurantName,
      menu: normalized,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

const callSchema = z.object({
  toolName: z.string().min(1),
  args: z.record(z.any()).optional().default({}),
});

router.post('/call', requireSwiggySession, async (req, res, next) => {
  try {
    const parsed = callSchema.parse(req.body);
    if (!swiggy.isSafeReadOnlyTool(parsed.toolName)) {
      return res.status(403).json({
        error: `Tool "${parsed.toolName}" is blocked in read-only mode so no real orders or cart mutations happen accidentally.`,
      });
    }
    const result = await swiggy.callTool(req.swiggySession, parsed.toolName, parsed.args);
    return res.json({ toolUsed: parsed.toolName, ...result });
  } catch (err) {
    return next(err);
  }
});

module.exports = {
  router,
  resolveReturnTo,
  getSessionFromReq,
};
