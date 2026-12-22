import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from './SafeImage';

const QUICK_SEARCHES = ['biryani', 'pizza', 'dosa', 'burger', 'thali', 'momos', 'north indian', 'desserts'];

function extractAddressesFromPayload(payload) {
  const list = [];
  const seen = new Set();

  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 12) return;
    if (Array.isArray(node)) {
      node.forEach((el) => walk(el, depth + 1));
      return;
    }
    const id = node.address_id ?? node.addressId ?? (node.address || node.formatted_address || node.annotation ? node.id : null);
    if (id && !node.cuisines && !node.avgRating) {
      const sid = String(id).trim();
      if (sid && !seen.has(sid)) {
        seen.add(sid);
        list.push({
          id: sid,
          label: node.annotation || node.label || node.address_type || 'Saved Address',
          text:
            node.formatted_address ||
            node.address ||
            node.address_line ||
            node.addressLine ||
            [node.flat_no, node.area, node.city].filter(Boolean).join(', ') ||
            sid,
        });
      }
      return;
    }
    Object.values(node).forEach((v) => {
      if (v && typeof v === 'object') walk(v, depth + 1);
    });
  };

  walk(payload?.data || payload?.raw);

  if (list.length === 0 && payload?.text) {
    const regex = /address[_]?id["']?\s*[:=]\s*["']?([A-Za-z0-9_-]{4,64})/gi;
    let match;
    while ((match = regex.exec(payload.text)) !== null) {
      const sid = match[1];
      if (!seen.has(sid)) {
        seen.add(sid);
        list.push({ id: sid, label: 'Address', text: sid });
      }
    }
  }
  return list;
}

/**
 * Reusable Live Swiggy MCP Browser (used on both `/live` and embedded inside `/campus-drop`).
 * Clicking a restaurant switches immediately to its categorized full menu view (no scrolling off-screen!).
 */
