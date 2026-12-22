const express = require('express');
const { z } = require('zod');
const { port, corsOrigins } = require('../config/env');
const swiggy = require('../services/swiggyMcp');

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

function resolveReturnTo(rawOrigin) {
  const fallback = `http://localhost:${port}/live`;
  if (!rawOrigin) return fallback;
  try {
    const parsed = new URL(rawOrigin);
    if (
      parsed.origin === `http://localhost:${port}` ||
      parsed.origin === `http://127.0.0.1:${port}` ||
      corsOrigins.includes(parsed.origin)
    ) {
      return `${parsed.origin}/live`;
    }
  } catch {
    // Reject invalid origins safely
  }
  return fallback;
}

function getRedirectUri() {
  return process.env.SWIGGY_REDIRECT_URI || `http://localhost:${port}/api/swiggy/callback`;
}

router.get('/status', async (req, res) => {
  const { session } = getSessionFromReq(req);
  if (!session) {
    return res.json({
      connected: false,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(),
      tools: [],
    });
  }
  try {
    const tools = await swiggy.ensureInitializedAndTools(session);
    return res.json({
      connected: true,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(),
      toolsCount: tools.length,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description || '',
        readOnly: swiggy.isSafeReadOnlyTool(t.name),
      })),
    });
  } catch (err) {
    return res.json({
      connected: false,
      serverUrl: swiggy.SWIGGY_FOOD_URL,
      redirectUri: getRedirectUri(),
      error: err.message,
      tools: [],
    });
  }
});

router.get('/connect', async (req, res, next) => {
  try {
    const returnTo = resolveReturnTo(req.query.returnOrigin || req.headers.origin);
    const redirectUri = getRedirectUri();
    const authUrl = await swiggy.buildAuthorizationUrl({ redirectUri, returnTo });
    if (req.query.mode === 'json') {
      return res.json({ authUrl, redirectUri, returnTo });
    }
    return res.redirect(authUrl);
  } catch (err) {
    return next(err);
  }
});

router.get('/callback', async (req, res) => {
  const { code, state, error, error_description: desc } = req.query;
  const fallbackBase = `http://localhost:${port}/live`;

  if (error) {
    return res.redirect(`${fallbackBase}?swiggy=error&message=${encodeURIComponent(desc || error)}`);
  }
  if (!code || !state) {
    return res.redirect(`${fallbackBase}?swiggy=error&message=${encodeURIComponent('Missing authorization code.')}`);
  }

  try {
    const { sessionId, returnTo } = await swiggy.exchangeCodeForSession({
      code: String(code),
      state: String(state),
    });
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
    );
    return res.redirect(`${returnTo}?swiggy=connected`);
  } catch (err) {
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
    const result = await swiggy.callTool(req.swiggySession, tool.name, {});
    return res.json({ toolUsed: tool.name, ...result });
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

    const result = await swiggy.callTool(req.swiggySession, tool.name, args);
    return res.json({
      toolUsed: tool.name,
      argsUsed: args,
      schemaProps: Object.keys(schemaProps),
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
      pageSize: 100,
      page_size: 100,
      limit: 100,
    });

    const result = await swiggy.callTool(req.swiggySession, menuTool.name, args);
    console.log(
      `[swiggy/menu] tool=${menuTool.name} args=${JSON.stringify(args)} dataKeys=${
        result.data && typeof result.data === 'object' ? Object.keys(result.data).join(',') : 'none'
      } textLen=${(result.text || '').length}`
    );

    return res.json({
      toolUsed: menuTool.name,
      argsUsed: args,
      schemaProps: Object.keys(schemaProps),
      restaurantName,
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
};
