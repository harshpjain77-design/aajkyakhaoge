import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Code2,
  ExternalLink,
  LogOut,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

const QUICK_SEARCHES = ['biryani', 'pizza', 'dosa', 'burger', 'thali', 'momos', 'north indian', 'desserts'];

/**
 * Deeply collects objects matching a predicate across arbitrarily nested Swiggy MCP payloads
 * (handles plain arrays, `.info`, `.card.info`, `.data.cards[i]...`, and nested structures up to depth 14).
 */
function collectObjects(node, predicate, results = [], seen = new Set(), depth = 0) {
  if (!node || depth > 14 || typeof node !== 'object') return results;
  if (seen.has(node)) return results;
  seen.add(node);

  if (Array.isArray(node)) {
    for (const el of node) {
      collectObjects(el, predicate, results, seen, depth + 1);
    }
    return results;
  }

  // Check unwrapped Swiggy shapes first
  const candidate = node.info && typeof node.info === 'object' ? node.info : node;
  if (predicate(candidate)) {
    results.push(candidate);
    // Do not recurse into matched dish/restaurant to avoid double counting
    return results;
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectObjects(val, predicate, results, seen, depth + 1);
    }
  }
  return results;
}

function normalizeAddresses(payload) {
  const data = payload?.data || payload?.raw || null;
  const text = payload?.text || '';
  const list = [];
  const seenIds = new Set();

  if (data) {
    const found = collectObjects(
      data,
      (o) =>
        Boolean(o.address_id || o.addressId || (o.id && (o.address || o.formatted_address || o.annotation || o.addressLine || o.address_line))) &&
        !('cuisines' in o) &&
        !('avgRating' in o)
    );
    for (const a of found) {
      const id = String(a.address_id ?? a.addressId ?? a.id ?? '').trim();
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      list.push({
        id,
        label: a.annotation || a.label || a.address_type || 'Saved Address',
        text:
          a.formatted_address ||
          a.address ||
          a.address_line ||
          a.addressLine ||
          [a.flat_no, a.area, a.city].filter(Boolean).join(', ') ||
          id,
      });
    }
  }

  // Fallback: extract addressId tokens if Swiggy returned markdown/plain text
  if (list.length === 0 && text) {
    const regex = /address[_]?id["']?\s*[:=]\s*["']?([A-Za-z0-9_-]{4,64})/gi;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const id = match[1];
      if (!seenIds.has(id)) {
        seenIds.add(id);
        list.push({ id, label: 'Address', text: `ID: ${id}` });
      }
    }
  }

  return list;
}

function normalizeRestaurants(payload) {
  const data = payload?.data || payload?.raw || null;
  if (!data) return [];
  const found = collectObjects(
    data,
    (o) => {
      const name = o.name || o.restaurant_name || o.restaurantName;
      if (!name || typeof name !== 'string') return false;
      const hasRestSignal =
        'cuisines' in o ||
        'avgRating' in o ||
        'avg_rating' in o ||
        'cloudinaryImageId' in o ||
        'restaurant_id' in o ||
        'restaurantId' in o ||
        'sla' in o ||
        'costForTwo' in o ||
        'areaName' in o;
      const looksLikeDish = 'price' in o && !('cuisines' in o) && !('sla' in o);
      return hasRestSignal && !looksLikeDish;
    }
  );

  const dedup = new Map();
  for (const r of found) {
    const id = String(r.restaurant_id ?? r.restaurantId ?? r.id ?? r.name).trim();
    if (!id || dedup.has(id)) continue;
    dedup.set(id, {
      id,
      name: r.name || r.restaurant_name || r.restaurantName || 'Restaurant',
      rating: r.avgRating ?? r.avg_rating ?? r.rating ?? null,
      cuisines: Array.isArray(r.cuisines)
        ? r.cuisines.join(', ')
        : typeof r.cuisines === 'string'
        ? r.cuisines
        : '',
      deliveryTime: r.sla?.deliveryTime
        ? `${r.sla.deliveryTime} mins`
        : r.sla?.slaString || r.delivery_time || r.slaString || r.deliveryTime || '',
      costForTwo: r.costForTwo || r.cost_for_two || '',
      area: r.areaName ?? r.area ?? r.locality ?? '',
      image:
        r.imageUrl ||
        r.image_url ||
        (r.cloudinaryImageId
          ? `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_660/${r.cloudinaryImageId}`
          : ''),
    });
  }
  return Array.from(dedup.values());
}