export default function LiveSwiggyBrowser({
  returnPath = '/live',
  onAddItem,
  addLabel = 'ADD',
  cartQtyMap = {},
  compact = false,
  onStatusChange,
}) {
  const { toast } = useApp();
  const menuTopRef = useRef(null);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const [status, setStatus] = useState({ loading: true, connected: false, tools: [] });
  const [addresses, setAddresses] = useState([]);
  const [addrPayload, setAddrPayload] = useState(null);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [query, setQuery] = useState('biryani');

  const [restaurants, setRestaurants] = useState([]);
  const [restPayload, setRestPayload] = useState(null);
  const [loadingRest, setLoadingRest] = useState(false);

  const [selectedRest, setSelectedRest] = useState(null);
  const [menuCategories, setMenuCategories] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [menuPage, setMenuPage] = useState(1);
  const [menuHasMore, setMenuHasMore] = useState(false);
  const [menuPayload, setMenuPayload] = useState(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [loadingMoreMenu, setLoadingMoreMenu] = useState(false);

  const [menuSearch, setMenuSearch] = useState('');
  const [menuVegOnly, setMenuVegOnly] = useState(false);
  const [menuMaxBudget, setMenuMaxBudget] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const [error, setError] = useState('');

  const runSearch = useCallback(async (addrId, term) => {
    setError('');
    setLoadingRest(true);
    setSelectedRest(null);
    setMenuItems([]);
    setMenuCategories([]);
    try {
      const params = new URLSearchParams({ query: String(term || 'biryani').trim() });
      if (addrId) params.set('addressId', addrId);
      const res = await apiFetch(`/api/swiggy/restaurants?${params.toString()}`);
      setRestPayload(res);
      setRestaurants(Array.isArray(res.restaurants) ? res.restaurants : []);
    } catch (err) {
      setError(err.message || 'Could not load live restaurants.');
    } finally {
      setLoadingRest(false);
    }
  }, []);

  const loadAddresses = useCallback(
    async (autoSearch = true) => {
      try {
        const res = await apiFetch('/api/swiggy/addresses');
        setAddrPayload(res);
        const list =
          Array.isArray(res.addresses) && res.addresses.length > 0
            ? res.addresses
            : extractAddressesFromPayload(res);
        setAddresses(list);
        if (list.length > 0) {
          const first = list[0].id;
          setSelectedAddressId((prev) => prev || first);
          if (autoSearch) await runSearch(first, 'biryani');
        }
      } catch (err) {
        setError(err.message || 'Could not fetch saved Swiggy addresses.');
      }
    },
    [runSearch]
  );

  const loadStatus = useCallback(async () => {
    try {
      const d = await apiFetch('/api/swiggy/status');
      setStatus({ loading: false, ...d });
      if (d.error) setError(d.error);
      onStatusChangeRef.current?.(Boolean(d.connected), d.tools || []);
      return d;
    } catch (err) {
      setStatus({ loading: false, connected: false, tools: [] });
      onStatusChangeRef.current?.(false, []);
      setError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadStatus().then((st) => {
      if (!cancelled && st?.connected) {
        loadAddresses(true);
      }
    });
    return () => {
      cancelled = true;
    };
    // Run once on mount; manual refreshes invoke loadAddresses directly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnect = () => {
    const origin = encodeURIComponent(window.location.origin);
    const rp = encodeURIComponent(returnPath);
    window.location.href = `/api/swiggy/connect?returnOrigin=${origin}&returnPath=${rp}`;
  };

  const handleDisconnect = async () => {
    await apiFetch('/api/swiggy/disconnect', { method: 'POST' });
    setStatus({ loading: false, connected: false, tools: [] });
    setAddresses([]);
    setRestaurants([]);
    setSelectedRest(null);
    setMenuItems([]);
    setMenuCategories([]);
    onStatusChange?.(false, []);
    toast('Disconnected Live Swiggy.');
  };

  const openRestaurantMenu = async (restaurant, page = 1, append = false) => {
    setError('');
    if (!append) {
      setSelectedRest(restaurant);
      setMenuItems([]);
      setMenuCategories([]);
      setMenuPayload(null);
      setMenuSearch('');
      setLoadingMenu(true);
      setTimeout(() => menuTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
    } else {
      setLoadingMoreMenu(true);
    }

    try {
      const params = new URLSearchParams({
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        page: String(page),
      });
      if (selectedAddressId) params.set('addressId', selectedAddressId);
      const res = await apiFetch(`/api/swiggy/menu?${params.toString()}`);
      setMenuPayload(res);

      const m = res.menu || { categories: [], items: [], hasMore: false, page };
      setMenuPage(m.page || page);
      setMenuHasMore(Boolean(m.hasMore));

      if (append) {
        setMenuItems((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...(m.items || []).filter((x) => !seen.has(x.id))];
        });
        setMenuCategories((prev) => [...prev, ...(m.categories || [])]);
      } else {
        setMenuItems(m.items || []);
        setMenuCategories(m.categories || []);
      }
    } catch (err) {
      setError(err.message || 'Could not load restaurant menu.');
    } finally {
      setLoadingMenu(false);
      setLoadingMoreMenu(false);
    }
  };

  const filteredCategories = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    const max = Number(menuMaxBudget);
    const source =
      menuCategories.length > 0
        ? menuCategories
        : menuItems.length > 0
        ? [{ name: 'Menu', items: menuItems }]
        : [];
    return source
      .map((cat) => ({
        ...cat,
        items: (cat.items || []).filter((item) => {
          if (menuVegOnly && !item.veg) return false;
          if (max > 0 && item.price > max) return false;
          if (q && !item.name.toLowerCase().includes(q) && !(item.description || '').toLowerCase().includes(q)) {
            return false;
          }
          return true;
        }),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [menuCategories, menuItems, menuSearch, menuVegOnly, menuMaxBudget]);

  if (status.loading) {
    return <div className="skeleton" style={{ height: 140 }} />;
  }

  if (!status.connected) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: '32px 20px' }}>
        {error && (
          <div className="error-banner" style={{ textAlign: 'left', marginBottom: 16 }}>
            {error}
          </div>
        )}
        <h3 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 800 }}>
          Connect Live Swiggy Restaurants
        </h3>
        <p style={{ margin: '0 auto 18px', maxWidth: 520, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          Verify your phone number once via Swiggy&apos;s official MCP OAuth screen to load{' '}
          <strong>real nearby restaurants and live menus</strong> right here.
        </p>
        <button type="button" className="btn btn-primary" onClick={handleConnect}>
          <ExternalLink size={16} /> Connect Live Swiggy
        </button>
      </div>
    );
  }

  return (
    <div ref={menuTopRef}>
      {/* Compact Connected Toolbar */}
      <div className="panel" style={{ padding: 16 }}>
        <form
          className="buddy-form"
          style={{ alignItems: 'flex-end' }}
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(selectedAddressId, query);
          }}
        >
          <div className="field" style={{ flex: '1 1 230px', marginBottom: 0 }}>
            <label>
              <MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />
              Swiggy Delivery Address
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={selectedAddressId}
                onChange={(e) => {
                  setSelectedAddressId(e.target.value);
                  if (e.target.value) runSearch(e.target.value, query);
                }}
                style={{ flex: 1 }}
              >
                {addresses.length === 0 && <option value="">No saved address found</option>}
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.text.slice(0, 44)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => loadAddresses(true)}
                title="Refresh addresses"
              >
                <RefreshCw size={14} />
              </button>
            </div>
          </div>

          <div className="field" style={{ flex: '1 1 200px', marginBottom: 0 }}>
            <label>Search live restaurants / dishes</label>
            <input
              type="text"
              placeholder="biryani, pizza, dosa, burger..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ height: 42 }} disabled={loadingRest}>
            <Search size={15} /> {loadingRest ? 'Loading...' : 'Search'}
          </button>

          <button
            type="button"
            className="btn btn-danger-outline"
            style={{ height: 42 }}
            onClick={handleDisconnect}
            title="Disconnect Live Swiggy"
          >
            <LogOut size={15} />
          </button>
        </form>

        <div className="city-chips" style={{ marginTop: 10 }}>
          {QUICK_SEARCHES.map((term) => (
            <button
              key={term}
              type="button"
              className={`city-chip ${query === term ? 'active' : ''}`}
              style={{ fontSize: 11.5, padding: '4px 10px' }}
              onClick={() => {
                setQuery(term);
                runSearch(selectedAddressId, term);
              }}
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {addresses.length === 0 && addrPayload && (
        <div className="panel">
          <div className="demo-note" style={{ marginTop: 0 }}>
            <strong>No saved address ID parsed from Swiggy.</strong> Showing raw response from <code>{addrPayload.toolUsed}</code>:
          </div>
          <pre style={{ marginTop: 10, background: '#f8fafc', border: '1px solid var(--border)', padding: 12, borderRadius: 10, fontSize: 11.5, overflow: 'auto', maxHeight: 260 }}>
            {JSON.stringify(addrPayload.data || addrPayload.text || addrPayload.raw, null, 2)}
          </pre>
        </div>
      )}

      {/* VIEW A: Dedicated Restaurant Menu View (opens immediately in front of user!) */}
      {selectedRest ? (
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ paddingLeft: 0, marginBottom: 6 }}
                onClick={() => setSelectedRest(null)}
              >
                <ArrowLeft size={15} /> Back to All Live Restaurants ({restaurants.length})
              </button>
              <h2 className="panel-title" style={{ margin: 0, fontSize: 22 }}>
                {selectedRest.name}
              </h2>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>
                {selectedRest.cuisines}
                {selectedRest.deliveryTime ? ` · ${selectedRest.deliveryTime}` : ''}
                {selectedRest.area ? ` · ${selectedRest.area}` : ''}
              </div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowRaw((r) => !r)}>
              <Code2 size={14} /> {showRaw ? 'Hide' : 'Raw'} JSON
            </button>
          </div>

          <div className="filter-bar" style={{ marginBottom: 14 }}>
            <div className="search-input-wrap" style={{ minWidth: 180 }}>
              <Search size={15} color="#7e808c" />
              <input
                type="text"
                placeholder="Search dishes in this menu..."
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
              />
            </div>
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
              placeholder="Max ₹"
              value={menuMaxBudget}
              onChange={(e) => setMenuMaxBudget(e.target.value)}
              className="filter-select"
              style={{ width: 96 }}
            />
          </div>

          {loadingMenu ? (
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="skeleton" style={{ height: 92 }} />
              <div className="skeleton" style={{ height: 92 }} />
              <div className="skeleton" style={{ height: 92 }} />
            </div>
          ) : filteredCategories.length > 0 ? (
            <>
              {filteredCategories.map((cat) => (
                <div key={cat.name} style={{ marginBottom: 18 }}>
                  <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                    {cat.name} ({cat.items.length})
                  </h3>
                  {cat.items.map((item) => {
                    const liveKey = `live-${item.id}`;
                    const qty = cartQtyMap[liveKey] || 0;
                    return (
                      <div key={item.id} className="campus-dish" style={{ paddingInline: 4 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                            <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                            {item.bestseller && <span className="tag-mini">Bestseller</span>}
                            {item.rating && <span className="stock-note">★ {item.rating}</span>}
                          </div>
                          <h4 className="dish-name" style={{ fontSize: 15.5, marginTop: 5 }}>
                            {item.name}
                          </h4>
                          <div className="dish-price">
                            {item.price > 0 ? `₹${item.price}` : 'Price unavailable'}
                          </div>
                          {item.description && <p className="dish-desc">{item.description}</p>}
                        </div>
                        <div className="dish-media">
                          <SafeImage src={item.image} alt={item.name} />
                          {onAddItem && item.price > 0 && (
                            <button
                              type="button"
                              className="add-control single"
                              onClick={() => onAddItem(selectedRest, item)}
                            >
                              {qty > 0 ? `ADDED (${qty})` : addLabel}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

              {menuHasMore && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ width: '100%' }}
                  disabled={loadingMoreMenu}
                  onClick={() => openRestaurantMenu(selectedRest, menuPage + 1, true)}
                >
                  {loadingMoreMenu ? 'Loading more dishes...' : 'Load More Categories from Swiggy'}
                </button>
              )}
            </>
          ) : (
            <div className="demo-note" style={{ marginTop: 0 }}>
              <strong>Swiggy returned a menu payload, but no dishes matched the current filter.</strong>
              <pre style={{ marginTop: 10, background: '#fff', border: '1px solid var(--border)', padding: 12, borderRadius: 8, fontSize: 11.5, overflow: 'auto', maxHeight: 320 }}>
                {JSON.stringify(menuPayload?.data || menuPayload?.text || menuPayload?.raw, null, 2)}
              </pre>
            </div>
          )}

          {showRaw && menuPayload && filteredCategories.length > 0 && (
            <pre style={{ marginTop: 14, background: '#f8fafc', border: '1px solid var(--border)', padding: 12, borderRadius: 10, fontSize: 11.5, overflow: 'auto', maxHeight: 320 }}>
              {JSON.stringify(menuPayload.data || menuPayload.text || menuPayload.raw, null, 2)}
            </pre>
          )}
        </div>
      ) : loadingRest ? (
        <div className={`rest-grid ${compact ? 'rest-grid-compact' : ''}`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 210 }} />
          ))}
        </div>
      ) : restaurants.length > 0 ? (
        /* VIEW B: Live Restaurants Grid */
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <strong style={{ fontSize: 15 }}>
              {restaurants.length} Live Restaurants near your Swiggy address
            </strong>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Tap any restaurant to open its menu</span>
          </div>
          <div className={`rest-grid ${compact ? 'rest-grid-compact' : ''}`}>
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                className="panel panel-link"
                style={{ marginBottom: 0, padding: 12, textAlign: 'left' }}
                onClick={() => openRestaurantMenu(r)}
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
                    Open Full Menu <ChevronRight size={14} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : restPayload ? (
        <div className="panel">
          <div className="demo-note" style={{ marginTop: 0 }}>
            Live response received via <code>{restPayload.toolUsed}</code>. Raw response:
          </div>
          <pre style={{ marginTop: 10, background: '#f8fafc', border: '1px solid var(--border)', padding: 12, borderRadius: 10, fontSize: 11.5, overflow: 'auto', maxHeight: 320 }}>
            {JSON.stringify(restPayload.data || restPayload.text || restPayload.raw, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
