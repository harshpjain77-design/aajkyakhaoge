import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  SkipForward,
  Store,
  Bike,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

const DEFAULT_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];

export default function CampusPlansPage() {
  const { toast } = useApp();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [cadence, setCadence] = useState('WEEKLY');
  const [slotType, setSlotType] = useState('LUNCH');
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [fulfillmentMethod, setFulfillmentMethod] = useState('DROP');
  const [hostelId, setHostelId] = useState('hostel-a');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [subscribing, setSubscribing] = useState(false);

  // Per-plan skip controls
  const [skipDayMap, setSkipDayMap] = useState({});
  const [skipSlotMap, setSkipSlotMap] = useState({});
  const [simulatePastCutoff, setSimulatePastCutoff] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/campus/plans');
      setData(res);
      setSelectedPlanId((prev) => prev || res.catalog?.[0]?.id || '');
      if (res.hostels?.[0]?.id) setHostelId((prev) => prev || res.hostels[0].id);
    } catch (err) {
      toast(err.message || 'Could not load meal plans.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedPlan = useMemo(
    () => data?.catalog?.find((p) => p.id === selectedPlanId) || data?.catalog?.[0],
    [data, selectedPlanId]
  );

  const toggleDay = (d) => {
    setDays((prev) =>
      prev.includes(d)
        ? prev.length > 1
          ? prev.filter((x) => x !== d)
          : prev
        : [...prev, d]
    );
  };

  const pricingPreview = useMemo(() => {
    if (!selectedPlan) return null;
    const weeks = cadence === 'MONTHLY' ? 4 : 1;
    const slotsPerDay = slotType === 'BOTH' ? 2 : 1;
    const totalMeals = days.length * slotsPerDay * weeks;
    const pricePerMeal = selectedPlan.pricing[slotType];
    const dropFeePerMeal = fulfillmentMethod === 'PICKUP' ? 0 : selectedPlan.dropFeePerMeal;
    const gstPerMeal = Math.round(pricePerMeal * 0.05);
    const allInPerMeal = pricePerMeal + dropFeePerMeal + gstPerMeal;
    return {
      weeks,
      totalMeals,
      pricePerMeal,
      dropFeePerMeal,
      gstPerMeal,
      allInPerMeal,
      totalPaid: allInPerMeal * totalMeals,
    };
  }, [selectedPlan, cadence, slotType, days, fulfillmentMethod]);

  const handleSubscribe = async () => {
    if (!selectedPlan || days.length === 0) return;
    setSubscribing(true);
    try {
      const res = await apiFetch('/api/campus/plans/subscribe', {
        method: 'POST',
        body: {
          planId: selectedPlan.id,
          cadence,
          slotType,
          days,
          fulfillmentMethod,
          hostelId,
          paymentMethod,
        },
      });
      toast(`Subscribed! Plan ${res.plan.id} feeds the provider forecast.`, 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not start plan.', 'error');
    } finally {
      setSubscribing(false);
    }
  };

  const handlePauseToggle = async (planId) => {
    try {
      const res = await apiFetch(`/api/campus/plans/${planId}/pause`, { method: 'POST' });
      toast(
        res.plan.status === 'PAUSED'
          ? 'Plan paused — excluded from provider forecast.'
          : 'Plan resumed — portions restored in provider forecast.',
        'success'
      );
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleSkip = async (plan) => {
    const day = skipDayMap[plan.id] || plan.days[0];
    const slot =
      skipSlotMap[plan.id] || (plan.slotType === 'DINNER' ? 'DINNER' : 'LUNCH');
    try {
      const res = await apiFetch(`/api/campus/plans/${plan.id}/skip`, {
        method: 'POST',
        body: { day, slot, simulatePastCutoff },
      });
      toast(`Skipped ${day} ${slot} · Refund credited: ₹${res.refundAmount}`, 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleCancel = async (planId) => {
    try {
      const res = await apiFetch(`/api/campus/plans/${planId}/cancel`, { method: 'POST' });
      toast(`Plan cancelled · Pro-rata refund: ₹${res.cancelRefund}`, 'default');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (loading || !data) {
    return (
      <div className="container section">
        <div className="skeleton" style={{ height: 180, marginBottom: 18 }} />
        <div className="skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  return (
    <div className="container" style={{ paddingBottom: 60 }}>
      {/* Hero */}
      <section className="campus-hero" style={{ marginTop: 20 }}>
        <div className="campus-eyebrow">
          <span className="dot" /> Section 6.4 · Weekly &amp; Monthly Meal Plans
        </div>
        <h1 className="campus-title">
          Predictable <span>scheduled meal plans</span> with defined rotation.
        </h1>
        <p className="campus-promise">
          Choose Lunch-only, Dinner-only, or Lunch + Dinner across your preferred days. Every active
          plan sends committed portion counts to partner kitchens — while letting you pause, skip
          before cut-off, or cancel for a clear pro-rata refund.
        </p>
      </section>

      {/* Safe Operating Window & Refund Policy Strip */}
      <div className="policy-grid">
        <div className="panel" style={{ marginBottom: 0 }}>
          <h3 className="panel-title" style={{ fontSize: 15 }}>
            <ShieldCheck size={18} color="#1ba672" /> Safe Prep Windows (No Advance Holding)
          </h3>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            <strong>Lunch:</strong> {data.policy.lunchPrepWindow} · Cut-off {data.policy.lunchCutoff}
            <br />
            <strong>Dinner:</strong> {data.policy.dinnerPrepWindow} · Cut-off {data.policy.dinnerCutoff}
            <br />
            <span style={{ color: '#065f46', fontWeight: 600 }}>{data.policy.safetyGuarantee}</span>
          </p>
        </div>
        <div className="panel" style={{ marginBottom: 0 }}>
          <h3 className="panel-title" style={{ fontSize: 15 }}>
            <Clock size={18} color="#fc8019" /> Skip, Pause &amp; Refund Policy
          </h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            <li>{data.policy.skipPolicy}</li>
            <li>{data.policy.pausePolicy}</li>
            <li>{data.policy.cancelPolicy}</li>
          </ul>
        </div>
      </div>

      {/* Main Configurator + Live Summary */}
      <div className="campus-layout" style={{ marginTop: 22 }}>
        <div>
          <h2 className="section-title" style={{ fontSize: 20, marginBottom: 12 }}>
            1. Pick a Partner Rotation Plan ({data.catalog.length} curated options)
          </h2>
          <div className="plan-catalog-grid">
            {data.catalog.map((plan) => (
              <button
                key={plan.id}
                type="button"
                className={`plan-card ${selectedPlanId === plan.id ? 'active' : ''}`}
                onClick={() => setSelectedPlanId(plan.id)}
              >
                <SafeImage src={plan.image} alt={plan.name} className="plan-card-img" />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <span className={`diet-mark ${plan.veg ? '' : 'non-veg'}`} />
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 700 }}>
                    {plan.restaurantName}
                  </span>
                </div>
                <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>{plan.name}</div>
                <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {plan.tagline}
                </p>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#065f46' }}>
                  From ₹{plan.pricing.BOTH}/meal · {plan.onTimeRate}% on-time
                </div>
              </button>
            ))}
          </div>

          {/* Defined Menu Rotation Table */}
          {selectedPlan && (
            <div className="panel" style={{ marginTop: 20 }}>
              <h2 className="panel-title" style={{ fontSize: 17 }}>
                <CalendarDays size={18} color="#fc8019" /> Defined Menu Rotation — {selectedPlan.name}
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 12 }}>
                Fixed weekly rotation keeps pricing affordable and ingredient planning predictable for the kitchen.
              </p>
              <div style={{ overflowX: 'auto' }}>
                <table className="econ-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Lunch (12:30 PM)</th>
                      <th>Dinner (8:30 PM)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.days.map((d) => (
                      <tr key={d} style={{ opacity: days.includes(d) ? 1 : 0.45 }}>
                        <td>
                          <strong>{d}</strong>
                        </td>
                        <td>{selectedPlan.rotation[d]?.LUNCH}</td>
                        <td>{selectedPlan.rotation[d]?.DINNER}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Plan Builder */}
        <aside className="slot-cart-sticky">
          <div className="panel" style={{ borderColor: 'var(--brand)' }}>
            <h2 className="panel-title" style={{ fontSize: 17 }}>
              2. Configure Your Plan
            </h2>

            <div className="field">
              <label>Plan Cadence</label>
              <div className="segmented-toggle" style={{ width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={cadence === 'WEEKLY' ? 'active' : ''}
                  onClick={() => setCadence('WEEKLY')}
                >
                  Weekly (1 wk)
                </button>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={cadence === 'MONTHLY' ? 'active' : ''}
                  onClick={() => setCadence('MONTHLY')}
                >
                  Monthly (4 wks)
                </button>
              </div>
            </div>

            <div className="field">
              <label>Meal Slot Type</label>
              <div className="segmented-toggle three-way" style={{ width: '100%' }}>
                {['LUNCH', 'DINNER', 'BOTH'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    style={{ flex: 1, justifyContent: 'center' }}
                    className={slotType === st ? 'active' : ''}
                    onClick={() => setSlotType(st)}
                  >
                    {st === 'BOTH' ? 'Both' : st === 'LUNCH' ? 'Lunch' : 'Dinner'}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Choose Meal Days ({days.length} selected)</label>
              <div className="day-chips">
                {data.days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`day-chip ${days.includes(d) ? 'active' : ''}`}
                    onClick={() => toggleDay(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Fulfilment Choice</label>
              <div className="segmented-toggle" style={{ width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={fulfillmentMethod === 'DROP' ? 'active' : ''}
                  onClick={() => setFulfillmentMethod('DROP')}
                >
                  <Bike size={14} /> Campus Drop (₹7)
                </button>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={fulfillmentMethod === 'PICKUP' ? 'active' : ''}
                  onClick={() => setFulfillmentMethod('PICKUP')}
                >
                  <Store size={14} /> Self-pickup (₹0)
                </button>
              </div>
            </div>

            {fulfillmentMethod === 'DROP' && (
              <div className="field">
                <label>Common Hostel / PG Drop Gate</label>
                <select value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
                  {data.hostels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.cluster})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field">
              <label>Payment Method (Prepaid Demo)</label>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="WALLET">Swiggy Money / Wallet</option>
              </select>
            </div>

            {pricingPreview && (
              <div style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12 }}>
                <div className="bill-row">
                  <span>Per-meal food price</span>
                  <span>₹{pricingPreview.pricePerMeal}</span>
                </div>
                <div className="bill-row">
                  <span>Per-meal {fulfillmentMethod === 'PICKUP' ? 'pickup fee' : 'drop fee'}</span>
                  <span>₹{pricingPreview.dropFeePerMeal}</span>
                </div>
                <div className="bill-row">
                  <span>Per-meal GST (5%)</span>
                  <span>₹{pricingPreview.gstPerMeal}</span>
                </div>
                <div className="bill-row" style={{ fontWeight: 700, color: '#065f46' }}>
                  <span>All-in per meal</span>
                  <span>₹{pricingPreview.allInPerMeal}</span>
                </div>
                <div className="bill-row">
                  <span>Total committed meals</span>
                  <span>{pricingPreview.totalMeals} meals ({pricingPreview.weeks} wk)</span>
                </div>
                <div className="bill-row total">
                  <span>TOTAL TO PAY</span>
                  <span>₹{pricingPreview.totalPaid}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: 14, padding: '13px 16px' }}
              disabled={subscribing}
              onClick={handleSubscribe}
            >
              {subscribing
                ? 'Starting plan...'
                : `START ${cadence} PLAN · ₹${pricingPreview?.totalPaid || 0}`}
            </button>
          </div>
        </aside>
      </div>

      {/* Active & Past Meal Plans */}
      <section style={{ marginTop: 32 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <h2 className="section-title" style={{ margin: 0, fontSize: 21 }}>
            My Meal Plans ({data.myPlans.length})
          </h2>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={simulatePastCutoff}
              onChange={(e) => setSimulatePastCutoff(e.target.checked)}
              style={{ accentColor: 'var(--brand)' }}
            />
            Simulate past cut-off when testing Skip
          </label>
        </div>

        {data.myPlans.length === 0 ? (
          <div className="empty-state" style={{ padding: '36px 20px' }}>
            <h2>No active meal plans yet</h2>
            <p>Configure a weekly or monthly plan above to see pause, skip-day cut-off, refund credits, and live provider forecast integration.</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            {data.myPlans.map((plan) => (
              <div key={plan.id} className="panel" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        className={`status-pill ${
                          plan.status === 'ACTIVE'
                            ? 'DELIVERED'
                            : plan.status === 'CANCELLED'
                            ? 'CANCELLED'
                            : ''
                        }`}
                      >
                        {plan.status}
                      </span>
                      <strong>{plan.id}</strong>
                      <span className="tag-mini">{plan.cadence}</span>
                      <span className="tag-mini">{plan.slotType}</span>
                      <span className="tag-mini">{plan.fulfillmentMethod === 'PICKUP' ? 'Self-pickup' : 'Campus / PG Drop'}</span>
                    </div>
                    <h3 style={{ margin: '8px 0 3px', fontSize: 18, fontWeight: 800 }}>
                      {plan.planName} — {plan.restaurantName}
                    </h3>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      Days: <strong>{plan.days.join(', ')}</strong> · ₹{plan.allInPerMeal}/meal all-in ·{' '}
                      {plan.fulfillmentMethod === 'PICKUP' ? 'Kitchen Counter Pickup' : plan.hostel.name}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', fontSize: 13 }}>
                    <div>
                      Paid: <strong>₹{plan.totalPaid}</strong> · Refunded:{' '}
                      <strong style={{ color: 'var(--veg)' }}>₹{plan.refundedAmount || 0}</strong>
                    </div>
                    <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                      {plan.remainingMeals} remaining · {plan.skippedCount} skipped
                    </div>
                  </div>
                </div>

                {plan.status !== 'CANCELLED' && (
                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                    {plan.status === 'ACTIVE' && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                        <select
                          className="filter-select"
                          value={skipDayMap[plan.id] || plan.days[0]}
                          onChange={(e) => setSkipDayMap((m) => ({ ...m, [plan.id]: e.target.value }))}
                        >
                          {plan.days.map((d) => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                        {plan.slotType === 'BOTH' && (
                          <select
                            className="filter-select"
                            value={skipSlotMap[plan.id] || 'LUNCH'}
                            onChange={(e) => setSkipSlotMap((m) => ({ ...m, [plan.id]: e.target.value }))}
                          >
                            <option value="LUNCH">Lunch</option>
                            <option value="DINNER">Dinner</option>
                          </select>
                        )}
                        <button type="button" className="btn btn-outline" style={{ padding: '7px 12px', fontSize: 12 }} onClick={() => handleSkip(plan)}>
                          <SkipForward size={14} /> Skip Day (Refund ₹{plan.allInPerMeal})
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-dark" style={{ padding: '7px 12px', fontSize: 12 }} onClick={() => handlePauseToggle(plan.id)}>
                        {plan.status === 'ACTIVE' ? (
                          <>
                            <PauseCircle size={14} /> Pause Plan
                          </>
                        ) : (
                          <>
                            <PlayCircle size={14} /> Resume Plan
                          </>
                        )}
                      </button>
                      <button type="button" className="btn btn-danger-outline" style={{ padding: '7px 12px', fontSize: 12 }} onClick={() => handleCancel(plan.id)}>
                        <XCircle size={14} /> Cancel (Pro-rata Refund)
                      </button>
                    </div>
                  </div>
                )}

                {plan.skippedDates?.length > 0 && (
                  <div style={{ marginTop: 10, fontSize: 12, color: '#065f46', background: '#ecfdf5', padding: '8px 12px', borderRadius: 8 }}>
                    <CheckCircle2 size={13} style={{ display: 'inline', marginRight: 5 }} />
                    Skipped &amp; refunded:{' '}
                    {plan.skippedDates.map((s) => `${s.day} ${s.slot} (₹${s.refundAmount})`).join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