function extractNumericPrice(m) {
  const candidates = [
    m.price_in_rupees,
    m.priceInRupees,
    m.price_rs,
    m.displayPrice,
    m.discountedPrice,
    m.finalPrice,
    m.final_price,
    m.itemPrice,
    m.item_price,
    m.defaultPrice,
    m.basePrice,
    m.price,
    m.cost,
    m.mrp,
    m.amount,
    Array.isArray(m.variants) ? m.variants[0]?.price : undefined,
    Array.isArray(m.variantsV2?.pricingModels) ? m.variantsV2.pricingModels[0]?.price : undefined,
  ];
  for (let val of candidates) {
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'string') {
      const cleaned = Number(val.replace(/[^\d.]/g, ''));
      if (!Number.isNaN(cleaned) && cleaned > 0) val = cleaned;
      else continue;
    }
    if (typeof val === 'number' && val > 0) {
      // Heuristic: Swiggy raw integer values >= 1000 without explicit rupee key are paise
      const explicitRupeeKey =
        val === m.price_in_rupees || val === m.priceInRupees || val === m.price_rs;
      if (!explicitRupeeKey && val >= 1000) {
        return Math.round(val / 100);
      }
      return Math.round(val);
    }
  }
  return 0;
}

function normalizeMenuItems(payload) {
  const data = payload?.data || payload?.raw || null;
  const dedup = new Map();

  if (data) {
    const found = collectObjects(data, (o) => {
      const name = o.name || o.item_name || o.itemName || o.dishName || o.title;
      if (!name || typeof name !== 'string') return false;
      const hasPriceSignal =
        'price' in o ||
        'defaultPrice' in o ||
        'finalPrice' in o ||
        'final_price' in o ||
        'price_in_rupees' in o ||
        'priceInRupees' in o ||
        'price_rs' in o ||
        'discountedPrice' in o ||
        'displayPrice' in o ||
        'itemPrice' in o ||
        'item_price' in o ||
        'basePrice' in o ||
        'cost' in o ||
        'mrp' in o ||
        'amount' in o ||
        Array.isArray(o.variants);
      const isRestaurant = 'cuisines' in o || 'avgRatingString' in o || 'sla' in o;
      return hasPriceSignal && !isRestaurant;
    });

    for (const m of found) {
      const name = m.name || m.item_name || m.itemName || m.dishName || m.title;
      const id = String(m.id ?? m.item_id ?? m.itemId ?? name).trim();
      if (!id || dedup.has(id)) continue;

      const price = extractNumericPrice(m);
      const vegClassifier = String(
        m.itemAttribute?.vegClassifier || m.dietary_info || m.diet || ''
      ).toUpperCase();
      const isVeg =
        m.isVeg === 1 ||
        m.isVeg === true ||
        m.veg === true ||
        m.is_veg === true ||
        vegClassifier === 'VEG';

      dedup.set(id, {
        id,
        name,
        description: m.description || m.desc || '',
        price,
        veg: isVeg,
        category: m.category || m.categoryName || m.section || '',
        image:
          m.imageUrl ||
          m.image_url ||
          (m.imageId
            ? `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_300/${m.imageId}`
            : ''),
      });
    }
  }

  // Text/markdown fallback (e.g., "- Masala Dosa — ₹120")
  if (dedup.size === 0 && payload?.text) {
    const lines = payload.text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const match = line.match(/[-*•]?\s*\*?\*?([A-Za-z0-9()&,'\- ]{3,70}?)\*?\*?\s*[—\-:|]\s*(?:₹|Rs\.?\s*)(\d{2,4})/);
      if (match) {
        const name = match[1].trim();
        const price = Number(match[2]);
        if (name && price > 0 && !dedup.has(name)) {
          dedup.set(name, {
            id: `txt-${idx}`,
            name,
            description: '',
            price,
            veg: !/chicken|mutton|egg|fish|prawn|beef|pork/i.test(name),
            category: 'Menu Item',
            image: '',
          });
        }
      }
    });
  }

  return Array.from(dedup.values());
}

export default function SwiggyLivePage() {
  const { toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [status, setStatus] = useState({
    loading: true,
    connected: false,
    serverUrl: 'https://mcp.swiggy.com/food',
    tools: [],
  });
  const [addressesPayload, setAddressesPayload] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [manualAddressId, setManualAddressId] = useState('');

  const [query, setQuery] = useState('biryani');
  const [restaurantsPayload, setRestaurantsPayload] = useState(null);
  const [loadingRest, setLoadingRest] = useState(false);

  const [selectedRest, setSelectedRest] = useState(null);
  const [menuPayload, setMenuPayload] = useState(null);
  const [loadingMenu, setLoadingMenu] = useState(false);

  const [menuVegOnly, setMenuVegOnly] = useState(false);
  const [menuMaxBudget, setMenuMaxBudget] = useState('');

  // Send live Swiggy dishes straight into Campus Drop slot carts!
  const [dropSlotId, setDropSlotId] = useState('dinner-2030');
  const [dropCartCount, setDropCartCount] = useState(0);
  const [dropCartTotal, setDropCartTotal] = useState(0);

  const [showRaw, setShowRaw] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [error, setError] = useState('');

  const refreshDropCart = useCallback(async (slotId) => {
    try {
      const c = await apiFetch(`/api/campus/cart?slotId=${slotId}`);
      setDropCartCount(c.bill?.itemCount || 0);
      setDropCartTotal(c.bill?.toPay || 0);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshDropCart(dropSlotId);
  }, [dropSlotId, refreshDropCart]);

  const handleAddLiveDishToDrop = async (item) => {
    if (!selectedRest) return;
    if (!item.price || item.price <= 0) {
      toast('Could not detect price for this dish — check Raw Payload.', 'error');
      return;
    }
    try {
      const updated = await apiFetch('/api/campus/cart/live-item', {
        method: 'POST',
        body: {
          slotId: dropSlotId,
          itemId: String(item.id),
          partnerId: `live-${selectedRest.id}`,
          restaurantName: selectedRest.name,
          name: item.name,
          price: item.price,
          veg: item.veg,
          image: item.image || selectedRest.image || '',
          quantity: 1,
        },
      });
      setDropCartCount(updated.bill?.itemCount || 0);
      setDropCartTotal(updated.bill?.toPay || 0);
      toast(`Added "${item.name}" to ${dropSlotId === 'lunch-1230' ? 'Lunch' : 'Dinner'} Drop!`, 'success');
    } catch (err) {
      toast(err.message || 'Could not add dish to Campus Drop.', 'error');
    }
  };

  const activeAddressId = (manualAddressId || selectedAddressId || '').trim();

  const runSearchRestaurants = useCallback(
    async (addrId, searchTerm) => {
      setError('');
      setLoadingRest(true);
      setSelectedRest(null);
      setMenuPayload(null);
      try {
        const params = new URLSearchParams({ query: String(searchTerm || 'biryani').trim() });
        if (addrId) params.set('addressId', addrId);
        const data = await apiFetch(`/api/swiggy/restaurants?${params.toString()}`);
        setRestaurantsPayload(data);
        const parsed = normalizeRestaurants(data);
        if (parsed.length === 0) {
          // Auto-open raw view so user ALWAYS sees the actual Swiggy MCP response
          setShowRaw(true);
        }
      } catch (err) {
        setError(err.message || 'Could not search live restaurants.');
      } finally {
        setLoadingRest(false);
      }
    },
    []
  );

  const loadAddresses = useCallback(
    async ({ autoSearch = false } = {}) => {
      try {
        const res = await apiFetch('/api/swiggy/addresses');
        setAddressesPayload(res);
        const list = normalizeAddresses(res);
        setAddresses(list);
        if (list.length > 0) {
          const firstId = list[0].id;
          setSelectedAddressId((prev) => prev || firstId);
          if (autoSearch) {
            await runSearchRestaurants(firstId, 'biryani');
          }
        } else {
          setShowRaw(true);
        }
      } catch (err) {
        setError(err.message || 'Could not load Swiggy addresses.');
      }
    },
    [runSearchRestaurants]
  );

  const loadStatus = useCallback(async () => {
    try {
      const data = await apiFetch('/api/swiggy/status');
      setStatus({ loading: false, ...data });
      return data;
    } catch (err) {
      setStatus({
        loading: false,
        connected: false,
        serverUrl: 'https://mcp.swiggy.com/food',
        tools: [],
      });
      setError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    const flag = searchParams.get('swiggy');
    const msg = searchParams.get('message');
    if (flag === 'connected') {
      toast('Connected to Live Swiggy MCP! Loading your saved addresses & nearby restaurants...', 'success');
      setSearchParams({}, { replace: true });
    } else if (flag === 'error') {
      setError(msg || 'Swiggy OAuth connection failed.');
      setSearchParams({}, { replace: true });
    }

    loadStatus().then((st) => {
      if (st?.connected) loadAddresses({ autoSearch: true });
    });
  }, [loadStatus, loadAddresses, searchParams, setSearchParams, toast]);

  const handleConnect = () => {
    const origin = encodeURIComponent(window.location.origin);
    window.location.href = `/api/swiggy/connect?returnOrigin=${origin}`;
  };

  const handleDisconnect = async () => {
    await apiFetch('/api/swiggy/disconnect', { method: 'POST' });
    setStatus((s) => ({ ...s, connected: false, tools: [] }));
    setAddresses([]);
    setAddressesPayload(null);
    setSelectedAddressId('');
    setManualAddressId('');
    setRestaurantsPayload(null);
    setSelectedRest(null);
    setMenuPayload(null);
    setShowRaw(false);
    toast('Disconnected Live Swiggy. Back to zero-auth mode.');
  };

  const handleSearchSubmit = async (e) => {
    if (e) e.preventDefault();
    await runSearchRestaurants(activeAddressId, query);
  };

  const handleOpenMenu = async (restaurant) => {
    setSelectedRest(restaurant);
    setMenuPayload(null);
    setError('');
    setLoadingMenu(true);
    try {
      const params = new URLSearchParams({
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
      });
      if (activeAddressId) params.set('addressId', activeAddressId);
      const data = await apiFetch(`/api/swiggy/menu?${params.toString()}`);
      setMenuPayload(data);
      if (normalizeMenuItems(data).length === 0) {
        setShowRaw(true);
      }
    } catch (err) {
      setError(err.message || 'Could not load live menu.');
    } finally {
      setLoadingMenu(false);
    }
  };

  const liveRestaurants = useMemo(() => normalizeRestaurants(restaurantsPayload), [restaurantsPayload]);

  const liveMenuAll = useMemo(() => normalizeMenuItems(menuPayload), [menuPayload]);

  const liveMenu = useMemo(() => {
    const max = Number(menuMaxBudget);
    return liveMenuAll.filter((m) => {
      if (menuVegOnly && !m.veg) return false;
      if (max > 0 && m.price > max) return false;
      return true;
    });
  }, [liveMenuAll, menuVegOnly, menuMaxBudget]);

  return (
    <div className="container section" style={{ paddingBottom: 64 }}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}>
          <ArrowLeft size={15} /> Back to Zero-Auth Swiggy Home
        </Link>
      </div>

      {/* Unified Swiggy-themed Hero Card */}
      <section className="campus-hero" style={{ marginTop: 0 }}>
        <div className="campus-hero-top">
          <div>
            <span className={`status-pill ${status.connected ? 'DELIVERED' : ''}`} style={{ marginBottom: 10 }}>
              <Radio size={12} />{' '}
              {status.connected ? 'LIVE SWIGGY MCP CONNECTED' : 'OPTIONAL · ZERO-AUTH BY DEFAULT'}
            </span>
            <h1 className="campus-title" style={{ marginTop: 6 }}>
              Connect <span>Live Swiggy</span> Restaurants &amp; Menus
            </h1>
            <p className="campus-promise">
              The rest of this app stays <strong>100% zero-auth</strong>. Sign in via Swiggy&apos;s
              official MCP server (<code>mcp.swiggy.com/food</code>) with OAuth 2.1 + OTP to view{' '}
              <strong>all real nearby restaurants &amp; live menus</strong> directly on this page.
            </p>
          </div>

          <div className="campus-actions-row">
            {status.connected ? (
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowTools((t) => !t)}>
                  <Wrench size={15} /> Tools ({status.tools?.length || 0})
                </button>
                <button type="button" className="btn btn-danger-outline btn-sm" onClick={handleDisconnect}>
                  <LogOut size={15} /> Disconnect
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={handleConnect}>
                <ExternalLink size={16} /> Connect Live Swiggy
              </button>
            )}
          </div>
        </div>
      </section>

      {error && <div className="error-banner">{error}</div>}

      {!status.connected && !status.loading && (
        <div className="buddy-results" style={{ marginTop: 0, marginBottom: 24 }}>
          <div className="panel" style={{ marginBottom: 0 }}>
            <ShieldCheck size={24} color="#1ba672" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Official OAuth 2.1 + PKCE</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Sign in with your phone number &amp; OTP directly on Swiggy&apos;s official page. Tokens stay
              in server memory behind an HttpOnly cookie — never written to disk.
            </p>
          </div>
          <div className="panel" style={{ marginBottom: 0 }}>
            <CheckCircle2 size={24} color="#fc8019" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Read-Only Safe Mode</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Only read-only discovery tools are allowed. Order placement and cart mutation tools are
              explicitly blocked so nothing can accidentally spend real money.
            </p>
          </div>
          <div className="panel" style={{ marginBottom: 0 }}>
            <Code2 size={24} color="#1d4ed8" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Auto-Load After OTP</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              After verifying OTP, your saved Swiggy addresses and nearby restaurants load automatically
              — click any restaurant to inspect its full live menu &amp; prices.
            </p>
          </div>
        </div>
      )}

      {showTools && status.connected && (
        <div className="panel">
          <h2 className="panel-title">
            <Wrench size={18} color="#fc8019" /> Discovered Live Swiggy MCP Tools
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
            {(status.tools || []).map((t) => (
              <div key={t.name} className="ticket-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <code style={{ fontWeight: 700, fontSize: 12 }}>{t.name}</code>
                  <span className={`status-pill ${t.readOnly ? 'DELIVERED' : ''}`}>
                    {t.readOnly ? 'READ' : 'GUARDED'}
                  </span>
                </div>
                {t.description && (
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    {t.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {status.connected && (
        <>
          <form className="panel" onSubmit={handleSearchSubmit}>
            <div className="buddy-form" style={{ alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: '1 1 260px', marginBottom: 0 }}>
                <label>
                  <MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />
                  Real Swiggy Saved Address
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select
                    value={selectedAddressId}
                    onChange={(e) => {
                      setSelectedAddressId(e.target.value);
                      setManualAddressId('');
                      if (e.target.value) runSearchRestaurants(e.target.value, query);
                    }}
                    style={{ flex: 1 }}
                  >
                    {addresses.length === 0 && <option value="">No address ID parsed — inspect raw payload or enter manually</option>}
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} — {a.text.slice(0, 48)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => loadAddresses({ autoSearch: true })} title="Reload Swiggy addresses">
                    <RefreshCw size={15} />
                  </button>
                </div>
              </div>

              <div className="field" style={{ flex: '1 1 220px', marginBottom: 0 }}>
                <label>Search nearby restaurants / dishes</label>
                <input
                  type="text"
                  placeholder="biryani, pizza, dosa, burger, thali..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ height: 42 }} disabled={loadingRest}>
                <Search size={16} /> {loadingRest ? 'Loading...' : 'Search Live'}
              </button>
            </div>

            {addresses.length === 0 && (
              <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
                <label>Manual addressId override (if your Swiggy address payload uses plain text)</label>
                <input
                  type="text"
                  placeholder="Paste addressId from Raw Payload below..."
                  value={manualAddressId}
                  onChange={(e) => setManualAddressId(e.target.value)}
                />
              </div>
            )}

            <div className="city-chips" style={{ marginTop: 12 }}>
              {QUICK_SEARCHES.map((term) => (
                <button
                  key={term}
                  type="button"
                  className={`city-chip ${query === term ? 'active' : ''}`}
                  onClick={() => {
                    setQuery(term);
                    runSearchRestaurants(activeAddressId, term);
                  }}
                >
                  {term}
                </button>
              ))}
            </div>

            <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {addresses.length > 0
                  ? `Active addressId: ${activeAddressId}`
                  : 'Waiting for saved Swiggy address ID — toggle Raw MCP Payload to inspect.'}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowRaw((r) => !r)}>
                <Code2 size={14} /> {showRaw ? 'Hide' : 'Show'} Raw MCP Payload
              </button>
            </div>
          </form>

          {showRaw && addressesPayload && addresses.length === 0 && (
            <div className="panel">
              <h3 className="panel-title">Raw Swiggy `get_addresses` Response</h3>
              <pre style={{ margin: 0, background: '#f8fafc', color: '#0f172a', border: '1px solid var(--border)', padding: 14, borderRadius: 10, fontSize: 12, overflow: 'auto', maxHeight: 280 }}>
                {JSON.stringify(addressesPayload.data || addressesPayload.text || addressesPayload.raw, null, 2)}
              </pre>
            </div>
          )}

          {loadingRest && <div className="skeleton" style={{ height: 180, marginBottom: 20 }} />}

          {restaurantsPayload && !loadingRest && (
            <section style={{ marginBottom: 28 }}>
              <div className="section-header" style={{ marginBottom: 14 }}>
                <h2 className="section-title">
                  Live Restaurants ({liveRestaurants.length})
                </h2>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  via <code>{restaurantsPayload.toolUsed}</code> · query: <code>{restaurantsPayload.argsUsed?.query || query}</code>
                </span>
              </div>

              {liveRestaurants.length > 0 ? (
                <div className="rest-grid">
                  {liveRestaurants.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="panel panel-link"
                      style={{
                        marginBottom: 0,
                        padding: 12,
                        textAlign: 'left',
                        borderColor: selectedRest?.id === r.id ? 'var(--brand)' : undefined,
                      }}
                      onClick={() => handleOpenMenu(r)}
                    >
                      <div className="rest-img-wrap">
                        <SafeImage src={r.image} alt={r.name} />
                      </div>
                      <div className="rest-body">
                        <h3 className="rest-name">{r.name}</h3>
                        <div className="rest-meta">
                          {r.rating && (
                            <span className="rating-pill">
                              <Star size={11} fill="currentColor" /> {r.rating}
                            </span>
                          )}
                          {r.deliveryTime && <span>• {r.deliveryTime}</span>}
                        </div>
                        {r.cuisines && <p className="rest-cuisines">{r.cuisines}</p>}
                        {r.area && <p className="rest-area">{r.area}</p>}
                        <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: 'var(--brand-ink)', display: 'flex', alignItems: 'center', gap: 4 }}>
                          View All Dishes <ChevronRight size={14} />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="panel">
                  <div className="demo-note" style={{ marginTop: 0 }}>
                    Swiggy returned a response via <code>{restaurantsPayload.toolUsed}</code> that did not match standard card keys. Showing the live response below:
                  </div>
                  <pre style={{ marginTop: 12, background: '#f8fafc', color: '#0f172a', border: '1px solid var(--border)', padding: 14, borderRadius: 10, fontSize: 12, overflow: 'auto', maxHeight: 360 }}>
                    {typeof (restaurantsPayload.data || restaurantsPayload.text) === 'string'
                      ? restaurantsPayload.text
                      : JSON.stringify(restaurantsPayload.data || restaurantsPayload.text || restaurantsPayload.raw, null, 2)}
                  </pre>
                </div>
              )}

              {showRaw && liveRestaurants.length > 0 && (
                <pre style={{ marginTop: 14, background: '#f8fafc', color: '#0f172a', border: '1px solid var(--border)', padding: 16, borderRadius: 12, fontSize: 12, overflow: 'auto', maxHeight: 360 }}>
                  {JSON.stringify(restaurantsPayload.data || restaurantsPayload.text || restaurantsPayload.raw, null, 2)}
                </pre>
              )}
            </section>
          )}

          {selectedRest && (
            <section className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                <div>
                  <h2 className="panel-title" style={{ margin: 0 }}>
                    Live Menu — {selectedRest.name} ({liveMenu.length} / {liveMenuAll.length} dishes)
                  </h2>
                  {menuPayload && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                      via <code>{menuPayload.toolUsed}</code>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    value={dropSlotId}
                    onChange={(e) => setDropSlotId(e.target.value)}
                    className="filter-select"
                    aria-label="Target Campus Drop slot"
                  >
                    <option value="lunch-1230">Target: Lunch Drop · 12:30 PM</option>
                    <option value="dinner-2030">Target: Dinner Drop · 8:30 PM</option>
                  </select>
                  <button
                    type="button"
                    className={`filter-chip ${menuVegOnly ? 'active' : ''}`}
                    onClick={() => setMenuVegOnly((v) => !v)}
                  >
                    Pure Veg
                  </button>
                  <input
                    type="number"
                    min={0}
                    placeholder="Max ₹ price"
                    value={menuMaxBudget}
                    onChange={(e) => setMenuMaxBudget(e.target.value)}
                    className="filter-select"
                    style={{ width: 128 }}
                  />
                </div>
              </div>

              {loadingMenu ? (
                <div className="skeleton" style={{ height: 140 }} />
              ) : liveMenu.length > 0 ? (
                liveMenu.map((item) => (
                  <div key={item.id} className="campus-dish" style={{ paddingInline: 4 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                        {item.category && <span className="stock-note">{item.category}</span>}
                        <span className="allin-pill">Live Swiggy</span>
                      </div>
                      <h3 className="dish-name" style={{ marginTop: 6 }}>{item.name}</h3>
                      <div className="dish-price">{item.price > 0 ? `₹${item.price}` : 'Price in Swiggy payload'}</div>
                      {item.description && <p className="dish-desc">{item.description}</p>}
                    </div>
                    <div className="dish-media">
                      <SafeImage src={item.image} alt={item.name} />
                      <button
                        type="button"
                        className="add-control single"
                        disabled={!item.price}
                        onClick={() => handleAddLiveDishToDrop(item)}
                      >
                        ADD TO DROP
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="demo-note" style={{ marginTop: 0 }}>
                  Menu response received via <code>{menuPayload?.toolUsed}</code>. Inspecting raw response below:
                  <pre style={{ marginTop: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid var(--border)', padding: 14, borderRadius: 10, fontSize: 12, overflow: 'auto', maxHeight: 360 }}>
                    {typeof (menuPayload?.data || menuPayload?.text) === 'string'
                      ? menuPayload?.text
                      : JSON.stringify(menuPayload?.data || menuPayload?.text || menuPayload?.raw, null, 2)}
                  </pre>
                </div>
              )}

              {showRaw && liveMenu.length > 0 && menuPayload && (
                <pre style={{ marginTop: 14, background: '#f8fafc', color: '#0f172a', border: '1px solid var(--border)', padding: 16, borderRadius: 12, fontSize: 12, overflow: 'auto', maxHeight: 360 }}>
                  {JSON.stringify(menuPayload.data || menuPayload.text || menuPayload.raw, null, 2)}
                </pre>
              )}
            </section>
          )}
        </>
      )}

      {dropCartCount > 0 && (
        <Link to="/campus-drop" className="floating-cart-bar">
          <div>
            <strong>
              {dropCartCount} {dropCartCount === 1 ? 'dish' : 'dishes'} in {dropSlotId === 'lunch-1230' ? 'Lunch' : 'Dinner'} Drop
            </strong>
            <small>₹{dropCartTotal} all-in (incl. ₹7 drop fee + GST)</small>
          </div>
          <span style={{ fontWeight: 800 }}>GO TO CAMPUS DROP →</span>
        </Link>
      )}
    </div>
  );
}
