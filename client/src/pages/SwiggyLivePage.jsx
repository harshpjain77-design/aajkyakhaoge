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

function findFirstArray(node, matcher, depth = 0) {
  if (!node || depth > 5) return [];
  if (Array.isArray(node)) {
    if (node.length > 0 && node.some((item) => item && typeof item === 'object' && matcher(item))) {
      return node;
    }
    for (const el of node) {
      const found = findFirstArray(el, matcher, depth + 1);
      if (found.length > 0) return found;
    }
    return [];
  }
  if (typeof node === 'object') {
    for (const val of Object.values(node)) {
      const found = findFirstArray(val, matcher, depth + 1);
      if (found.length > 0) return found;
    }
  }
  return [];
}

function normalizeAddresses(data) {
  const arr = findFirstArray(
    data,
    (o) =>
      ('address_id' in o || 'addressId' in o || 'id' in o) &&
      ('address' in o || 'address_line' in o || 'annotation' in o || 'formatted_address' in o)
  );
  return arr.map((a, idx) => ({
    id: String(a.address_id ?? a.addressId ?? a.id ?? idx),
    label: a.annotation || a.label || a.address_type || 'Saved Address',
    text: a.formatted_address || a.address || a.address_line || a.addressLine || JSON.stringify(a),
  }));
}

function normalizeRestaurants(data) {
  const arr = findFirstArray(
    data,
    (o) =>
      ('name' in o || 'restaurant_name' in o || 'restaurantName' in o) &&
      ('id' in o ||
        'restaurant_id' in o ||
        'restaurantId' in o ||
        'cuisines' in o ||
        'avgRating' in o ||
        'avg_rating' in o ||
        'rating' in o)
  );
  return arr
    .filter((o) => !('price' in o && !('cuisines' in o)))
    .map((r, idx) => ({
      id: String(r.restaurant_id ?? r.restaurantId ?? r.id ?? idx),
      name: r.name || r.restaurant_name || r.restaurantName || 'Restaurant',
      rating: r.avgRating ?? r.avg_rating ?? r.rating ?? null,
      cuisines: Array.isArray(r.cuisines)
        ? r.cuisines.join(', ')
        : typeof r.cuisines === 'string'
        ? r.cuisines
        : '',
      deliveryTime: r.sla?.deliveryTime ?? r.delivery_time ?? r.slaString ?? r.deliveryTime ?? '',
      area: r.areaName ?? r.area ?? r.locality ?? '',
      image:
        r.imageUrl ||
        r.image_url ||
        (r.cloudinaryImageId
          ? `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_660/${r.cloudinaryImageId}`
          : ''),
    }));
}

