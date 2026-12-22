import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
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
      ('id' in o || 'restaurant_id' in o || 'restaurantId' in o || 'cuisines' in o || 'avgRating' in o || 'avg_rating' in o || 'rating' in o)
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
      costForTwo: r.costForTwo ?? r.cost_for_two ?? '',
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
  return arr.slice(0, 60).map((m, idx) => {
    let price = m.price_in_rupees ?? m.finalPrice ?? m.defaultPrice ?? m.price ?? 0;
    if (typeof price === 'number' && price > 1000 && !('price_in_rupees' in m)) {
      price = Math.round(price / 100);
    }
    return {
      id: String(m.id ?? m.item_id ?? idx),
      name: m.name || m.item_name || 'Dish',
      description: m.description || '',
      price,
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

  const [status, setStatus] = useState({ loading: true, connected: false, serverUrl: '', tools: [] });
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [query, setQuery] = useState('biryani');
  const [restaurantsPayload, setRestaurantsPayload] = useState(null);
  const [loadingRest, setLoadingRest] = useState(false);

  const [selectedRest, setSelectedRest] = useState(null);
  const [menuPayload, setMenuPayload] = useState(null);
  const [loadingMenu, setLoadingMenu] = useState(false);

  const [showRaw, setShowRaw] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const data = await apiFetch('/api/swiggy/status');
      setStatus({ loading: false, ...data });
      return data;
    } catch (err) {
      setStatus({ loading: false, connected: false, serverUrl: 'https://mcp.swiggy.com/food', tools: [] });
      setError(err.message);
      return null;
    }
  }, []);

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiFetch('/api/swiggy/addresses');
      const list = normalizeAddresses(res.data || res.raw);
      setAddresses(list);
      if (list.length > 0) {
        setSelectedAddressId((prev) => prev || list[0].id);
      }
    } catch (err) {
      setError(err.message || 'Could not load Swiggy addresses.');
    }
  }, []);

  useEffect(() => {
    const flag = searchParams.get('swiggy');
    const msg = searchParams.get('message');
    if (flag === 'connected') {
      toast('Connected to live Swiggy Food MCP!', 'success');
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
    toast('Disconnected Swiggy account.');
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
      setError(err.message || 'Could not fetch live menu.');
    } finally {
      setLoadingMenu(false);
    }
  };

  const liveRestaurants = restaurantsPayload ? normalizeRestaurants(restaurantsPayload.data || restaurantsPayload.raw) : [];
  const liveMenu = menuPayload ? normalizeMenuItems(menuPayload.data || menuPayload.raw) : [];

  return (
    <div className="container section" style={{ paddingBottom: 64 }}>
      <div
        className="panel"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 20,
          flexWrap: 'wrap',
          background: status.connected
            ? 'linear-gradient(135deg, #ecfdf5 0%, #ffffff 70%)'
            : 'linear-gradient(135deg, #fff5eb 0%, #ffffff 70%)',
          borderColor: status.connected ? '#a7f3d0' : 'var(--brand-border)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span
              className="status-pill"
              style={{
                background: status.connected ? '#dcfce7' : 'var(--brand-soft)',
                color: status.connected ? '#166534' : '#c2410c',
              }}
            >
              <Radio size={12} /> {status.connected ? 'LIVE SWIGGY MCP CONNECTED' : 'OFFICIAL SWIGGY MCP'}
            </span>
          </div>
          <h1 className="section-title" style={{ marginBottom: 6 }}>
            Real Swiggy Restaurants &amp; Menus
          </h1>
          <p className="section-subtitle" style={{ maxWidth: 680 }}>
            Connect directly to Swiggy&apos;s official MCP server (<code>https://mcp.swiggy.com/food</code>)
            using OAuth 2.1 + PKCE to fetch <strong>real nearby restaurants, addresses, and live menus</strong>{' '}
            for your location.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {status.connected ? (
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowTools((t) => !t)}
              >
                <Wrench size={16} /> Tools ({status.tools?.length || 0})
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={handleDisconnect}
              >
                <LogOut size={16} /> Disconnect
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={handleConnect}>
              <ExternalLink size={16} /> Connect Swiggy Account
            </button>
          )}
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {!status.connected && !status.loading && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 16,
            marginTop: 20,
          }}
        >
          <div className="panel" style={{ marginBottom: 0 }}>
            <ShieldCheck size={24} color="#1ba672" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px' }}>Official OAuth 2.1 + PKCE</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Sign in with your phone number &amp; OTP directly on Swiggy&apos;s official consent page.
              AajKyaKhaoge never sees your password or stores tokens on disk.
            </p>
          </div>
          <div className="panel" style={{ marginBottom: 0 }}>
            <CheckCircle2 size={24} color="#fc8019" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px' }}>Read-Only Safe Mode</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              This explorer allows browsing real addresses, restaurants, menus, and tracking — and
              blocks automatic order placement so you can never accidentally spend real money.
            </p>
          </div>
          <div className="panel" style={{ marginBottom: 0 }}>
            <Code2 size={24} color="#2563eb" style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 6px' }}>Zero Scraping</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Uses documented JSON-RPC 2.0 Streamable HTTP transport against Swiggy Builders Club&apos;s
              pre-whitelisted localhost callback (<code>/api/swiggy/callback</code>).
            </p>
          </div>
        </div>
      )}

      {showTools && status.connected && (
        <div className="panel">
          <h2 className="panel-title">
            <Wrench size={18} color="#fc8019" /> Discovered Live Swiggy MCP Tools
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: 10,
            }}
          >
            {(status.tools || []).map((t) => (
              <div
                key={t.name}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 12,
                  background: t.readOnly ? '#f8fafc' : '#fff7ed',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <code style={{ fontWeight: 700, fontSize: 12 }}>{t.name}</code>
                  <span style={{ fontSize: 10, fontWeight: 800, color: t.readOnly ? '#166534' : '#c2410c' }}>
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
            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1.2fr auto', alignItems: 'end' }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>
                  <MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />
                  Real Swiggy Address
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    value={selectedAddressId}
                    onChange={(e) => setSelectedAddressId(e.target.value)}
                    style={{ flex: 1 }}
                  >
                    {addresses.length === 0 && <option value="">No addresses parsed (tap refresh)</option>}
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} — {a.text.slice(0, 48)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: '0 12px' }}
                    onClick={loadAddresses}
                    title="Reload Swiggy addresses"
                  >
                    <RefreshCw size={15} />
                  </button>
                </div>
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label>Search real restaurants / dishes</label>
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
            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Results come straight from your authenticated Swiggy MCP session.
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ fontSize: 12, padding: '4px 10px' }}
                onClick={() => setShowRaw((r) => !r)}
              >
                <Code2 size={14} /> {showRaw ? 'Hide' : 'Show'} Raw MCP Payload
              </button>
            </div>
          </form>

          {loadingRest && <div className="skeleton" style={{ height: 180, marginBottom: 20 }} />}

          {restaurantsPayload && !loadingRest && (
            <section style={{ marginBottom: 32 }}>
              <h2 className="section-title" style={{ marginBottom: 14 }}>
                Live Restaurants ({liveRestaurants.length})
              </h2>
              {liveRestaurants.length > 0 ? (
                <div className="rest-grid">
                  {liveRestaurants.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="rest-card"
                      style={{
                        border: selectedRest?.id === r.id ? '2px solid var(--brand)' : '1px solid var(--border)',
                        background: '#fff',
                        padding: 10,
                        textAlign: 'left',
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
                        <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: 'var(--brand)', display: 'flex', alignItems: 'center', gap: 4 }}>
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
                    <strong>Show Raw MCP Payload</strong> below to inspect the exact response format.
                  </p>
                </div>
              )}

              {showRaw && (
                <pre
                  style={{
                    marginTop: 16,
                    background: '#0f172a',
                    color: '#e2e8f0',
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
              <h2 className="panel-title">Live Menu — {selectedRest.name}</h2>
              {loadingMenu ? (
                <div className="skeleton" style={{ height: 140 }} />
              ) : liveMenu.length > 0 ? (
                liveMenu.map((item) => (
                  <div key={item.id} className="dish-card">
                    <div>
                      <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                      <h3 className="dish-name" style={{ marginTop: 6 }}>{item.name}</h3>
                      <div className="dish-price">₹{item.price}</div>
                      {item.description && <p className="dish-desc">{item.description}</p>}
                    </div>
                    <div className="dish-media">
                      <SafeImage src={item.image} alt={item.name} />
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                  Menu response received via <code>{menuPayload?.toolUsed}</code>. Enable Raw MCP Payload to inspect.
                </p>
              )}

              {showRaw && menuPayload && (
                <pre
                  style={{
                    marginTop: 16,
                    background: '#0f172a',
                    color: '#e2e8f0',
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
