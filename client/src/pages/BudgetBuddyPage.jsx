import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';
import '../styles/budgetBuddy.css';

const BUDGET_PRESETS = [150, 175, 200, 220];
const MOOD_PILLS = [
  { key: 'any', label: 'Any mood' },
  { key: 'filling', label: 'Filling' },
  { key: 'light', label: 'Light' },
  { key: 'protein', label: 'High Protein' },
  { key: 'fastest', label: 'Fastest' },
];
const PREFS_KEY = 'bb_prefs_v1';

function loadSavedPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      diet: ['any', 'veg', 'non-veg'].includes(parsed.diet) ? parsed.diet : 'veg',
      budget: Number(parsed.budget) >= 50 && Number(parsed.budget) <= 1000 ? Number(parsed.budget) : 150,
    };
  } catch {
    return null;
  }
}

export default function BudgetBuddyPage() {
  const { toast } = useApp();
  const navigate = useNavigate();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  const initialPrefs = useMemo(() => loadSavedPrefs(), []);

  // Step 1 inputs (remembers last budget, diet & shared Campus Drop fulfilment)
  const [slotId, setSlotId] = useState('dinner-2030');
  const [hostelId, setHostelId] = useState('hostel-a');
  const [fulfillment, setFulfillment] = useState(
    () => localStorage.getItem('campus_fulfillment') || 'DROP'
  );
  const [timeTier] = useState(() => localStorage.getItem('campus_time_tier') || 'auto');
  const [demandTier] = useState(() => localStorage.getItem('campus_demand_tier') || 'auto');
  const [diet, setDiet] = useState(initialPrefs?.diet || 'veg');
  const [budget, setBudget] = useState(initialPrefs?.budget || 150);
  const [mood, setMood] = useState('any');
  const [query, setQuery] = useState('');

  // Step 2 results
  const [result, setResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);

  // Step 3 confirm & order
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [placing, setPlacing] = useState(false);

  // Optional weekly budget & conversion stats
  const [weeklyStatus, setWeeklyStatus] = useState({
    weeklyBudget: null,
    spentThisWeek: 0,
    remainingThisWeek: null,
    overWeeklyBy: 0,
    weeklyOrderCount: 0,
  });
  const [weeklyInput, setWeeklyInput] = useState('');
  const [savingWeekly, setSavingWeekly] = useState(false);
  const [stats, setStats] = useState({
    totalSearches: 0,
    addToCartTaps: 0,
    ordersConverted: 0,
    searchToOrderRate: 0,
  });

  const loadInitial = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        slotId,
        fulfillment,
        hostelId,
        timeTier,
        demandTier,
      }).toString();
      const [ov, buddyStats] = await Promise.all([
        apiFetch(`/api/campus/overview?${qs}`),
        apiFetch('/api/campus/budget-buddy/stats'),
      ]);
      setOverview(ov);
      if (buddyStats.weeklyBudgetStatus) {
        setWeeklyStatus(buddyStats.weeklyBudgetStatus);
        if (buddyStats.weeklyBudgetStatus.weeklyBudget) {
          setWeeklyInput(String(buddyStats.weeklyBudgetStatus.weeklyBudget));
        }
      }
      if (buddyStats.stats) setStats(buddyStats.stats);
    } catch (err) {
      toast(err.message || 'Could not load Budget Buddy.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, slotId, fulfillment, hostelId, timeTier, demandTier]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ diet, budget }));
    } catch {
      // ignore storage errors
    }
  }, [diet, budget]);

  const runSearch = useCallback(
    async ({
      nextBudget = budget,
      nextDiet = diet,
      nextMood = mood,
      nextQuery = query,
      nextSlotId = slotId,
      nextFulfillment = fulfillment,
      trackSearch = true,
    } = {}) => {
      const normalizedBudget = Number(nextBudget) || 150;
      lastSearchedRef.current = { budget: normalizedBudget, diet: nextDiet, slotId: nextSlotId };
      setSearching(true);
      try {
        const data = await apiFetch('/api/campus/budget-buddy', {
          method: 'POST',
          body: {
            query: nextQuery,
            slotId: nextSlotId,
            diet: nextDiet,
            budget: normalizedBudget,
            mood: nextMood,
            trackSearch,
            fulfillmentMethod: nextFulfillment,
            hostelId,
            timeTier,
            demandTier,
          },
        });
        setResult(data);
        setShowAllMatches(false);
        if (data.weeklyBudgetStatus) setWeeklyStatus(data.weeklyBudgetStatus);
        if (data.stats) setStats(data.stats);
      } catch (err) {
        toast(err.message || 'Could not fetch recommendations.', 'error');
      } finally {
        setSearching(false);
      }
    },
    [budget, diet, mood, query, slotId, fulfillment, hostelId, timeTier, demandTier, toast]
  );

  const handleFulfillmentChange = async (method) => {
    setFulfillment(method);
    localStorage.setItem('campus_fulfillment', method);
    const updatedCart = await apiFetch('/api/campus/cart/context', {
      method: 'PATCH',
      body: { slotId, fulfillmentMethod: method, hostelId, timeTier, demandTier },
    }).catch(() => null);
    if (updatedCart) {
      setOverview((prev) =>
        prev ? { ...prev, carts: { ...prev.carts, [slotId]: updatedCart } } : prev
      );
    }
    runSearch({ nextFulfillment: method, trackSearch: false });
  };

  const lastSearchedRef = useRef({ budget: null, diet: null, slotId: null });

  // Silent initial preview (does not inflate search-to-order metric)
  useEffect(() => {
    if (!loading && overview) {
      runSearch({ trackSearch: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, slotId]);

  // Auto-refresh meals smoothly when dragging the budget slider or typing a new budget
  useEffect(() => {
    if (loading || !overview) return;
    const numericBudget = Number(budget);
    if (!Number.isFinite(numericBudget) || numericBudget < 50 || numericBudget > 1000) return;
    if (lastSearchedRef.current.budget === numericBudget) return;
    const timer = setTimeout(() => {
      runSearch({ nextBudget: numericBudget, trackSearch: false });
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budget, loading, overview]);

  const activeSlot = useMemo(
    () => overview?.slots?.find((s) => s.id === slotId) || overview?.slots?.[1],
    [overview, slotId]
  );

  const activeCart = overview?.carts?.[slotId] || {
    items: [],
    bill: { itemCount: 0, itemTotal: 0, studentFee: 0, gst: 0, toPay: 0, studentSavings: 0 },
  };

  const cartQtyMap = useMemo(() => {
    const map = {};
    for (const item of activeCart.items || []) map[item.itemId] = item.quantity;
    return map;
  }, [activeCart]);

  const confirmAndAdd = async (itemId) => {
    try {
      const updated = await apiFetch('/api/campus/cart/items', {
        method: 'POST',
        body: {
          slotId,
          hostelId,
          fulfillmentMethod: fulfillment,
          timeTier,
          demandTier,
          itemId,
          quantity: 1,
          source: 'budget-buddy',
        },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [slotId]: updated },
      }));
      const freshStats = await apiFetch('/api/campus/budget-buddy/stats').catch(() => null);
      if (freshStats?.stats) setStats(freshStats.stats);
      toast('Added to your slot cart! Review & place order on the right.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const updateQty = async (itemId, quantity) => {
    try {
      const updated = await apiFetch(`/api/campus/cart/items/${itemId}`, {
        method: 'PATCH',
        body: { slotId, quantity },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [slotId]: updated },
      }));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handlePlaceOrder = async () => {
    if (!activeCart.items.length) return;
    setPlacing(true);
    try {
      const data = await apiFetch('/api/campus/orders', {
        method: 'POST',
        body: {
          slotId,
          hostelId,
          fulfillmentMethod: fulfillment,
          timeTier,
          demandTier,
          paymentMethod,
        },
      });
      await loadInitial();
      toast(`Order confirmed! Bag Code: ${data.order.bagCode}`, 'success');
      navigate(`/campus-drop/orders/${data.order.id}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPlacing(false);
    }
  };

  const saveWeeklyBudget = async (amount) => {
    setSavingWeekly(true);
    try {
      const data = await apiFetch('/api/campus/budget-buddy/settings', {
        method: 'PUT',
        body: { weeklyBudget: amount },
      });
      setWeeklyStatus(data.weeklyBudgetStatus);
      setWeeklyInput(amount === null ? '' : String(amount));
      toast(amount === null ? 'Weekly budget cleared.' : `Optional weekly budget set to ₹${amount}.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingWeekly(false);
    }
  };

  const renderOptionCard = (item, isClosest = false) => {
    const qty = cartQtyMap[item.id] || 0;
    const saved = Math.max(0, Number(budget) - item.priceBreakdown.allInTotal);

    return (
      <article key={item.id} className={`bb-card ${isClosest ? 'closest' : ''}`}>
        <div className="bb-card-badge-row">
          <span className={`bb-tag ${isClosest ? 'closest' : 'match'}`}>
            {isClosest ? `+₹${item.overBudgetBy} over budget` : saved > 0 ? `Saves ₹${saved}` : 'Within budget'}
          </span>
          <span className="bb-card-stock">
            {item.remainingStock} left · {item.onTimeRate}% on-time
          </span>
        </div>

        <div className="bb-card-head">
          <SafeImage src={item.image} alt={item.name} />
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
              <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
              <span className="bb-rest-name">{item.restaurantName}</span>
            </div>
            <div className="bb-dish-name">{item.name}</div>
          </div>
        </div>

        {/* Food, fees, and total shown together */}
        <div className="bb-price-box">
          <div className="bb-price-row">
            <span>Food</span>
            <span>₹{item.priceBreakdown.mealPrice}</span>
          </div>
          <div className="bb-price-row">
            <span>Drop fee</span>
            <span>₹{item.priceBreakdown.studentFee}</span>
          </div>
          <div className="bb-price-row">
            <span>GST (5%)</span>
            <span>₹{item.priceBreakdown.gst}</span>
          </div>
          <div className="bb-price-total">
            <span>All-in total</span>
            <span>₹{item.priceBreakdown.allInTotal}</span>
          </div>
          {item.priceBreakdown.dropSavings > 0 && (
            <div style={{ marginTop: 4, fontSize: 11, fontWeight: 700, color: 'var(--veg-ink)' }}>
              vs ₹{item.priceBreakdown.soloAllInTotal} solo · saves ₹{item.priceBreakdown.dropSavings}
            </div>
          )}
        </div>

        <div className={`bb-reason ${isClosest ? 'closest' : ''}`}>{item.reason}</div>

        {qty > 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--veg-ink)' }}>
              In cart ({qty})
            </span>
            <div className="bb-qty-ctrl">
              <button type="button" onClick={() => updateQty(item.id, qty - 1)} aria-label="Decrease quantity">
                −
              </button>
              <span>{qty}</span>
              <button type="button" onClick={() => updateQty(item.id, qty + 1)} aria-label="Increase quantity">
                +
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={`btn ${isClosest ? 'btn-outline' : 'btn-primary'}`}
            style={{ width: '100%', padding: '9px 12px', fontSize: 13 }}
            onClick={() => confirmAndAdd(item.id)}
          >
            {isClosest ? `Confirm & Add (₹${item.priceBreakdown.allInTotal})` : `Confirm & Add`}
          </button>
        )}
      </article>
    );
  };

  if (loading || !overview) {
    return (
      <div className="container bb-page" style={{ paddingTop: 24 }}>
        <div className="skeleton" style={{ height: 170, marginBottom: 18 }} />
        <div className="skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  const weeklyPct =
    weeklyStatus.weeklyBudget && weeklyStatus.weeklyBudget > 0
      ? Math.min(100, Math.round((weeklyStatus.spentThisWeek / weeklyStatus.weeklyBudget) * 100))
      : 0;

  return (
    <div className="container bb-page">
      {/* Hero */}
      <section className="bb-hero">
        <div className="bb-hero-top">
          <div>
            <div className="bb-eyebrow">
              <Sparkles size={13} /> Budget Buddy
            </div>
            <h1 className="bb-title">
              What can I eat now <span>within my budget?</span>
            </h1>
            <p className="bb-subtitle">
              Real all-in prices — food, ₹7 drop fee, and GST together. Hard-filtered by your diet,
              in-stock availability, and budget before ranking. Nothing is ever ordered without your tap.
            </p>
          </div>

          <div className="bb-kpi-pill">
            <div className="bb-kpi-label">
              <TrendingUp size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Search → Order
            </div>
            <div className="bb-kpi-value">{stats.searchToOrderRate}%</div>
            <div className="bb-kpi-sub">
              {stats.ordersConverted} order{stats.ordersConverted === 1 ? '' : 's'} from {stats.totalSearches} search
              {stats.totalSearches === 1 ? '' : 'es'}
            </div>
          </div>
        </div>
      </section>

      {/* Full-width Controls above the 2-column grid */}
      <section className="bb-controls-card">
            <div className="bb-section-title">
              <h2>Set your budget &amp; diet</h2>
              <Link to="/campus-drop" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--brand-ink)' }}>
                View full Campus Drop <ArrowRight size={13} style={{ verticalAlign: 'middle' }} />
              </Link>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch({ trackSearch: true });
              }}
            >
              <div className="bb-controls-grid">
                <div>
                  <div className="bb-field-label">
                    <span>Max all-in budget</span>
                    <span style={{ color: 'var(--brand-ink)' }}>₹{budget}</span>
                  </div>
                  <div className="bb-budget-row">
                    <input
                      type="range"
                      min={80}
                      max={300}
                      step={5}
                      value={Math.min(300, Math.max(80, budget || 150))}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="bb-slider"
                      aria-label="Max all-in budget slider"
                    />
                    <input
                      type="number"
                      min={50}
                      max={1000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="bb-budget-num"
                      aria-label="Max all-in budget input"
                    />
                  </div>
                  <div className="bb-chips">
                    {BUDGET_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        className="buddy-chip"
                        style={
                          budget === amt
                            ? { background: 'var(--brand-soft)', borderColor: 'var(--brand)', color: 'var(--brand-ink)' }
                            : undefined
                        }
                        onClick={() => {
                          setBudget(amt);
                          runSearch({ nextBudget: amt, trackSearch: true });
                        }}
                      >
                        ₹{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="bb-field-label">
                    <span>Fulfilment choice</span>
                    <span>Live all-in pricing</span>
                  </div>
                  <div className="bb-diet-group">
                    {[
                      ['PICKUP', 'Self-pickup'],
                      ['DROP', 'Campus Drop'],
                      ['DELIVERY', 'Delivery'],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`bb-diet-btn ${fulfillment === key ? 'active' : ''}`}
                        onClick={() => handleFulfillmentChange(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="bb-field-label" style={{ marginTop: 12 }}>
                    <span>Diet preference</span>
                    <span>Filtered before ranking</span>
                  </div>
                  <div className="bb-diet-group">
                    <button
                      type="button"
                      className={`bb-diet-btn ${diet === 'any' ? 'active' : ''}`}
                      onClick={() => {
                        setDiet('any');
                        runSearch({ nextDiet: 'any', trackSearch: true });
                      }}
                    >
                      Any
                    </button>
                    <button
                      type="button"
                      className={`bb-diet-btn veg ${diet === 'veg' ? 'active' : ''}`}
                      onClick={() => {
                        setDiet('veg');
                        runSearch({ nextDiet: 'veg', trackSearch: true });
                      }}
                    >
                      <span className="diet-mark" /> Veg
                    </button>
                    <button
                      type="button"
                      className={`bb-diet-btn non-veg ${diet === 'non-veg' ? 'active' : ''}`}
                      onClick={() => {
                        setDiet('non-veg');
                        runSearch({ nextDiet: 'non-veg', trackSearch: true });
                      }}
                    >
                      <span className="diet-mark non-veg" /> Non-Veg
                    </button>
                  </div>
                </div>
              </div>

              <div className="bb-search-row">
                <input
                  className="buddy-input"
                  placeholder='Optional craving (e.g. "high protein", "light", "biryani")...'
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <select
                  className="bb-slot-select"
                  value={slotId}
                  onChange={(e) => setSlotId(e.target.value)}
                  aria-label="Drop slot"
                >
                  {(overview.slots || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.dropTime})
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-primary" disabled={searching}>
                  {searching ? 'Finding...' : 'Find meals'}
                </button>
              </div>

              <div className="bb-chips" aria-label="Mood filters">
                {MOOD_PILLS.map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className="buddy-chip"
                    style={
                      mood === pill.key
                        ? { background: 'var(--brand-soft)', borderColor: 'var(--brand)', color: 'var(--brand-ink)' }
                        : undefined
                    }
                    onClick={() => {
                      setMood(pill.key);
                      runSearch({ nextMood: pill.key, trackSearch: true });
                    }}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </form>

            <div className="bb-rules-row">
              <span>
                <ShieldCheck size={14} color="#1ba672" /> Diet, stock &amp; budget filtered first
              </span>
              <span>
                <CheckCircle2 size={14} color="#1ba672" /> Food + ₹7 fee + GST shown together
              </span>
              <span>
                <Wallet size={14} color="#fc8019" /> Weekly budget is optional · tap required to order
              </span>
            </div>
          </section>

      <div className="bb-layout">
        {/* Left: Results (6 picks in 2 balanced rows by default, with See all toggle) */}
        <div>
          <section className="bb-controls-card" style={{ marginBottom: 0 }}>
            <div className="bb-section-title">
              <h2>
                {showAllMatches
                  ? `All ${result?.allSuggestions?.length || 0} matching options (${activeSlot?.label})`
                  : `Options within your budget (${activeSlot?.label})`}
              </h2>
              {result && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                    {result.totalMatches} exact match{result.totalMatches === 1 ? '' : 'es'} under ₹
                    {result.parsedQuery?.maxBudget || budget}
                  </span>
                  {result.allSuggestions?.length > 6 && (
                    <button
                      type="button"
                      className="buddy-chip"
                      onClick={() => setShowAllMatches((v) => !v)}
                    >
                      {showAllMatches ? 'Show top 6' : `See all ${result.allSuggestions.length}`}
                    </button>
                  )}
                </div>
              )}
            </div>

            {result && (
              <>
                <div className={`bb-status-banner ${result.fewOptionsUnderBudget ? 'warn' : ''}`} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px' }}>
                    {result.fewOptionsUnderBudget ? (
                      <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                    ) : (
                      <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                    )}
                    <span>{result.message}</span>
                  </div>
                  {result.fewOptionsUnderBudget && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '6px 12px', fontSize: 12, background: '#fff', whiteSpace: 'nowrap' }}
                      onClick={() => {
                        const bumped = Math.min(1000, (Number(result.parsedQuery?.maxBudget || budget) || 150) + 20);
                        setBudget(bumped);
                        runSearch({ nextBudget: bumped, trackSearch: true });
                      }}
                    >
                      Try ₹{Math.min(1000, (Number(result.parsedQuery?.maxBudget || budget) || 150) + 20)}
                    </button>
                  )}
                </div>

                {result.filterStats && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 12 }}>
                    Checked <strong>{result.filterStats.totalChecked}</strong> dishes
                    {(() => {
                      const parts = [];
                      if (result.filterStats.outOfStock > 0) parts.push(`${result.filterStats.outOfStock} sold out`);
                      if (result.filterStats.filteredByDiet > 0) parts.push(`${result.filterStats.filteredByDiet} wrong diet`);
                      if (result.filterStats.overBudget > 0) parts.push(`${result.filterStats.overBudget} over budget`);
                      return parts.length > 0 ? ` · hid ${parts.join(', ')}` : '';
                    })()}
                  </div>
                )}

                {result.suggestions?.length > 0 && (
                  <>
                    <div className="bb-results-grid">
                      {(showAllMatches
                        ? result.allSuggestions || result.suggestions
                        : (result.allSuggestions || result.suggestions).slice(0, 6)
                      ).map((item) => renderOptionCard(item, false))}
                    </div>
                    {result.allSuggestions?.length > 6 && (
                      <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: '8px 18px', fontSize: 13 }}
                          onClick={() => setShowAllMatches((v) => !v)}
                        >
                          {showAllMatches
                            ? 'Show top 6 picks only'
                            : `Show all ${result.allSuggestions.length} matching options`}
                        </button>
                      </div>
                    )}
                  </>
                )}

                {result.closestAlternatives?.length > 0 && (
                  <div className="bb-closest-section">
                    <div className="bb-closest-heading">
                      <AlertTriangle size={15} />
                      Closest options (above your ₹{result.parsedQuery?.maxBudget || budget} budget — clearly marked)
                    </div>
                    <div className="bb-results-grid">
                      {result.closestAlternatives.map((item) => renderOptionCard(item, true))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Right: Confirm & Order + Optional Weekly Budget */}
        <aside className="bb-side-stack">
          <div className="bb-panel">
            <div className="bb-panel-title">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <ShoppingBag size={17} color="#fc8019" /> Confirm &amp; order
              </h3>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                {activeCart.items.length} item{activeCart.items.length === 1 ? '' : 's'}
              </span>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label className="bb-field-label" htmlFor="bb-hostel-select" style={{ marginBottom: 5 }}>
                Hostel Drop Gate
              </label>
              <select
                id="bb-hostel-select"
                className="bb-slot-select"
                style={{ width: '100%' }}
                value={hostelId}
                onChange={(e) => setHostelId(e.target.value)}
              >
                {(overview.hostels || []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} · {h.dropRack}
                  </option>
                ))}
              </select>
            </div>

            {activeCart.items.length === 0 ? (
              <div className="bb-cart-empty">
                Tap <strong>Confirm &amp; Add</strong> on any option to review it here before ordering.
              </div>
            ) : (
              <>
                <div>
                  {activeCart.items.map((item) => (
                    <div key={item.itemId} className="bb-cart-item">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, lineHeight: 1.2 }}>{item.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {item.restaurantName} · ₹{item.price * item.quantity}
                        </div>
                      </div>
                      <div className="bb-qty-ctrl">
                        <button type="button" onClick={() => updateQty(item.itemId, item.quantity - 1)}>
                          −
                        </button>
                        <span>{item.quantity}</span>
                        <button type="button" onClick={() => updateQty(item.itemId, item.quantity + 1)}>
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="bb-price-box" style={{ marginTop: 12 }}>
                  <div className="bb-price-row">
                    <span>Food total</span>
                    <span>₹{activeCart.bill.itemTotal}</span>
                  </div>
                  <div className="bb-price-row">
                    <span>Drop fee</span>
                    <span>₹{activeCart.bill.studentFee}</span>
                  </div>
                  <div className="bb-price-row">
                    <span>GST (5%)</span>
                    <span>₹{activeCart.bill.gst}</span>
                  </div>
                  <div className="bb-price-total">
                    <span>TO PAY</span>
                    <span>₹{activeCart.bill.toPay}</span>
                  </div>
                  {activeCart.bill.studentSavings > 0 && (
                    <div style={{ marginTop: 5, fontSize: 11.5, fontWeight: 700, color: 'var(--veg-ink)' }}>
                      Saves ₹{activeCart.bill.studentSavings} vs solo delivery
                    </div>
                  )}
                  {weeklyStatus.weeklyBudget !== null && (
                    <div
                      style={{
                        marginTop: 5,
                        fontSize: 11.5,
                        fontWeight: 700,
                        color:
                          weeklyStatus.remainingThisWeek !== null && activeCart.bill.toPay <= weeklyStatus.remainingThisWeek
                            ? 'var(--veg-ink)'
                            : '#b45309',
                      }}
                    >
                      {weeklyStatus.remainingThisWeek !== null && activeCart.bill.toPay <= weeklyStatus.remainingThisWeek
                        ? `Fits your ₹${weeklyStatus.remainingThisWeek} left this week`
                        : `Puts you ₹${Math.max(
                            0,
                            activeCart.bill.toPay - (weeklyStatus.remainingThisWeek || 0) + (weeklyStatus.overWeeklyBy || 0)
                          )} over your optional weekly budget`}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, marginTop: 12, marginBottom: 12 }}>
                  {['UPI', 'CARD', 'WALLET'].map((method) => (
                    <button
                      key={method}
                      type="button"
                      className={`bb-diet-btn ${paymentMethod === method ? 'active' : ''}`}
                      style={{ flex: 1, padding: '7px 6px', fontSize: 12 }}
                      onClick={() => setPaymentMethod(method)}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  disabled={placing}
                  onClick={handlePlaceOrder}
                >
                  {placing ? 'Placing order...' : `Place Drop Order · ₹${activeCart.bill.toPay}`}
                </button>
              </>
            )}
          </div>

          {/* Optional Weekly Budget Tracker */}
          <div className="bb-panel">
            <div className="bb-panel-title">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Wallet size={17} color="#1ba672" /> Weekly budget
              </h3>
              <span className="bb-tag match">Optional</span>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.45 }}>
              Track your Campus Drop spend for the last 7 days. Completely optional and never blocks an order.
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="number"
                min={100}
                max={10000}
                className="buddy-input"
                style={{ minWidth: 0, padding: '9px 10px', fontSize: 13.5 }}
                placeholder="e.g. 1000"
                value={weeklyInput}
                onChange={(e) => setWeeklyInput(e.target.value)}
                aria-label="Optional weekly budget"
              />
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '8px 12px', fontSize: 12.5 }}
                disabled={savingWeekly || !weeklyInput}
                onClick={() => saveWeeklyBudget(Number(weeklyInput))}
              >
                Save
              </button>
              {weeklyStatus.weeklyBudget !== null && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: '8px 10px', fontSize: 12 }}
                  disabled={savingWeekly}
                  onClick={() => saveWeeklyBudget(null)}
                >
                  Clear
                </button>
              )}
            </div>

            {weeklyStatus.weeklyBudget !== null ? (
              <div style={{ marginTop: 10 }}>
                <div className="bb-weekly-meter">
                  <div
                    className={`bb-weekly-fill ${weeklyStatus.overWeeklyBy > 0 ? 'over' : ''}`}
                    style={{ width: `${weeklyPct}%` }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                  <span>Spent: ₹{weeklyStatus.spentThisWeek}</span>
                  <span style={{ color: weeklyStatus.overWeeklyBy > 0 ? 'var(--non-veg)' : 'var(--veg-ink)' }}>
                    {weeklyStatus.overWeeklyBy > 0
                      ? `₹${weeklyStatus.overWeeklyBy} over`
                      : `₹${weeklyStatus.remainingThisWeek} left`}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                  {weeklyStatus.weeklyOrderCount} drop order{weeklyStatus.weeklyOrderCount === 1 ? '' : 's'} in last 7 days
                </div>
              </div>
            ) : (
              <div style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Spent this week: ₹{weeklyStatus.spentThisWeek} ({weeklyStatus.weeklyOrderCount} order
                {weeklyStatus.weeklyOrderCount === 1 ? '' : 's'})
              </div>
            )}

            <div style={{ marginTop: 10, paddingTop: 9, borderTop: '1px dashed var(--border)' }}>
              <Link to="/campus-drop/plans" style={{ fontSize: 12, fontWeight: 800, color: 'var(--brand-ink)' }}>
                Lock in lower per-meal prices with Weekly / Monthly Meal Plans →
              </Link>
            </div>
          </div>

          {/* Balanced sidebar value summary */}
          <div className="bb-panel">
            <div className="bb-panel-title" style={{ marginBottom: 8 }}>
              <h3>Why Budget Buddy</h3>
            </div>
            <div className="bb-value-list">
              <div className="bb-value-item">
                <span className="bb-value-role">For Students</span>
                <span className="bb-value-text">Fast choice with no price surprise.</span>
              </div>
              <div className="bb-value-item">
                <span className="bb-value-role">For Restaurants</span>
                <span className="bb-value-text">Affordable items get found.</span>
              </div>
              <div className="bb-value-item">
                <span className="bb-value-role">For Swiggy</span>
                <span className="bb-value-text">More completed orders.</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
