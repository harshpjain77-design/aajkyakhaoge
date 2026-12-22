import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  MapPin,
  Package,
  Radio,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';
import LiveSwiggyBrowser from '../components/LiveSwiggyBrowser';
import AllInFilterBar from '../components/AllInFilterBar';
import PriceChangeBanner from '../components/PriceChangeBanner';
import OverBudgetPanel from '../components/OverBudgetPanel';

const BUDDY_PROMPTS = [
  'Veg, under ₹150',
  'High protein under ₹165',
  'Light tiffin under ₹115',
  'Spicy biryani under ₹165',
];

export default function CampusDropPage() {
  const { toast } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState('dinner-2030');
  const [selectedHostelId, setSelectedHostelId] = useState('hostel-a');
  const [activeTab, setActiveTab] = useState('menu'); // menu | live | picks | vote | specials
  const [liveConnected, setLiveConnected] = useState(false);

  // Auto-open the Live Swiggy tab right inside Campus Drop when returning from OAuth!
  useEffect(() => {
    const flag = searchParams.get('swiggy');
    if (flag === 'connected') {
      setActiveTab('live');
      setLiveConnected(true);
      toast('Live Swiggy connected! Browse real nearby restaurants inside Campus Drop.', 'success');
      setSearchParams({}, { replace: true });
    } else if (flag === 'error') {
      toast(searchParams.get('message') || 'Could not connect Live Swiggy.', 'error');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, toast]);

  // Verify student modal
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyForm, setVerifyForm] = useState({
    email: 'student@campus.ac.in',
    collegeName: 'Demo Campus Institute',
    hostelId: 'hostel-a',
  });
  const [verifyError, setVerifyError] = useState('');

  // Budget Buddy
  const [buddyQuery, setBuddyQuery] = useState('Veg, under ₹150');
  const [buddyDiet, setBuddyDiet] = useState('auto');
  const [buddyBudget, setBuddyBudget] = useState(150);
  const [buddyResult, setBuddyResult] = useState(null);
  const [buddyLoading, setBuddyLoading] = useState(false);

  // Menu filters & All-In Checkout Filter state (Sections 6.1–6.5)
  const [vegOnly, setVegOnly] = useState(false);
  const [campusFulfillment, setCampusFulfillment] = useState(
    () => localStorage.getItem('campus_fulfillment') || 'DROP'
  );
  const [campusMaxTotal, setCampusMaxTotal] = useState(() => {
    const raw = localStorage.getItem('campus_max_all_in');
    const n = raw ? Number(raw) : null;
    return n && !Number.isNaN(n) && n > 0 ? Math.round(n) : null;
  });
  const [campusTimeTier, setCampusTimeTier] = useState(
    () => localStorage.getItem('campus_time_tier') || 'auto'
  );
  const [campusDemandTier, setCampusDemandTier] = useState(
    () => localStorage.getItem('campus_demand_tier') || 'auto'
  );
  const [priceChange, setPriceChange] = useState(null);
  const [priceConfirmed, setPriceConfirmed] = useState(false);

  const persistCampusPref = (key, val) => {
    if (val === null || val === undefined || val === '') localStorage.removeItem(key);
    else localStorage.setItem(key, String(val));
  };

  // Phase 2 data
  const [picks, setPicks] = useState([]);
  const [votesData, setVotesData] = useState({ totalVotes: 0, items: [] });
  const [specialsData, setSpecialsData] = useState({ rule: '', specials: [] });
  const [bundledSpecialId, setBundledSpecialId] = useState('');

  // Checkout inside separate slot cart
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [placing, setPlacing] = useState(false);

  const loadOverview = useCallback(async (overrides = {}) => {
    const params = new URLSearchParams({
      slotId: overrides.slotId || selectedSlotId,
      fulfillment: overrides.fulfillment || campusFulfillment,
      hostelId: overrides.hostelId || selectedHostelId,
      timeTier: overrides.timeTier || campusTimeTier,
      demandTier: overrides.demandTier || campusDemandTier,
    });
    const effMax = overrides.maxTotal !== undefined ? overrides.maxTotal : campusMaxTotal;
    if (effMax) params.set('maxTotal', String(effMax));

    try {
      const data = await apiFetch(`/api/campus/overview?${params.toString()}`);
      setOverview(data);
    } catch (err) {
      toast(err.message || 'Could not load Campus Drop.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, selectedSlotId, campusFulfillment, selectedHostelId, campusTimeTier, campusDemandTier, campusMaxTotal]);

  const loadPhase2 = useCallback(async () => {
    const [p, v, s] = await Promise.all([
      apiFetch('/api/campus/picks').catch(() => ({ picks: [] })),
      apiFetch('/api/campus/menu-votes').catch(() => ({ totalVotes: 0, items: [] })),
      apiFetch('/api/campus/closing-specials').catch(() => ({ rule: '', specials: [] })),
    ]);
    setPicks(p.picks || []);
    setVotesData(v);
    setSpecialsData(s);
  }, []);

  useEffect(() => {
    loadOverview();
    loadPhase2();
  }, [loadOverview, loadPhase2]);

  const activeSlot = useMemo(
    () => overview?.slots?.find((s) => s.id === selectedSlotId) || overview?.slots?.[1],
    [overview, selectedSlotId]
  );

  const activeCart = overview?.carts?.[selectedSlotId] || {
    items: [],
    bill: { itemCount: 0, itemTotal: 0, studentFee: 0, gst: 0, toPay: 0, studentSavings: 0 },
  };

  const cartQtyMap = useMemo(() => {
    const map = {};
    for (const item of activeCart.items || []) {
      map[item.itemId] = item.quantity;
    }
    return map;
  }, [activeCart]);

  const bundledSpecial = useMemo(
    () => (specialsData.specials || []).find((s) => s.id === bundledSpecialId),
    [specialsData, bundledSpecialId]
  );

  const runBudgetBuddy = async (customQuery, overrides = {}, trackSearch = true) => {
    const q = customQuery !== undefined ? customQuery : buddyQuery;
    const effBudget =
      overrides.budget !== undefined
        ? overrides.budget
        : Number(buddyBudget) || campusMaxTotal || undefined;
    setBuddyLoading(true);
    try {
      const data = await apiFetch('/api/campus/budget-buddy', {
        method: 'POST',
        body: {
          query: q,
          slotId: overrides.slotId || selectedSlotId,
          diet: buddyDiet,
          budget: effBudget,
          trackSearch,
          fulfillmentMethod: overrides.fulfillment || campusFulfillment,
          hostelId: overrides.hostelId || selectedHostelId,
          timeTier: overrides.timeTier || campusTimeTier,
          demandTier: overrides.demandTier || campusDemandTier,
        },
      });
      setBuddyResult(data);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBuddyLoading(false);
    }
  };

  const syncSlotCartContext = async (patch) => {
    try {
      const updated = await apiFetch('/api/campus/cart/context', {
        method: 'PATCH',
        body: {
          slotId: selectedSlotId,
          ...patch,
          maxAllIn: patch.maxAllIn !== undefined ? patch.maxAllIn : campusMaxTotal,
        },
      });
      setOverview((prev) =>
        prev ? { ...prev, carts: { ...prev.carts, [selectedSlotId]: updated } } : prev
      );
      if (updated.priceChange) {
        setPriceChange(updated.priceChange);
        setPriceConfirmed(false);
      }
    } catch (err) {
      toast(err.message || 'Could not refresh drop pricing.', 'error');
    }
  };

  const handleCampusFulfillmentChange = async (method) => {
    setCampusFulfillment(method);
    persistCampusPref('campus_fulfillment', method);
    await syncSlotCartContext({ fulfillmentMethod: method });
    await loadOverview({ fulfillment: method });
    runBudgetBuddy(buddyQuery, { fulfillment: method });
  };

  const handleCampusMaxTotalChange = async (val) => {
    setCampusMaxTotal(val);
    persistCampusPref('campus_max_all_in', val);
    if (val) setBuddyBudget(val);
    await loadOverview({ maxTotal: val });
    runBudgetBuddy(val ? `${buddyDiet === 'veg' ? 'Veg, ' : ''}under ₹${val}` : buddyQuery, {
      budget: val || Number(buddyBudget) || 150,
    });
  };

  const handleCampusTimeChange = async (tier) => {
    setCampusTimeTier(tier);
    persistCampusPref('campus_time_tier', tier);
    await syncSlotCartContext({ timeTier: tier });
    await loadOverview({ timeTier: tier });
    runBudgetBuddy(buddyQuery, { timeTier: tier });
  };

  const handleCampusDemandChange = async (tier) => {
    setCampusDemandTier(tier);
    persistCampusPref('campus_demand_tier', tier);
    await syncSlotCartContext({ demandTier: tier });
    await loadOverview({ demandTier: tier });
    runBudgetBuddy(buddyQuery, { demandTier: tier });
  };

  const handleSelectHostel = async (hostelId) => {
    setSelectedHostelId(hostelId);
    await syncSlotCartContext({ hostelId });
    await loadOverview({ hostelId });
    runBudgetBuddy(buddyQuery, { hostelId });
  };

  useEffect(() => {
    if (!loading && overview) {
      runBudgetBuddy(buddyQuery, {}, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, selectedSlotId]);

  const addLiveItemToSlotCart = async (restaurant, item) => {
    try {
      const updated = await apiFetch('/api/campus/cart/live-item', {
        method: 'POST',
        body: {
          slotId: selectedSlotId,
          hostelId: selectedHostelId,
          itemId: String(item.id),
          partnerId: `live-${restaurant.id}`,
          restaurantName: restaurant.name,
          name: item.name,
          price: item.price,
          veg: item.veg,
          image: item.image || restaurant.image || '',
          quantity: 1,
        },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [selectedSlotId]: updated },
      }));
      toast(`Added "${item.name}" to ${activeSlot?.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} Drop`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addToSlotCart = async (itemId, source) => {
    try {
      const updated = await apiFetch('/api/campus/cart/items', {
        method: 'POST',
        body: {
          slotId: selectedSlotId,
          hostelId: selectedHostelId,
          fulfillmentMethod: campusFulfillment,
          timeTier: campusTimeTier,
          demandTier: campusDemandTier,
          itemId,
          quantity: 1,
          ...(source ? { source } : {}),
        },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [selectedSlotId]: updated },
      }));
      toast(`Added to ${activeSlot?.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} Drop`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const updateSlotQty = async (itemId, quantity) => {
    try {
      const updated = await apiFetch(`/api/campus/cart/items/${itemId}`, {
        method: 'PATCH',
        body: { slotId: selectedSlotId, quantity },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [selectedSlotId]: updated },
      }));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const clearSlotCart = async () => {
    const updated = await apiFetch(`/api/campus/cart?slotId=${selectedSlotId}`, { method: 'DELETE' });
    setBundledSpecialId('');
    setOverview((prev) => ({
      ...prev,
      carts: { ...prev.carts, [selectedSlotId]: updated },
    }));
  };

  const handlePlaceOrder = async () => {
    if (!activeCart.items.length) return;
    const extraPrice = bundledSpecial ? bundledSpecial.specialPrice : 0;
    const extraGst = bundledSpecial ? Math.round(bundledSpecial.specialPrice * 0.05) : 0;
    const currentFinalToPay = activeCart.bill.toPay + extraPrice + extraGst;
    const overLimit = campusMaxTotal !== null && currentFinalToPay > campusMaxTotal;
    if ((priceChange?.increased || overLimit) && !priceConfirmed) {
      toast('Please confirm the updated total before continuing.', 'error');
      return;
    }

    setPlacing(true);
    try {
      const data = await apiFetch('/api/campus/orders', {
        method: 'POST',
        body: {
          slotId: selectedSlotId,
          hostelId: selectedHostelId,
          fulfillmentMethod: campusFulfillment,
          timeTier: campusTimeTier,
          demandTier: campusDemandTier,
          expectedToPay: currentFinalToPay,
          priceChangeConfirmed: priceConfirmed,
          maxAllIn: campusMaxTotal,
          paymentMethod,
          includeClosingSpecialId: bundledSpecialId || undefined,
        },
      });
      setBundledSpecialId('');
      setPriceChange(null);
      setPriceConfirmed(false);
      await loadOverview();
      toast(
        `${campusFulfillment === 'PICKUP' ? 'Pickup confirmed' : 'Joined drop'}! Bag Code: ${data.order.bagCode}`,
        'success'
      );
      navigate(`/campus-drop/orders/${data.order.id}`);
    } catch (err) {
      if (err.status === 409 && err.data?.code === 'PRICE_CHANGED') {
        setPriceChange(err.data.priceChange);
        setPriceConfirmed(false);
        await loadOverview();
        toast('Drop total changed! Please review and confirm.', 'error');
      } else {
        toast(err.message, 'error');
      }
    } finally {
      setPlacing(false);
    }
  };

  const handleVerifyStudent = async (e) => {
    e.preventDefault();
    setVerifyError('');
    try {
      const data = await apiFetch('/api/campus/verify', { method: 'POST', body: verifyForm });
      setOverview((prev) => ({ ...prev, student: data.student }));
      setSelectedHostelId(data.student.hostelId);
      setVerifyOpen(false);
      toast('Student Rewards verified!', 'success');
    } catch (err) {
      setVerifyError(err.message);
    }
  };

  const handleVote = async (itemId) => {
    try {
      const updated = await apiFetch(`/api/campus/menu-votes/${itemId}`, { method: 'POST' });
      setVotesData(updated);
      toast('Vote updated for next week’s slot menu!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleDeletePrivacyData = async () => {
    await apiFetch('/api/campus/privacy/data', { method: 'DELETE' });
    setBundledSpecialId('');
    await Promise.all([loadOverview(), loadPhase2()]);
    toast('All your Campus Drop profile & order data deleted.');
  };

  if (loading || !overview) {
    return (
      <div className="container section">
        <div className="skeleton" style={{ height: 110, marginBottom: 18 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  const extraSpecialPrice = bundledSpecial ? bundledSpecial.specialPrice : 0;
  const extraSpecialGst = bundledSpecial ? Math.round(bundledSpecial.specialPrice * 0.05) : 0;
  const finalToPay = activeCart.bill.toPay + extraSpecialPrice + extraSpecialGst;
  const activeHostel = overview.hostels.find((h) => h.id === selectedHostelId) || overview.hostels[0];

  return (
    <div className="container" style={{ paddingBottom: 60 }}>
      {/* Clean Calm Swiggy Header */}
      <header className="cd-header">
        <div>
          <h1 className="cd-title">
            Campus <span>Drop</span>
          </h1>
          <p className="cd-subtitle">
            Fixed-time hostel gate delivery for <strong>₹7</strong> (vs ₹30 solo) · Order individually from 6 real brands
          </p>
        </div>

        <div className="cd-header-actions">
          {overview.student?.verified ? (
            <span className="verify-badge">
              <CheckCircle2 size={15} /> Verified Student
            </span>
          ) : (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setVerifyOpen(true)}>
              <GraduationCap size={15} /> Verify Student
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'live' ? 'btn-veg' : 'btn-outline'}`}
            onClick={() => setActiveTab('live')}
          >
            <Radio size={15} color={activeTab === 'live' ? '#fff' : '#1ba672'} />
            {liveConnected ? 'Live Swiggy (On)' : 'Live Mode'}
          </button>
        </div>
      </header>

      {/* Single Unified Drop Bar: Hostel Gate + Segmented Slot Switcher + Live Drop Count */}
      <section className="cd-control-bar">
        <div className="cd-gate-picker">
          <MapPin size={16} color="#fc8019" />
          <label htmlFor="hostel-gate-select" className="sr-label">Drop Gate</label>
          <select
            id="hostel-gate-select"
            value={selectedHostelId}
            onChange={(e) => handleSelectHostel(e.target.value)}
            className="cd-select"
          >
            {overview.hostels.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>

        <div className="cd-slot-toggle" role="tablist" aria-label="Delivery slot">
          {overview.slots.map((slot) => {
            const active = slot.id === selectedSlotId;
            return (
              <button
                key={slot.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`cd-slot-btn ${active ? 'active' : ''}`}
                onClick={() => setSelectedSlotId(slot.id)}
              >
                <span className="cd-slot-name">
                  {slot.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} · {slot.dropTime}
                </span>
                <span className="cd-slot-meta">
                  <Clock size={11} /> Order by {slot.cutoffTime}
                </span>
              </button>
            );
          })}
        </div>

        <div className="cd-live-count">
          <Users size={15} color="#1ba672" />
          <span>
            <strong>{activeSlot?.currentOrders || 0}</strong> students in this drop · <strong>₹7</strong> fee
          </span>
        </div>
      </section>

      {/* Unified All-In Checkout Filter Bar (Sections 6.1, 6.2 & 6.5) */}
      <AllInFilterBar
        mode="campus"
        maxTotal={campusMaxTotal}
        onMaxTotalChange={handleCampusMaxTotalChange}
        fulfillment={campusFulfillment}
        onFulfillmentChange={handleCampusFulfillmentChange}
        timeTier={campusTimeTier}
        onTimeTierChange={handleCampusTimeChange}
        demandTier={campusDemandTier}
        onDemandTierChange={handleCampusDemandChange}
        pricingMeta={overview.pricingMeta}
        summaryText={
          campusMaxTotal
            ? `${overview.totalMatchingItems} of ${overview.totalMenuItems} meals ≤ ₹${campusMaxTotal}`
            : `${overview.totalMenuItems} slot meals`
        }
      />

      {/* Live Cluster Consolidation Strip (Zero-discount density nudge!) */}
      {(overview.clusterSummary || []).filter((c) => c.slotId === selectedSlotId).length > 0 && (
        <div className="cluster-strip">
          {overview.clusterSummary
            .filter((c) => c.slotId === selectedSlotId)
            .map((c) => (
              <div key={`${c.slotId}-${c.cluster}`} className="cluster-chip-card">
                <div>
                  <strong>{c.cluster}</strong> · {c.totalOrders} orders ({c.tripCount} {c.tripCount === 1 ? 'trip' : 'auto-split trips'})
                  <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                    {c.splitRequired ? 'Auto-split > 10 bags for thermal safety' : 'Grouped on 1 rider trip for low ₹7 fee'}
                  </div>
                </div>
                <span className={`status-pill ${c.status === 'LAUNCH_GATE_MET' ? 'DELIVERED' : ''}`}>
                  ₹{c.contributionPerOrder}/ord
                </span>
              </div>
            ))}
        </div>
      )}

      {/* Clean Low-Noise Budget Buddy Bar */}
      <section className="cd-buddy">
        <div className="cd-buddy-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="buddy-badge">
              <Sparkles size={14} /> Budget Buddy
            </span>
            <span className="cd-buddy-hint">
              Enter diet &amp; max all-in budget (synced with fulfilment &amp; fees above)
            </span>
          </div>
          <Link to="/budget-buddy" style={{ fontSize: 12, fontWeight: 800, color: 'var(--brand-ink)' }}>
            Open full Budget Buddy →
          </Link>
        </div>

        <form
          className="buddy-form"
          onSubmit={(e) => {
            e.preventDefault();
            runBudgetBuddy();
          }}
        >
          <input
            className="buddy-input"
            placeholder='e.g. "Veg, under ₹150" or "High protein under ₹165"'
            value={buddyQuery}
            onChange={(e) => setBuddyQuery(e.target.value)}
          />
          <select
            className="buddy-input cd-buddy-select"
            value={buddyDiet}
            onChange={(e) => {
              const nextDiet = e.target.value;
              setBuddyDiet(nextDiet);
              runBudgetBuddy(undefined, true, undefined, nextDiet);
            }}
            aria-label="Diet preference"
          >
            <option value="auto">Auto Diet</option>
            <option value="veg">Pure Veg</option>
            <option value="non-veg">Non-Veg</option>
            <option value="any">Any</option>
          </select>
          <input
            type="number"
            min={60}
            max={500}
            className="buddy-input cd-buddy-budget"
            value={buddyBudget}
            onChange={(e) => {
              const nextVal = Number(e.target.value);
              setBuddyBudget(nextVal);
              if (nextVal >= 60 && nextVal <= 500) {
                runBudgetBuddy(undefined, false, nextVal);
              }
            }}
            aria-label="Max all-in budget"
          />
          <button type="submit" className="btn btn-primary" disabled={buddyLoading}>
            {buddyLoading ? 'Finding...' : 'Find 3 Picks'}
          </button>
        </form>

        <div className="city-chips" style={{ marginTop: 10 }}>
          {BUDDY_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              className={`city-chip ${buddyQuery === p ? 'active' : ''}`}
              style={{ fontSize: 12, padding: '5px 11px' }}
              onClick={() => {
                setBuddyQuery(p);
                const m = p.match(/(\d{2,3})/);
                const parsedBudget = m ? Number(m[1]) : undefined;
                if (parsedBudget) setBuddyBudget(parsedBudget);
                runBudgetBuddy(p, { budget: parsedBudget }, true);
              }}
            >
              {p}
            </button>
          ))}
        </div>

        {buddyResult && (buddyResult.suggestions?.length > 0 || buddyResult.closestAlternatives?.length > 0) && (
          <div>
            {buddyResult.suggestions?.length > 0 && (
              <div className="buddy-results">
                {buddyResult.suggestions.map((s) => (
                  <div key={s.id} className="buddy-pick">
                    <div className="buddy-pick-top">
                      <SafeImage src={s.image} alt={s.name} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                          <span className={`diet-mark ${s.veg ? '' : 'non-veg'}`} />
                          <span className="cd-brand-label">{s.restaurantName}</span>
                        </div>
                        <div className="cd-pick-name">{s.name}</div>
                        <div className="cd-pick-price">
                          ₹{s.priceBreakdown.allInTotal} all-in{' '}
                          <span>(₹{s.priceBreakdown.mealPrice}+₹{s.priceBreakdown.feeTotal ?? s.priceBreakdown.studentFee}+₹{s.priceBreakdown.gst})</span>
                        </div>
                      </div>
                    </div>
                <div className="buddy-reason">{s.reason}</div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ width: '100%', color: 'var(--veg-ink)', borderColor: 'var(--veg-border)' }}
                  onClick={() => addToSlotCart(s.id, 'budget-buddy')}
                >
                  + ADD TO {activeSlot?.mealType === 'LUNCH' ? 'LUNCH' : 'DINNER'} DROP
                </button>
              </div>
            ))}
          </div>
        )}
        {buddyResult && buddyResult.closestAlternatives?.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--warn-border)' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#92400e', marginBottom: 8 }}>
              Closest options above budget (clearly marked)
            </div>
            <div className="buddy-results">
              {buddyResult.closestAlternatives.map((s) => (
                <div key={s.id} className="buddy-pick" style={{ borderColor: 'var(--warn-border)' }}>
                  <div className="buddy-pick-top">
                    <SafeImage src={s.image} alt={s.name} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 10.5, fontWeight: 800, color: '#b45309', marginBottom: 2 }}>
                        +₹{s.overBudgetBy} OVER BUDGET
                      </div>
                      <div className="cd-pick-name">{s.name}</div>
                      <div className="cd-pick-price">
                        ₹{s.priceBreakdown.allInTotal} all-in{' '}
                        <span>(₹{s.priceBreakdown.mealPrice}+₹{s.priceBreakdown.feeTotal ?? s.priceBreakdown.studentFee}+₹{s.priceBreakdown.gst})</span>
                      </div>
                    </div>
                  </div>
                  <div className="buddy-reason" style={{ background: 'var(--warn-soft)', color: '#92400e' }}>
                    {s.reason}
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => addToSlotCart(s.id, 'budget-buddy')}
                  >
                    + ADD TO {activeSlot?.mealType === 'LUNCH' ? 'LUNCH' : 'DINNER'} DROP
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
          </div>
        )}
      </section>

      {/* Main Split Workspace: Menus + Separate Slot Cart */}
      <div className="campus-layout">
        <div>
          <div className="campus-tabs">
            <button type="button" className={`campus-tab ${activeTab === 'menu' ? 'active' : ''}`} onClick={() => setActiveTab('menu')}>
              Slot Menu
            </button>
            <button type="button" className={`campus-tab ${activeTab === 'live' ? 'active' : ''}`} onClick={() => setActiveTab('live')}>
              <Radio size={14} /> Live Swiggy {liveConnected && <span className="phase-tag">LIVE</span>}
            </button>
            <button type="button" className={`campus-tab ${activeTab === 'picks' ? 'active' : ''}`} onClick={() => setActiveTab('picks')}>
              <Award size={14} /> Campus Picks <span className="phase-tag">Phase 2</span>
            </button>
            <button type="button" className={`campus-tab ${activeTab === 'vote' ? 'active' : ''}`} onClick={() => setActiveTab('vote')}>
              <ThumbsUp size={14} /> Menu Vote <span className="phase-tag">Phase 2</span>
            </button>
            <button type="button" className={`campus-tab ${activeTab === 'specials' ? 'active' : ''}`} onClick={() => setActiveTab('specials')}>
              <Flame size={14} /> Closing Specials <span className="phase-tag">Phase 2</span>
            </button>
          </div>

          {activeTab === 'menu' && (
            <>
              <div className="cd-menu-toolbar">
                <span>
                  <strong>6 partner brands · 24 dishes</strong> (representative campus pricing ·{' '}
                  <Link to="/live" style={{ color: 'var(--brand-ink)', fontWeight: 700 }}>connect Live Swiggy</Link>)
                </span>
                <button
                  type="button"
                  className={`filter-chip ${vegOnly ? 'active' : ''}`}
                  onClick={() => setVegOnly((v) => !v)}
                >
                  Pure Veg Only
                </button>
              </div>

              {overview.partners.map((partner) => {
                const items = vegOnly ? partner.items.filter((i) => i.veg) : partner.items;
                if (items.length === 0) return null;
                const alreadyInDrop = (partner.alreadyInSlotIds || []).includes(selectedSlotId);
                return (
                  <div key={partner.id} className="partner-card">
                    <div className="partner-head">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                            {partner.name}
                          </h3>
                          {alreadyInDrop && (
                            <span className="allin-pill">In this drop</span>
                          )}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>
                          {partner.cuisine} · {partner.area} · Prep {partner.prepLeadMins} mins
                        </div>
                      </div>
                      <span className="rating-pill">{partner.onTimeRate}% On-Time</span>
                    </div>

                    {items.map((item) => {
                      const qty = cartQtyMap[item.id] || 0;
                      return (
                        <div key={item.id} className="campus-dish">
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                              <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                              <span className="stock-note">{item.remainingStock} left</span>
                              {item.thermalClass === 'CRISP_SENSITIVE' && (
                                <span className="tag-mini tag-warn">Crisp · Pack Last</span>
                              )}
                              {item.topTags?.map((t) => (
                                <span key={t} className="tag-mini">{t}</span>
                              ))}
                            </div>
                            <h4 className="dish-name" style={{ fontSize: 16 }}>{item.name}</h4>
                            <div className="price-chip-row">
                              <strong style={{ fontSize: 15 }}>₹{item.price}</strong>
                              <span className="allin-pill">₹{item.priceBreakdown.allInTotal} all-in</span>
                            </div>
                            <p className="dish-desc">{item.description}</p>
                          </div>

                          <div className="dish-media">
                            <SafeImage src={item.image} alt={item.name} />
                            {qty === 0 ? (
                              <button
                                type="button"
                                className="add-control single"
                                disabled={item.remainingStock <= 0}
                                onClick={() => addToSlotCart(item.id)}
                              >
                                {item.remainingStock <= 0 ? 'SOLD OUT' : 'ADD'}
                              </button>
                            ) : (
                              <div className="add-control stepper">
                                <button type="button" onClick={() => updateSlotQty(item.id, qty - 1)}>−</button>
                                <span>{qty}</span>
                                <button type="button" onClick={() => updateSlotQty(item.id, qty + 1)}>+</button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              <OverBudgetPanel
                maxTotal={campusMaxTotal}
                activeFulfillment={campusFulfillment}
                items={overview.overBudgetItems || []}
                kind="dish"
                onSwitchFulfillment={handleCampusFulfillmentChange}
                defaultOpen={(overview.totalMatchingItems || 0) === 0}
              />
            </>
          )}

          {activeTab === 'live' && (
            <LiveSwiggyBrowser
              returnPath="/campus-drop"
              compact
              onAddItem={addLiveItemToSlotCart}
              addLabel="ADD"
              cartQtyMap={cartQtyMap}
              onStatusChange={(isConn) => setLiveConnected(isConn)}
            />
          )}

          {activeTab === 'picks' && (
            <div className="panel">
              <h2 className="panel-title">
                <Award size={19} color="#fc8019" /> Campus Picks (Verified Order Tags)
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 16 }}>
                Short tags aggregated strictly from verified, collected Campus Drop orders.
              </p>
              <div style={{ display: 'grid', gap: 14 }}>
                {picks.map((p) => (
                  <div key={p.id} className="campus-dish" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span className={`diet-mark ${p.veg ? '' : 'non-veg'}`} />
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--veg-ink)' }}>
                          {p.verifiedOrders} verified orders
                        </span>
                      </div>
                      <h3 className="dish-name">{p.name}</h3>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6 }}>
                        {p.restaurantName} · ₹{p.priceBreakdown.allInTotal} all-in
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {p.topTags.map((t) => (
                          <span key={t.tag} className="tag-mini">{t.tag} ({t.votes})</span>
                        ))}
                      </div>
                    </div>
                    <div className="dish-media">
                      <SafeImage src={p.image} alt={p.name} />
                      <button type="button" className="add-control single" onClick={() => addToSlotCart(p.id)}>
                        ADD
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'vote' && (
            <div className="panel">
              <h2 className="panel-title">
                <ThumbsUp size={19} color="#fc8019" /> Vote on Next Week’s Slot Menu
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 16 }}>
                Helps partner kitchens plan prep and keep prices low. {votesData.totalVotes} student votes cast.
              </p>
              <div style={{ display: 'grid', gap: 12 }}>
                {votesData.items.map((item) => (
                  <div key={item.id} className="ticket-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        <SafeImage src={item.image} alt={item.name} style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover' }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 15 }}>{item.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {item.restaurant} · Est. ₹{item.estPrice} · {item.cuisine}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${item.hasVoted ? 'btn-primary' : 'btn-outline'}`}
                        onClick={() => handleVote(item.id)}
                      >
                        <ThumbsUp size={13} /> {item.hasVoted ? 'Voted' : 'Vote'} ({item.votes})
                      </button>
                    </div>
                    <div className="slot-meter" style={{ marginTop: 10 }}>
                      <div className="slot-meter-fill" style={{ width: `${item.percent}%` }} />
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>
                      {item.percent}% of votes
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'specials' && (
            <div className="panel">
              <h2 className="panel-title">
                <Flame size={19} color="#fc8019" /> 9:30 PM Closing-Time Specials
              </h2>
              <div className="demo-note" style={{ marginTop: 0, marginBottom: 16 }}>
                <strong>Margin &amp; Food-Safety Rule:</strong> {specialsData.rule}
              </div>
              <div style={{ display: 'grid', gap: 14 }}>
                {specialsData.specials.map((sp) => {
                  const isBundled = bundledSpecialId === sp.id;
                  return (
                    <div key={sp.id} className="ticket-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 220 }}>
                        <SafeImage src={sp.image} alt={sp.name} style={{ width: 68, height: 68, borderRadius: 10, objectFit: 'cover' }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 15 }}>{sp.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {sp.restaurantName} · {sp.pickupWindow} · {sp.qtyLeft} left
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--veg-ink)', marginTop: 3 }}>
                            <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4 }} />
                            {sp.safetyNote}
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontSize: 17 }}>
                          ₹{sp.specialPrice}{' '}
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', textDecoration: 'line-through', fontWeight: 500 }}>
                            ₹{sp.originalPrice}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${isBundled ? 'btn-veg' : 'btn-outline'}`}
                          style={{ marginTop: 6 }}
                          disabled={activeCart.items.length === 0}
                          onClick={() => setBundledSpecialId(isBundled ? '' : sp.id)}
                        >
                          {isBundled ? 'Bundled ✓' : activeCart.items.length === 0 ? 'Add a drop meal first' : 'Bundle into Drop'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Separate Campus Drop Cart */}
        <aside className="slot-cart-sticky">
          <div className="panel" style={{ borderColor: activeCart.items.length > 0 ? 'var(--brand)' : 'var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 className="panel-title" style={{ margin: 0, fontSize: 16 }}>
                <ShoppingBag size={18} color="#fc8019" /> {activeSlot?.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} Drop Cart
              </h2>
              {activeCart.items.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--non-veg)' }} onClick={clearSlotCart}>
                  Clear
                </button>
              )}
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-muted)' }}>
              Drops at <strong>{activeHostel?.name}</strong> by <strong>{activeSlot?.dropTime}</strong>
            </p>

            {activeCart.items.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.5 }}>
                Your {activeSlot?.mealType === 'LUNCH' ? 'lunch' : 'dinner'} drop cart is empty.
                <br />
                Add dishes from any kitchen or tap a <strong>Budget Buddy</strong> pick above.
              </div>
            ) : (
              <>
                {activeCart.items.map((item) => (
                  <div key={item.itemId} className="cart-item-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>{item.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span>{item.restaurantName}</span>
                        {item.isLiveSwiggy && (
                          <span className="allin-pill" style={{ padding: '1px 5px', fontSize: 9.5 }}>
                            Live Swiggy
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="add-control stepper" style={{ marginTop: 0, minWidth: 76, height: 28, boxShadow: 'none' }}>
                      <button type="button" style={{ width: 22, height: 22 }} onClick={() => updateSlotQty(item.itemId, item.quantity - 1)}>−</button>
                      <span style={{ fontSize: 12 }}>{item.quantity}</span>
                      <button type="button" style={{ width: 22, height: 22 }} onClick={() => updateSlotQty(item.itemId, item.quantity + 1)}>+</button>
                    </div>
                    <strong style={{ fontSize: 13, minWidth: 42, textAlign: 'right' }}>
                      ₹{item.price * item.quantity}
                    </strong>
                  </div>
                ))}

                {bundledSpecial && (
                  <div className="applied-coupon" style={{ marginTop: 8 }}>
                    <span>+ {bundledSpecial.name} (₹{bundledSpecial.specialPrice})</span>
                    <button type="button" onClick={() => setBundledSpecialId('')} style={{ border: 'none', background: 'transparent' }}>
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div style={{ borderTop: '1px solid var(--border)', marginTop: 14, paddingTop: 12 }}>
                  <div className="bill-row">
                    <span>Meal Total</span>
                    <span>₹{activeCart.bill.itemTotal + extraSpecialPrice}</span>
                  </div>
                  <div className="bill-row">
                    <span>
                      {campusFulfillment === 'PICKUP'
                        ? 'Self-pickup Fee'
                        : campusFulfillment === 'DELIVERY'
                        ? 'Individual Delivery Fee'
                        : 'Student Drop Fee'}
                    </span>
                    <span>₹{activeCart.bill.studentFee}</span>
                  </div>
                  {(activeCart.bill.platformFee || 0) > 0 && (
                    <div className="bill-row">
                      <span>Platform Fee</span>
                      <span>₹{activeCart.bill.platformFee}</span>
                    </div>
                  )}
                  {(activeCart.bill.distanceFee || 0) > 0 && (
                    <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                      <span>Gate Distance Charge</span>
                      <span>+₹{activeCart.bill.distanceFee}</span>
                    </div>
                  )}
                  {(activeCart.bill.timeFee || 0) > 0 && (
                    <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                      <span>{activeCart.bill.pricingFactors?.timeLabel || 'Peak'} Time Fee</span>
                      <span>+₹{activeCart.bill.timeFee}</span>
                    </div>
                  )}
                  {(activeCart.bill.demandFee || 0) > 0 && (
                    <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                      <span>{activeCart.bill.pricingFactors?.demandLabel || 'Demand'} Surge</span>
                      <span>+₹{activeCart.bill.demandFee}</span>
                    </div>
                  )}
                  <div className="bill-row">
                    <span>GST (5%)</span>
                    <span>₹{activeCart.bill.gst + extraSpecialGst}</span>
                  </div>
                  <div className="bill-row discount">
                    <span>Saved vs Solo Delivery</span>
                    <span>₹{activeCart.bill.studentSavings}</span>
                  </div>
                  <div className="bill-row total">
                    <span>ALL-IN TO PAY</span>
                    <span>₹{finalToPay}</span>
                  </div>
                </div>

                <PriceChangeBanner
                  priceChange={priceChange}
                  maxTotal={campusMaxTotal}
                  currentToPay={finalToPay}
                  confirmed={priceConfirmed}
                  onConfirmChange={setPriceConfirmed}
                  onDismiss={() => setPriceChange(null)}
                />

                <div className="field" style={{ marginTop: 14, marginBottom: 10 }}>
                  <label>Payment (Prepaid for fast gate pickup)</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Credit / Debit Card</option>
                    <option value="WALLET">Swiggy Money / Wallet</option>
                  </select>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '13px 16px' }}
                  disabled={
                    placing ||
                    ((Boolean(priceChange?.increased) || (campusMaxTotal !== null && finalToPay > campusMaxTotal)) &&
                      !priceConfirmed)
                  }
                  onClick={handlePlaceOrder}
                >
                  {placing
                    ? 'Submitting order...'
                    : (Boolean(priceChange?.increased) || (campusMaxTotal !== null && finalToPay > campusMaxTotal)) &&
                      !priceConfirmed
                    ? 'CONFIRM UPDATED TOTAL TO PAY'
                    : `${
                        campusFulfillment === 'PICKUP'
                          ? 'CONFIRM PICKUP'
                          : campusFulfillment === 'DELIVERY'
                          ? 'CONFIRM INDIVIDUAL DELIVERY'
                          : 'CONFIRM & JOIN DROP'
                      } · ₹${finalToPay}`}
                </button>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Minimal Footer Strip */}
      <div className="roadmap-strip">
        <span>
          <strong>Later phases:</strong> Weekly Meal Plans, Squad Dineout/Instamart plans &amp; capped streaks.
        </span>
        <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--non-veg)' }} onClick={handleDeletePrivacyData}>
          <Trash2 size={13} /> Delete my Campus Drop data
        </button>
      </div>

      {/* Student Rewards Verification Modal */}
      {verifyOpen && (
        <div className="backdrop center" onClick={() => setVerifyOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header" style={{ marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 20 }}>Verify via Student Rewards</h3>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                  Reuses Student Rewards — no new password or identity system.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setVerifyOpen(false)}>
                <X size={16} />
              </button>
            </div>
            {verifyError && <div className="error-banner">{verifyError}</div>}
            <form onSubmit={handleVerifyStudent}>
              <div className="field">
                <label>College Email</label>
                <input required type="email" value={verifyForm.email} onChange={(e) => setVerifyForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="field">
                <label>Campus Name</label>
                <input required value={verifyForm.collegeName} onChange={(e) => setVerifyForm((f) => ({ ...f, collegeName: e.target.value }))} />
              </div>
              <div className="field">
                <label>Default Hostel Gate</label>
                <select value={verifyForm.hostelId} onChange={(e) => setVerifyForm((f) => ({ ...f, hostelId: e.target.value }))}>
                  {overview.hostels.map((h) => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                Verify Student Status (Demo)
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
