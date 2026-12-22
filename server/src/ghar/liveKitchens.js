const swiggy = require('../services/swiggyMcp');
const clock = require('./clock');
const { fail } = require('./errors');
const { SLOT_TYPES } = require('./config');
const { findCollege } = require('./colleges');

/**
 * Real restaurants from Swiggy's Food MCP server, shaped like Ghar Ka Khana menus.
 * They stay in memory for a few minutes and are saved only if a student books one, because the
 * order then needs its own copy of the dish and price. Nothing here ever places a Swiggy order.
 */
const CACHE_MS = 5 * 60 * 1000;
const MAX_KITCHENS = 5;
const MAX_KM = 6;
const cache = new Map(); // "college|slot|date" -> { at, menus }
const menus = new Map(); // menu id -> menu
const providers = new Map(); // provider id -> provider

const SEARCH = { breakfast: ['poha idli breakfast', 'south indian breakfast'], lunch: ['thali', 'home style meals'], dinner: ['thali', 'home style meals'], 'late-night': ['khichdi', 'late night meals'] };
const EVERYDAY = /thali|khichdi|dal\b|daal|rice|chawal|roti|phulka|chapati|sabzi|sabji|bhaji|paratha|poha|upma|idli|dosa|rajma|chole|curd|tiffin|meal|combo|misal|pav|egg|anda|pulao|paneer|curry|maggi/i;

const payload = (result) => {
  const d = result?.data;
  if (d?.success === false) fail(502, d.error?.message || 'Swiggy could not answer. Try again in a minute.');
  return d?.data || d || {};
};
const rupees = (n) => (Number(n) > 1000 ? Math.round(n / 100) : Math.round(Number(n) || 0)); // some tools answer in paise

async function call(session, names, args) {
  const tools = await swiggy.ensureInitializedAndTools(session);
  const tool = swiggy.findTool(tools, names) || fail(502, 'Swiggy has changed its tools, so live menus are not available.');
  if (!swiggy.isSafeReadOnlyTool(tool.name)) fail(403, 'Only read-only Swiggy tools are allowed.');
  return payload(await swiggy.callTool(session, tool.name, swiggy.mapArgsToSchema(tool, args)));
}

function flattenItems(menu) {
  const out = [];
  for (const c of menu.categories || []) {
    for (const sub of [c, ...(c.subcategories || [])]) for (const i of sub.items || []) out.push(i);
  }
  const seen = new Set();
  return out.filter((i) => i.id && i.name && !seen.has(String(i.id)) && seen.add(String(i.id)));
}

async function findRestaurants(session, college, slotId) {
  const found = new Map();
  for (const query of SEARCH[slotId] || SEARCH.dinner) {
    const data = await call(session, ['search_restaurants'], { query, latitude: college.lat, longitude: college.lng });
    for (const r of data.restaurants || []) {
      if (!r.id || !r.name || found.has(String(r.id))) continue;
      if (r.availabilityStatus && r.availabilityStatus !== 'OPEN') continue;
      if (Number(r.distanceKm) > MAX_KM) continue;
      found.set(String(r.id), r);
    }
    if (found.size >= MAX_KITCHENS) break;
  }
  return [...found.values()].slice(0, MAX_KITCHENS);
}

async function liveMenus(session, { collegeId, slotId, date }) {
  const college = findCollege(collegeId) || fail(400, 'Choose your college first.');
  const slot = SLOT_TYPES.find((s) => s.id === slotId) || fail(400, 'That meal slot is not available.');
  const key = `${collegeId}|${slotId}|${date}`;
  const hit = cache.get(key);
  if (hit && hit.at > clock.now() - CACHE_MS) return hit;

  const result = [];
  for (const r of await findRestaurants(session, college, slotId)) {
    let items;
    try {
      items = flattenItems(await call(session, ['get_restaurant_menu'], { restaurantId: String(r.id), latitude: college.lat, longitude: college.lng, page: 1, pageSize: 8 }));
    } catch (err) {
      console.warn('[live-kitchens]', err.message);
      continue; // one restaurant failing should not hide the others
    }
    const priced = items
      .map((i) => ({ ...i, price: rupees(i.price) }))
      .filter((i) => i.price >= 20 && i.price <= 300 && i.inStock !== 0 && i.inStock !== false);
    const everyday = priced.filter((i) => EVERYDAY.test(i.name));
    const chosen = (everyday.length >= 3 ? everyday : priced).sort((a, b) => a.price - b.price).slice(0, 8);
    if (!chosen.length) continue;

    const providerId = `swg-${r.id}`;
    providers.set(providerId, {
      id: providerId, source: 'swiggy', kitchen: r.name, ownerName: null, phone: null, fssai: null, isDemo: false, status: 'APPROVED',
      about: (r.cuisines || []).slice(0, 3).join(', '),
      swiggy: { rating: r.avgRating || null, ratings: r.totalRatings || null, area: r.areaName || null, km: r.distanceKm ?? null },
    });
    const menu = {
      id: `live-${r.id}-${date}-${slotId}-${collegeId}`,
      providerId, live: true, date, slot: slot.id, slotLabel: slot.label,
      cutoffAt: clock.at(date, slot.cutoff), dropAt: clock.at(date, slot.drop),
      dropPointIds: [collegeId], status: 'OPEN', upload: null, publishedAt: clock.iso(), fetchedAt: clock.now(),
      items: chosen.map((i) => ({
        id: `swg-${i.id}`, dishId: `${providerId}--${i.id}`, name: i.name, price: i.price,
        diet: i.isVeg === true ? 'veg' : i.isVeg === false ? 'non-veg' : 'unspecified',
        portion: '', photo: /^https:\/\//.test(i.imageUrl || '') ? i.imageUrl : null, capacity: 50, paused: false,
      })),
    };
    menus.set(menu.id, menu);
    result.push(menu);
  }
  for (const [id, m] of menus) if (m.dropAt < clock.now()) menus.delete(id);
  const entry = { at: clock.now(), menus: result };
  if (result.length) cache.set(key, entry);
  return entry;
}

async function savedAddresses(session) {
  const data = await call(session, ['get_addresses'], {});
  return (data.addresses || []).map((a) => ({ label: a.addressTag || a.addressCategory || 'Saved address', text: String(a.addressLine || '') })).filter((a) => a.text);
}

module.exports = {
  liveMenus, savedAddresses,
  cachedMenu: (id) => menus.get(id) || null,
  cachedProvider: (id) => providers.get(id) || null,
  cachedFor: (collegeId) => [...menus.values()].filter((m) => m.dropPointIds.includes(collegeId)),
  clearCache: () => { cache.clear(); menus.clear(); providers.clear(); },
};