function normalizeMenuItems(data) {
  const arr = findFirstArray(
    data,
    (o) =>
      ('name' in o || 'item_name' in o) &&
      ('price' in o || 'defaultPrice' in o || 'finalPrice' in o || 'price_in_rupees' in o)
  );
  return arr.slice(0, 80).map((m, idx) => {
    let price = m.price_in_rupees ?? m.finalPrice ?? m.defaultPrice ?? m.price ?? 0;
    if (typeof price === 'number' && price > 1000 && !('price_in_rupees' in m)) {
      price = Math.round(price / 100);
    }
    return {
      id: String(m.id ?? m.item_id ?? idx),
      name: m.name || m.item_name || 'Dish',
      description: m.description || '',
      price: Number(price) || 0,
      veg:
        m.isVeg === 1 ||
        m.isVeg === true ||
        m.veg === true ||
        String(m.itemAttribute?.vegClassifier || '').toUpperCase() === 'VEG',
      category: m.category || '',
      image:
        m.imageUrl ||
        m.image_url ||
        (m.imageId
          ? `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_300/${m.imageId}`
          : ''),
    };
  });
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
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [query, setQuery] = useState('biryani');
  const [restaurantsPayload, setRestaurantsPayload] = useState(null);
  const [loadingRest, setLoadingRest] = useState(false);

  const [selectedRest, setSelectedRest] = useState(null);
  const [menuPayload, setMenuPayload] = useState(null);
  const [loadingMenu, setLoadingMenu] = useState(false);

  // Local Budget Filter on top of live Swiggy menus
  const [menuVegOnly, setMenuVegOnly] = useState(false);
  const [menuMaxBudget, setMenuMaxBudget] = useState('');

  const [showRaw, setShowRaw] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [error, setError] = useState('');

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

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiFetch('/api/swiggy/addresses');
      const list = normalizeAddresses(res.data || res.raw);
      setAddresses(list);
      if (list.length > 0) setSelectedAddressId((prev) => prev || list[0].id);
    } catch (err) {
      setError(err.message || 'Could not load Swiggy addresses.');
    }
  }, []);

  useEffect(() => {
    const flag = searchParams.get('swiggy');
    const msg = searchParams.get('message');
    if (flag === 'connected') {
      toast('Connected to Live Swiggy MCP!', 'success');
      setSearchParams({}, { replace: true });
    } else if (flag === 'error') {
      setError(msg || 'Swiggy OAuth connection failed.');
      setSearchParams({}, { replace: true });
    }

    loadStatus().then((st) => {
      if (st?.connected) loadAddresses();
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
    setSelectedAddressId('');
    setRestaurantsPayload(null);
    setSelectedRest(null);
    setMenuPayload(null);
    toast('Disconnected Live Swiggy. Back to zero-auth mode.');
  };

  const handleSearchRestaurants = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setLoadingRest(true);
    setSelectedRest(null);
    setMenuPayload(null);
    try {
      const params = new URLSearchParams({ query: query.trim() || 'popular' });
      if (selectedAddressId) params.set('addressId', selectedAddressId);
      const data = await apiFetch(`/api/swiggy/restaurants?${params.toString()}`);
      setRestaurantsPayload(data);
    } catch (err) {
      setError(err.message || 'Could not search live restaurants.');
    } finally {
      setLoadingRest(false);
    }
  };

  const handleOpenMenu = async (restaurant) => {
    setSelectedRest(restaurant);
    setMenuPayload(null);
    setError('');
    setLoadingMenu(true);
    try {
      const params = new URLSearchParams({ restaurantId: restaurant.id });
      if (selectedAddressId) params.set('addressId', selectedAddressId);
      const data = await apiFetch(`/api/swiggy/menu?${params.toString()}`);
      setMenuPayload(data);
    } catch (err) {
      setError(err.message || 'Could not load live menu.');
    } finally {
      setLoadingMenu(false);
    }
  };

  const liveRestaurants = useMemo(
    () => (restaurantsPayload ? normalizeRestaurants(restaurantsPayload.data || restaurantsPayload.raw) : []),
    [restaurantsPayload]
  );

  const liveMenu = useMemo(() => {
    if (!menuPayload) return [];
    const base = normalizeMenuItems(menuPayload.data || menuPayload.raw);
    const max = Number(menuMaxBudget);
    return base.filter((m) => {
      if (menuVegOnly && !m.veg) return false;
      if (max > 0 && m.price > max) return false;
      return true;
    });
  }, [menuPayload, menuVegOnly, menuMaxBudget]);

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
              The rest of this app stays <strong>100% zero-auth</strong>. Optionally sign in via Swiggy&apos;s
              official MCP server (<code>mcp.swiggy.com/food</code>) with OAuth 2.1 + OTP to pull{' '}
              <strong>real nearby restaurants &amp; live menus</strong> for your demo.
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
            <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Zero Scraping · Best of Both</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Uses documented JSON-RPC 2.0 Streamable HTTP against the pre-whitelisted localhost
              callback (<code>/api/swiggy/callback</code>). Disconnect anytime to return to zero-auth mode.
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
          <form className="panel" onSubmit={handleSearchRestaurants}>
            <div className="buddy-form" style={{ alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: '1 1 250px', marginBottom: 0 }}>
                <label>
                  <MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />
                  Real Swiggy Saved Address
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select value={selectedAddressId} onChange={(e) => setSelectedAddressId(e.target.value)} style={{ flex: 1 }}>
                    {addresses.length === 0 && <option value="">No addresses parsed (click refresh)</option>}
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} — {a.text.slice(0, 48)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-outline btn-sm" onClick={loadAddresses} title="Reload Swiggy addresses">
                    <RefreshCw size={15} />
                  </button>
                </div>
              </div>

              <div className="field" style={{ flex: '1.2 1 250px', marginBottom: 0 }}>
                <label>Search real nearby restaurants / dishes</label>
                <input
                  type="text"
                  placeholder="Biryani, Pizza, Dosa, Dominos, Haldiram..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ height: 42 }} disabled={loadingRest}>
                <Search size={16} /> {loadingRest ? 'Searching...' : 'Search Live'}
              </button>
            </div>

            <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Results fetched directly from your authenticated Swiggy MCP session.
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowRaw((r) => !r)}>
                <Code2 size={14} /> {showRaw ? 'Hide' : 'Show'} Raw MCP Payload
              </button>
            </div>
          </form>

          {loadingRest && <div className="skeleton" style={{ height: 180, marginBottom: 20 }} />}

          {restaurantsPayload && !loadingRest && (
            <section style={{ marginBottom: 28 }}>
              <h2 className="section-title" style={{ marginBottom: 14 }}>
                Live Restaurants ({liveRestaurants.length})
              </h2>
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
                          View Live Menu <ChevronRight size={14} />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="panel">
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
                    Live response received via <code>{restaurantsPayload.toolUsed}</code>. Toggle{' '}
                    <strong>Show Raw MCP Payload</strong> to inspect the exact response format.
                  </p>
                </div>
              )}

              {showRaw && (
                <pre
                  style={{
                    marginTop: 14,
                    background: '#f8fafc',
                    color: '#0f172a',
                    border: '1px solid var(--border)',
                    padding: 16,
                    borderRadius: 12,
                    fontSize: 12,
                    overflow: 'auto',
                    maxHeight: 360,
                  }}
                >
                  {JSON.stringify(restaurantsPayload.data || restaurantsPayload.text || restaurantsPayload.raw, null, 2)}
                </pre>
              )}
            </section>
          )}

          {selectedRest && (
            <section className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                <h2 className="panel-title" style={{ margin: 0 }}>
                  Live Menu — {selectedRest.name}
                </h2>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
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
                      <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                      <h3 className="dish-name" style={{ marginTop: 6 }}>{item.name}</h3>
                      <div className="dish-price">{item.price > 0 ? `₹${item.price}` : 'Price in Swiggy payload'}</div>
                      {item.description && <p className="dish-desc">{item.description}</p>}
                    </div>
                    <div className="dish-media">
                      <SafeImage src={item.image} alt={item.name} />
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                  No menu items matched your filter, or inspect the response via <strong>Show Raw MCP Payload</strong>.
                </p>
              )}

              {showRaw && menuPayload && (
                <pre
                  style={{
                    marginTop: 14,
                    background: '#f8fafc',
                    color: '#0f172a',
                    border: '1px solid var(--border)',
                    padding: 16,
                    borderRadius: 12,
                    fontSize: 12,
                    overflow: 'auto',
                    maxHeight: 360,
                  }}
                >
                  {JSON.stringify(menuPayload.data || menuPayload.text || menuPayload.raw, null, 2)}
                </pre>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
