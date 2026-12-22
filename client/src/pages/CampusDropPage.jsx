import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

const BUDDY_PROMPTS = [
  'Veg, under ₹150',
  'High protein under ₹165',
  'Light tiffin under ₹115',
  'Spicy biryani under ₹165',
];

export default function CampusDropPage() {
  const { toast } = useApp();
  const navigate = useNavigate();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState('dinner-2030');
  const [selectedHostelId, setSelectedHostelId] = useState('hostel-a');
  const [activeTab, setActiveTab] = useState('menu'); // menu | picks | vote | specials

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

  // Menu filters
  const [vegOnly, setVegOnly] = useState(false);

  // Phase 2 data
  const [picks, setPicks] = useState([]);
  const [votesData, setVotesData] = useState({ totalVotes: 0, items: [] });
  const [specialsData, setSpecialsData] = useState({ rule: '', specials: [] });
  const [bundledSpecialId, setBundledSpecialId] = useState('');

  // Checkout inside separate slot cart
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [placing, setPlacing] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiFetch('/api/campus/overview');
      setOverview(data);
      if (data.student?.hostelId) setSelectedHostelId(data.student.hostelId);
    } catch (err) {
      toast(err.message || 'Could not load Campus Drop.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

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

  const activeCart = overview?.carts?.[selectedSlotId] || { items: [], bill: { itemCount: 0, itemTotal: 0, studentFee: 0, gst: 0, toPay: 0, studentSavings: 0 } };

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

  const runBudgetBuddy = async (customQuery, trackSearch = true) => {
    const q = customQuery !== undefined ? customQuery : buddyQuery;
    setBuddyLoading(true);
    try {
      const data = await apiFetch('/api/campus/budget-buddy', {
        method: 'POST',
        body: {
          query: q,
          slotId: selectedSlotId,
          diet: buddyDiet,
          budget: Number(buddyBudget) || undefined,
          trackSearch,
        },
      });
      setBuddyResult(data);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBuddyLoading(false);
    }
  };

  useEffect(() => {
    if (!loading && overview) {
      runBudgetBuddy('Veg, under ₹150', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, selectedSlotId]);

  const addToSlotCart = async (itemId, source) => {
    try {
      const updated = await apiFetch('/api/campus/cart/items', {
        method: 'POST',
        body: { slotId: selectedSlotId, hostelId: selectedHostelId, itemId, quantity: 1, ...(source ? { source } : {}) },
      });
      setOverview((prev) => ({
        ...prev,
        carts: { ...prev.carts, [selectedSlotId]: updated },
      }));
      toast(`Added to ${activeSlot?.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} Drop!`, 'success');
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
    setPlacing(true);
    try {
      const data = await apiFetch('/api/campus/orders', {
        method: 'POST',
        body: {
          slotId: selectedSlotId,
          hostelId: selectedHostelId,
          paymentMethod,
          includeClosingSpecialId: bundledSpecialId || undefined,
        },
      });
      setBundledSpecialId('');
      await loadOverview();
      toast(`Joined drop! Bag Code: ${data.order.bagCode}`, 'success');
      navigate(`/campus-drop/orders/${data.order.id}`);
    } catch (err) {
      toast(err.message, 'error');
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
        <div className="skeleton" style={{ height: 180, marginBottom: 20 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  const extraSpecialPrice = bundledSpecial ? bundledSpecial.specialPrice : 0;
  const extraSpecialGst = bundledSpecial ? Math.round(bundledSpecial.specialPrice * 0.05) : 0;
  const finalToPay = activeCart.bill.toPay + extraSpecialPrice + extraSpecialGst;

  return (
    <div className="container" style={{ paddingBottom: 60 }}>
      {/* Hero Banner */}
      <section className="campus-hero">
        <div className="campus-hero-top">
          <div>
            <div className="campus-eyebrow">
              <span className="dot" /> Swiggy Campus Drop · Food for Thought 2.0
            </div>
            <h1 className="campus-title">
              Your budget meal, at your <span>hostel gate</span> at a fixed time.
            </h1>
            <p className="campus-promise">
              Order individually from any partner kitchen’s short slot menu — share a timed drop for
              just <strong>₹7</strong> (instead of ₹30 solo). No need to agree with anyone on what to eat.
            </p>
          </div>

          <div className="campus-actions-row">
            {overview.student?.verified ? (
              <span className="verify-badge">
                <CheckCircle2 size={15} /> Student Verified ({overview.student.collegeName})
              </span>
            ) : (
              <button type="button" className="verify-badge unverified" onClick={() => setVerifyOpen(true)}>
                <GraduationCap size={16} /> Verify via Student Rewards
              </button>
            )}

            <Link to="/campus-drop/orders" className="btn btn-outline">
              <Package size={16} /> My Drops {overview.activeOrdersCount > 0 ? `(${overview.activeOrdersCount})` : ''}
            </Link>

            <Link to="/live" className="btn btn-outline btn-sm">
              Connect Live Swiggy
            </Link>
            <Link to="/campus-drop/economics" className="btn btn-outline">
              <BarChart3 size={16} /> Unit Economics
            </Link>
          </div>
        </div>

        {/* Hostel Gate Selector */}
        <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <MapPin size={14} color="#fc8019" /> Drop Gate:
          </span>
          {overview.hostels.map((h) => (
            <button
              key={h.id}
              type="button"
              className={`city-chip ${selectedHostelId === h.id ? 'active' : ''}`}
              onClick={() => setSelectedHostelId(h.id)}
            >
              {h.name}
            </button>
          ))}
        </div>
      </section>

      {/* Lunch & Dinner Slot Selector (Separate carts & payments) */}
      <div className="slot-grid">
        {overview.slots.map((slot) => {
          const isActive = slot.id === selectedSlotId;
          const slotCartCount = overview.carts?.[slot.id]?.bill?.itemCount || 0;
          const pct = Math.min(100, Math.round((slot.currentOrders / 10) * 100));
          return (
            <button
              key={slot.id}
              type="button"
              className={`slot-card ${isActive ? 'active' : ''}`}
              onClick={() => setSelectedSlotId(slot.id)}
            >
              <div className="slot-card-head">
                <h2 className="slot-card-title">{slot.label}</h2>
                <span className={`slot-pill ${slot.launchGateReached ? '' : 'warn'}`}>
                  {slot.launchGateReached
                    ? 'Launch Gate Met'
                    : slot.breakEvenReached
                    ? 'Profitable Batch'
                    : 'Building Batch'}
                </span>
              </div>
              <div className="slot-meta">
                <span>
                  <Clock size={13} style={{ display: 'inline', marginRight: 4 }} />
                  Order by <strong>{slot.cutoffTime}</strong>
                </span>
                <span>Drop Fee: <strong>₹{slot.studentFee}</strong> (vs ₹{slot.soloDeliveryRef} solo)</span>
                {slotCartCount > 0 && (
                  <strong style={{ color: 'var(--veg)' }}>{slotCartCount} in slot cart</strong>
                )}
              </div>
              <div className="slot-meter">
                <div className="slot-meter-fill" style={{ width: `${pct}%` }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                <span>{slot.currentOrders} orders queued in this drop</span>
                <span>Break-even: 2.4 · Launch gate: 5</span>
              </div>
            </button>
          );
        })}
      </div>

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

      {/* Budget Buddy AI Assistant (4-step deterministic logic; confirm before adding) */}
      <section className="buddy-card">
        <div className="buddy-head">
          <div>
            <div className="buddy-badge">
              <Sparkles size={14} /> Budget Buddy · Smart Slot Recommender
            </div>
            <h2 style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 800 }}>
              Tell us your diet &amp; budget — get 3 all-in options
            </h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
              Suggest-then-confirm · Never auto-adds or invents prices
            </span>
            <Link to="/budget-buddy" style={{ fontSize: 12, fontWeight: 800, color: 'var(--brand-ink)' }}>
              Open full Budget Buddy MVP →
            </Link>
          </div>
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
            placeholder='Try "Veg, under ₹150" or "High protein under ₹165"...'
            value={buddyQuery}
            onChange={(e) => setBuddyQuery(e.target.value)}
          />
          <select
            className="buddy-input"
            style={{ flex: '0 0 132px', minWidth: 120 }}
            value={buddyDiet}
            onChange={(e) => setBuddyDiet(e.target.value)}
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
            className="buddy-input"
            style={{ flex: '0 0 116px', minWidth: 108 }}
            value={buddyBudget}
            onChange={(e) => setBuddyBudget(Number(e.target.value))}
            aria-label="Max all-in budget"
          />
          <button type="submit" className="btn btn-primary" disabled={buddyLoading}>
            {buddyLoading ? 'Finding...' : 'Find 3 Picks'}
          </button>
        </form>

        <div className="city-chips" style={{ marginTop: 12 }}>
          {BUDDY_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              className="buddy-chip"
              onClick={() => {
                setBuddyQuery(p);
                const m = p.match(/(\d{2,3})/);
                if (m) setBuddyBudget(Number(m[1]));
                runBudgetBuddy(p);
              }}
            >
              {p}
            </button>
          ))}
        </div>

        {buddyResult && (
          <div style={{ marginTop: 14 }}>
            <div className="buddy-message">{buddyResult.message}</div>
            {buddyResult.suggestions?.length > 0 && (
              <div className="buddy-results">
                {buddyResult.suggestions.map((s) => (
                  <div key={s.id} className="buddy-pick">
                    <div className="buddy-pick-top">
                      <SafeImage src={s.image} alt={s.name} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                          <span className={`diet-mark ${s.veg ? '' : 'non-veg'}`} />
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                            {s.restaurantName}
                          </span>
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 14, lineHeight: 1.25 }}>
                          {s.name}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 2 }}>
                          ₹{s.priceBreakdown.allInTotal} all-in{' '}
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                            (₹{s.priceBreakdown.mealPrice}+₹{s.priceBreakdown.studentFee}+₹{s.priceBreakdown.gst})
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="buddy-reason">{s.reason}</div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ width: '100%', padding: '8px 12px', fontSize: 12 }}
                      onClick={() => addToSlotCart(s.id, 'budget-buddy')}
                    >
                      ADD TO {activeSlot?.mealType === 'LUNCH' ? 'LUNCH' : 'DINNER'} DROP
                    </button>
                  </div>
                ))}
              </div>
            )}
            {buddyResult.closestAlternatives?.length > 0 && (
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
                          <div style={{ fontWeight: 800, fontSize: 14, lineHeight: 1.25 }}>
                            {s.name}
                          </div>
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 2 }}>
                            ₹{s.priceBreakdown.allInTotal} all-in{' '}
                            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                              (₹{s.priceBreakdown.mealPrice}+₹{s.priceBreakdown.studentFee}+₹{s.priceBreakdown.gst})
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="buddy-reason" style={{ background: 'var(--warn-soft)', color: '#92400e' }}>
                        {s.reason}
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ width: '100%', padding: '8px 12px', fontSize: 12 }}
                        onClick={() => addToSlotCart(s.id, 'budget-buddy')}
                      >
                        ADD TO {activeSlot?.mealType === 'LUNCH' ? 'LUNCH' : 'DINNER'} DROP
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Split Workspace: Tabs + Separate Slot Cart */}
      <div className="campus-layout">
        <div>
          <div className="campus-tabs">
            <button type="button" className={`campus-tab ${activeTab === 'menu' ? 'active' : ''}`} onClick={() => setActiveTab('menu')}>
              Short Slot Menu <span className="phase-tag">MVP</span>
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

          {/* TAB 1: MVP Short Slot Menus */}
          {activeTab === 'menu' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  <strong>6 real partner brands · 24 dishes</strong> — order individually from any kitchen below. Representative campus-slot pricing; use <Link to="/live" style={{ color: 'var(--brand-ink)', fontWeight: 700 }}>/live</Link> for live Swiggy MCP prices.
                </div>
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
                            <span className="allin-pill" style={{ background: '#dcfce7', color: '#166534' }}>
                              ✓ Already in drop · No extra detour
                            </span>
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
                                <span className="tag-mini tag-warn">
                                  Crisp · Pack Last
                                </span>
                              )}
                              {item.topTags?.map((t) => (
                                <span key={t} className="tag-mini">{t}</span>
                              ))}
                            </div>
                            <h4 className="dish-name" style={{ fontSize: 16 }}>{item.name}</h4>
                            <div className="price-chip-row">
                              <strong style={{ fontSize: 15 }}>₹{item.price}</strong>
                              <span className="allin-pill">
                                ₹{item.priceBreakdown.allInTotal} all-in (incl. ₹7 fee + GST)
                              </span>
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
            </>
          )}

          {/* TAB 2: Phase 2 Campus Picks */}
          {activeTab === 'picks' && (
            <div className="panel">
              <h2 className="panel-title">
                <Award size={19} color="#fc8019" /> Campus Picks (Verified Order Tags)
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 16 }}>
                No standalone fake reviews. Short tags below are aggregated only from verified, collected Campus Drop orders.
              </p>
              <div style={{ display: 'grid', gap: 14 }}>
                {picks.map((p) => (
                  <div key={p.id} className="campus-dish" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span className={`diet-mark ${p.veg ? '' : 'non-veg'}`} />
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--veg)' }}>
                          {p.verifiedOrders} verified orders
                        </span>
                      </div>
                      <h3 className="dish-name">{p.name}</h3>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6 }}>
                        {p.restaurantName} · ₹{p.priceBreakdown.allInTotal} all-in
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {p.topTags.map((t) => (
                          <span key={t.tag} className="tag-mini">
                            {t.tag} ({t.votes})
                          </span>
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

          {/* TAB 3: Phase 2 Menu Vote */}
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
                  <div key={item.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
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
                        className={`btn ${item.hasVoted ? 'btn-primary' : 'btn-outline'}`}
                        style={{ padding: '7px 14px', fontSize: 12 }}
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

          {/* TAB 4: Phase 2 Closing-Time Specials */}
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
                    <div key={sp.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 220 }}>
                        <SafeImage src={sp.image} alt={sp.name} style={{ width: 68, height: 68, borderRadius: 10, objectFit: 'cover' }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 15 }}>{sp.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {sp.restaurantName} · {sp.pickupWindow} · {sp.qtyLeft} left
                          </div>
                          <div style={{ fontSize: 11.5, color: '#065f46', marginTop: 3 }}>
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
                          className={`btn ${isBundled ? 'btn-dark' : 'btn-outline'}`}
                          style={{ marginTop: 6, padding: '6px 12px', fontSize: 12 }}
                          disabled={activeCart.items.length === 0}
                          title={activeCart.items.length === 0 ? 'Add a slot meal first (no solo delivery allowed)' : 'Bundle into current drop'}
                          onClick={() => setBundledSpecialId(isBundled ? '' : sp.id)}
                        >
                          {isBundled ? 'Bundled in Drop ✓' : activeCart.items.length === 0 ? 'Add a drop meal first' : 'Bundle into Drop'}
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h2 className="panel-title" style={{ margin: 0, fontSize: 16 }}>
                <ShoppingBag size={18} color="#fc8019" /> {activeSlot?.mealType === 'LUNCH' ? 'Lunch' : 'Dinner'} Drop Cart
              </h2>
              {activeCart.items.length > 0 && (
                <button type="button" className="btn btn-ghost" style={{ padding: '4px 8px', fontSize: 12, color: 'var(--non-veg)' }} onClick={clearSlotCart}>
                  Clear
                </button>
              )}
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-muted)' }}>
              Separate from regular Swiggy cart · Drop at{' '}
              <strong>{overview.hostels.find((h) => h.id === selectedHostelId)?.name}</strong>
            </p>

            {activeCart.items.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '26px 10px', color: 'var(--text-muted)', fontSize: 13 }}>
                Your {activeSlot?.mealType === 'LUNCH' ? 'lunch' : 'dinner'} drop cart is empty.
                <br />
                Pick any meal or ask <strong>Budget Buddy</strong> above!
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
                    <span>Student Drop Fee</span>
                    <span>₹{activeCart.bill.studentFee}</span>
                  </div>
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

                <div className="field" style={{ marginTop: 14, marginBottom: 10 }}>
                  <label>Prepaid Method (No COD in drops)</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    <option value="UPI">UPI (Recommended — fast gate handover)</option>
                    <option value="CARD">Credit / Debit Card</option>
                    <option value="WALLET">Swiggy Money / Wallet</option>
                  </select>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '13px 16px' }}
                  disabled={placing}
                  onClick={handlePlaceOrder}
                >
                  {placing ? 'Joining drop...' : `CONFIRM & JOIN DROP · ₹${finalToPay}`}
                </button>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8, textAlign: 'center' }}>
                  Prepaid simulated demo · Cut-off {activeSlot?.cutoffTime} · Bag code generated on confirm
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Honest 1-line Phase 3 Roadmap + Privacy Control */}
      <div className="roadmap-strip">
        <span>
          <strong>Later phases (post-pilot):</strong> Weekly Meal Plans (skip/pause), Squad Dineout/Instamart plans, and optional capped streaks.
        </span>
        <button type="button" className="btn btn-ghost" style={{ fontSize: 12, color: 'var(--non-veg)', padding: '5px 10px' }} onClick={handleDeletePrivacyData}>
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
