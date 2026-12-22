const crypto = require('crypto');

const SWIGGY_MCP_BASE = 'https://mcp.swiggy.com';
const SWIGGY_FOOD_URL = `${SWIGGY_MCP_BASE}/food`;
const SWIGGY_AUTH_METADATA_URL = `${SWIGGY_MCP_BASE}/.well-known/oauth-authorization-server`;

// In-memory state: OAuth tokens never touch disk or frontend JS
const oauthMetadataCache = { data: null, fetchedAt: 0 };
const registeredClients = new Map(); // redirectUri -> { client_id }
const pendingStates = new Map(); // state -> { codeVerifier, redirectUri, returnTo, createdAt }
const sessions = new Map(); // sessionId -> { accessToken, refreshToken, expiresAt, mcpSessionId, tools, redirectUri }

const STATE_TTL_MS = 10 * 60 * 1000;

function base64Url(buffer) {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function generatePkce() {
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

function cleanupStates() {
  const now = Date.now();
  for (const [state, info] of pendingStates.entries()) {
    if (now - info.createdAt > STATE_TTL_MS) {
      pendingStates.delete(state);
    }
  }
}

async function getAuthMetadata() {
  if (oauthMetadataCache.data && Date.now() - oauthMetadataCache.fetchedAt < 3600_000) {
    return oauthMetadataCache.data;
  }
  const res = await fetch(SWIGGY_AUTH_METADATA_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Swiggy OAuth metadata (${res.status}).`);
  }
  const data = await res.json();
  oauthMetadataCache.data = data;
  oauthMetadataCache.fetchedAt = Date.now();
  return data;
}

async function ensureClientRegistration(redirectUri) {
  if (registeredClients.has(redirectUri)) {
    return registeredClients.get(redirectUri);
  }
  const meta = await getAuthMetadata();
  const res = await fetch(meta.registration_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'Swiggy Campus Drop Prototype (Localhost)',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.client_id) {
    throw new Error(
      data.error_description || data.error || `Dynamic client registration failed (${res.status}).`
    );
  }
  registeredClients.set(redirectUri, data);
  return data;
}

async function buildAuthorizationUrl({ redirectUri, returnTo }) {
  cleanupStates();
  const meta = await getAuthMetadata();
  const client = await ensureClientRegistration(redirectUri);
  const { codeVerifier, codeChallenge } = generatePkce();
  const state = base64Url(crypto.randomBytes(24));

  pendingStates.set(state, {
    codeVerifier,
    redirectUri,
    returnTo,
    createdAt: Date.now(),
  });

  const url = new URL(meta.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', client.client_id);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'mcp:tools');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('resource', SWIGGY_MCP_BASE);

  return url.toString();
}

async function exchangeCodeForSession({ code, state }) {
  cleanupStates();
  const pending = pendingStates.get(state);
  if (!pending) {
    throw new Error('Invalid or expired OAuth state. Please click Connect Live Swiggy again.');
  }
  pendingStates.delete(state);

  const meta = await getAuthMetadata();
  const client = await ensureClientRegistration(pending.redirectUri);

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: pending.redirectUri,
    client_id: client.client_id,
    code_verifier: pending.codeVerifier,
    resource: SWIGGY_MCP_BASE,
  });

  const res = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });

  const tokens = await res.json().catch(() => ({}));
  if (!res.ok || !tokens.access_token) {
    throw new Error(
      tokens.error_description || tokens.error || `Token exchange failed (${res.status}).`
    );
  }

  const sessionId = base64Url(crypto.randomBytes(24));
  sessions.set(sessionId, {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 30_000,
    mcpSessionId: null,
    tools: null,
    redirectUri: pending.redirectUri,
    cache: new Map(),
    inflight: new Map(),
  });

  return { sessionId, returnTo: pending.returnTo };
}

function getSession(sessionId) {
  if (!sessionId) return null;
  return sessions.get(sessionId) || null;
}

function deleteSession(sessionId) {
  if (sessionId) sessions.delete(sessionId);
}

async function refreshAccessToken(session) {
  if (!session.refreshToken) {
    const err = new Error('Swiggy session expired. Please reconnect.');
    err.status = 401;
    throw err;
  }
  const meta = await getAuthMetadata();
  const client = await ensureClientRegistration(session.redirectUri);
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: client.client_id,
    resource: SWIGGY_MCP_BASE,
  });
  const res = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  const tokens = await res.json().catch(() => ({}));
  if (!res.ok || !tokens.access_token) {
    const err = new Error('Could not refresh Swiggy session. Please reconnect.');
    err.status = 401;
    throw err;
  }
  session.accessToken = tokens.access_token;
  if (tokens.refresh_token) session.refreshToken = tokens.refresh_token;
  session.expiresAt = Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 30_000;
}

function parseMcpResponseBody(rawText, contentType) {
  if (!rawText) return null;
  const trimmed = rawText.trimStart();
  if (
    (contentType || '').includes('text/event-stream') ||
    trimmed.startsWith('event:') ||
    trimmed.startsWith('data:')
  ) {
    const dataLines = rawText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // continue checking earlier SSE frames
      }
    }
    throw new Error('Could not parse SSE response from Swiggy MCP.');
  }
  return JSON.parse(rawText);
}

async function mcpRequest(session, method, params, id = 1, attempt = 0) {
  if (Date.now() >= session.expiresAt) {
    await refreshAccessToken(session);
  }

  const headers = {
    Authorization: `Bearer ${session.accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (session.mcpSessionId) {
    headers['Mcp-Session-Id'] = session.mcpSessionId;
  }

  const payload = { jsonrpc: '2.0', method };
  if (params !== undefined) payload.params = params;
  if (id !== null) payload.id = id;

  const res = await fetch(SWIGGY_FOOD_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const newSessionHeader = res.headers.get('mcp-session-id');
  if (newSessionHeader) session.mcpSessionId = newSessionHeader;

  if (res.status === 202) return null;

  const rawText = await res.text();
  if (res.status === 401) {
    const err = new Error('Swiggy authentication expired. Please reconnect.');
    err.status = 401;
    throw err;
  }
  if (res.status === 429) {
    const retryAfterSec = Number(res.headers.get('retry-after')) || 2;
    if (attempt === 0 && retryAfterSec <= 3) {
      await new Promise((r) => setTimeout(r, retryAfterSec * 1000));
      return mcpRequest(session, method, params, id, attempt + 1);
    }
    const err = new Error(
      `Swiggy rate limit reached (429). Please wait ${Math.max(10, retryAfterSec)} seconds and try again.`
    );
    err.status = 429;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`Swiggy MCP error (${res.status}): ${rawText.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const parsed = parseMcpResponseBody(rawText, res.headers.get('content-type'));
  if (parsed?.error) {
    const err = new Error(parsed.error.message || 'Swiggy MCP tool returned an error.');
    err.status = 400;
    throw err;
  }
  return parsed?.result ?? parsed;
}

async function ensureInitializedAndTools(session) {
  if (Array.isArray(session.tools) && session.tools.length > 0) {
    return session.tools;
  }
  await mcpRequest(
    session,
    'initialize',
    {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'swiggy-campus-drop', version: '2.0.0' },
    },
    1
  );

  try {
    await mcpRequest(session, 'notifications/initialized', {}, null);
  } catch {
    // Stateless Streamable HTTP servers may ignore notifications
  }

  const listResult = await mcpRequest(session, 'tools/list', {}, 2);
  const tools = Array.isArray(listResult?.tools) ? listResult.tools : [];
  session.tools = tools;
  return tools;
}

function isSafeReadOnlyTool(toolName) {
  const n = String(toolName || '').toLowerCase();
  if (
    n.includes('place') ||
    n.includes('create_order') ||
    n.includes('cancel') ||
    n.includes('delete') ||
    n.includes('clear') ||
    n.includes('remove') ||
    n.includes('update') ||
    n.includes('pay') ||
    n.includes('checkout') ||
    n.includes('apply')
  ) {
    return false;
  }
  return (
    n.startsWith('get_') ||
    n.startsWith('search_') ||
    n.startsWith('list_') ||
    n.startsWith('fetch_') ||
    n.startsWith('track_') ||
    n.startsWith('find_') ||
    n.startsWith('browse_')
  );
}

function extractStructuredToolResult(result) {
  if (!result) return { raw: null, data: null, text: '' };
  if (result.structuredContent !== undefined) {
    return {
      raw: result,
      data: result.structuredContent,
      text: result.content?.find((c) => c.type === 'text')?.text || '',
    };
  }
  const textParts = Array.isArray(result.content)
    ? result.content.filter((c) => c.type === 'text').map((c) => c.text)
    : [];
  const joined = textParts.join('\n').trim();
  let parsed = null;
  if (joined) {
    try {
      parsed = JSON.parse(joined);
    } catch {
      // keep raw text fallback
    }
  }
  return { raw: result, data: parsed, text: joined };
}

async function callTool(session, name, args = {}) {
  await ensureInitializedAndTools(session);
  const result = await mcpRequest(
    session,
    'tools/call',
    { name, arguments: args },
    Date.now()
  );
  return extractStructuredToolResult(result);
}

async function callToolCached(session, name, args = {}, { ttlMs = 180_000, fresh = false, executor = callTool } = {}) {
  if (!session.cache) session.cache = new Map();
  if (!session.inflight) session.inflight = new Map();

  const key = `${name}:${JSON.stringify(args)}`;
  if (!fresh) {
    const hit = session.cache.get(key);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.value;
    }
  }

  if (session.inflight.has(key)) {
    return session.inflight.get(key);
  }

  const promise = (async () => {
    try {
      const value = await executor(session, name, args);
      session.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    } finally {
      session.inflight.delete(key);
    }
  })();

  session.inflight.set(key, promise);
  return promise;
}

function findTool(tools, preferredNames, fallbackPattern) {
  for (const name of preferredNames) {
    const exact = tools.find((t) => t.name === name);
    if (exact) return exact;
  }
  if (fallbackPattern) {
    return tools.find((t) => fallbackPattern.test(t.name)) || null;
  }
  return null;
}

function mapArgsToSchema(tool, candidates) {
  const props = tool?.inputSchema?.properties || {};
  const args = {};
  for (const [key, value] of Object.entries(candidates)) {
    if (value === undefined || value === null || value === '') continue;
    if (Object.prototype.hasOwnProperty.call(props, key)) {
      args[key] = value;
    }
  }
  return args;
}

module.exports = {
  SWIGGY_FOOD_URL,
  generatePkce,
  parseMcpResponseBody,
  isSafeReadOnlyTool,
  buildAuthorizationUrl,
  exchangeCodeForSession,
  getSession,
  deleteSession,
  ensureInitializedAndTools,
  callTool,
  callToolCached,
  findTool,
  mapArgsToSchema,
};
