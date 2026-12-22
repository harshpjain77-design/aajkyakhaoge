import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  Check,
  Clock,
  Copy,
  FastForward,
  KeyRound,
  MapPin,
  ShieldCheck,
  Tag,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';

function BagQrBadge({ code }) {
  // Deterministic lightweight visual matrix for quick gate scanning (works offline!)
  const seed = String(code || 'SWG').split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  const cells = [];
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const corner = (r < 2 && c < 2) || (r < 2 && c > 4) || (r > 4 && c < 2);
      const on = corner || ((seed >> ((r * 7 + c) % 24)) & 1) === 1;
      if (on) cells.push(<rect key={`${r}-${c}`} x={c * 8 + 4} y={r * 8 + 4} width="6.5" height="6.5" rx="1.2" fill="#1c1e21" />);
    }
  }
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" style={{ background: '#fff', borderRadius: 8, border: '1px solid #e5e7eb', flexShrink: 0 }} aria-label="Bag code pattern">
      {cells}
    </svg>
  );
}

const QUICK_TAGS = [
  'On-time drop',
  'Hot & fresh',
  'Value for money',
  'Filling portion',
  'Easy gate pickup',
  'Slightly delayed',
  'Cold on arrival',
  'Wrong item',
];

export default function CampusOrderPage() {
  const { id } = useParams();
  const { toast } = useApp();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [codeInput, setCodeInput] = useState('');
  const [handoverError, setHandoverError] = useState('');
  const [showMissed, setShowMissed] = useState(false);
  const [missedResolution, setMissedResolution] = useState('REDROP_NEXT_SLOT');
  const [missedNote, setMissedNote] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [offlineCached, setOfflineCached] = useState(false);
  const [waitSecsLeft, setWaitSecsLeft] = useState(600);

  const load = () => {
    apiFetch(`/api/campus/orders/${id}`)
      .then((d) => {
        setOrder(d.order);
        setError('');
        setOfflineCached(false);
        try {
          localStorage.setItem(`swiggy_drop_pass_${id}`, JSON.stringify(d.order));
        } catch {
          // ignore storage quota errors
        }
      })
      .catch((err) => {
        // Offline dead-zone resilience: fall back to locally cached bag pass!
        try {
          const cached = localStorage.getItem(`swiggy_drop_pass_${id}`);
          if (cached) {
            setOrder(JSON.parse(cached));
            setOfflineCached(true);
            setError('');
            return;
          }
        } catch {
          // ignore
        }
        setError(err.message || 'Order not found.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [id]);

  // Live 10-minute gate wait countdown while status is AT_GATE
  useEffect(() => {
    if (order?.status !== 'AT_GATE') return undefined;
    const startMs = order.atGateAt ? new Date(order.atGateAt).getTime() : Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      setWaitSecsLeft(Math.max(0, (order.gateWaitSeconds || 600) - elapsed));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [order?.status, order?.atGateAt, order?.gateWaitSeconds]);

  const copyProxyPass = async () => {
    if (!order) return;
    const text = `Hey! Can you grab my Swiggy Campus Drop?\nGate: ${order.hostel.name} (${order.hostel.dropRack || 'Main Gate Desk'})\nOrder: ${order.id}\nFriend Proxy PIN: ${order.proxyPin || order.bagCode}\nSeal ID: ${order.sealId || 'Verified'}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    toast('Proxy pickup pass copied! Share with your roommate.', 'success');
  };

  const handleAdvance = async () => {
    try {
      const d = await apiFetch(`/api/campus/orders/${id}/advance`, { method: 'POST' });
      setOrder(d.order);
      toast(`Status updated: ${d.order.status.replaceAll('_', ' ')}`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleHandover = async (e) => {
    e.preventDefault();
    setHandoverError('');
    try {
      const d = await apiFetch(`/api/campus/orders/${id}/handover`, {
        method: 'POST',
        body: { bagCode: codeInput.trim() },
      });
      setOrder(d.order);
      toast('Bag code verified! Enjoy your meal.', 'success');
    } catch (err) {
      setHandoverError(err.message);
    }
  };

  const handleMissed = async (e) => {
    e.preventDefault();
    try {
      const d = await apiFetch(`/api/campus/orders/${id}/missed-pickup`, {
        method: 'POST',
        body: { resolution: missedResolution, note: missedNote },
      });
      setOrder(d.order);
      setShowMissed(false);
      toast(`Support ticket ${d.ticket.id} created.`, 'default');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleCancel = async () => {
    try {
      const d = await apiFetch(`/api/campus/orders/${id}/cancel`, { method: 'POST' });
      setOrder(d.order);
      toast('Order cancelled before slot cut-off.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : prev.length < 4 ? [...prev, tag] : prev
    );
  };

  const handleRate = async () => {
    if (selectedTags.length === 0) return;
    try {
      const d = await apiFetch(`/api/campus/orders/${id}/rate`, {
        method: 'POST',
        body: { tags: selectedTags },
      });
      setOrder(d.order);
      toast('Thanks! Your tags now power Campus Picks.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (loading) {
    return (
      <div className="menu-container">
        <div className="skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="empty-state">
        <h2>Drop order not found</h2>
        <p>{error}</p>
        <Link to="/campus-drop/orders" className="btn btn-primary">
          Back to My Drops
        </Link>
      </div>
    );
  }

  return (
    <div className="menu-container">
      <div style={{ marginBottom: 12 }}>
        <Link to="/campus-drop/orders" className="btn btn-ghost" style={{ paddingLeft: 0 }}>
          <ArrowLeft size={16} /> All Campus Drops
        </Link>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <span
            className={`status-pill ${
              order.status === 'COLLECTED'
                ? 'DELIVERED'
                : order.status === 'CANCELLED' || order.status === 'MISSED_PICKUP'
                ? 'CANCELLED'
                : ''
            }`}
          >
            {order.status.replaceAll('_', ' ')}
          </span>
          <h1 className="section-title" style={{ marginTop: 8 }}>
            {order.slotLabel} · {order.id}
          </h1>
          <p className="section-subtitle">
            {order.hostel.name} · Cut-off {order.cutoffTime} · Gate drop {order.dropTime}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {order.canAdvance && (
            <button type="button" className="btn btn-primary" onClick={handleAdvance}>
              <FastForward size={15} /> Advance Stage (Demo Ops)
            </button>
          )}
          {order.canCancel && (
            <button type="button" className="btn btn-danger-outline" onClick={handleCancel}>
              <XCircle size={15} /> Cancel
            </button>
          )}
        </div>
      </div>

      <div className="split-grid-wide">
        <div>
          {/* Sealed Bag Code Pass (Offline-cached for hostel basement dead zones!) */}
          <div className="bag-pass">
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <BagQrBadge code={order.bagCode} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#9a3412' }}>
                  <ShieldCheck size={13} style={{ display: 'inline', marginRight: 4 }} />
                  Sealed Bag Pass · {order.sealId || 'Tamper-Sealed'}
                </div>
                <div className="bag-code" style={{ margin: '2px 0' }}>{order.bagCode}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  <strong>{order.hostel.dropRack || order.hostel.name}</strong>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#065f46', background: '#ecfdf5', padding: '2px 8px', borderRadius: 999 }}>
                    {offlineCached ? <><WifiOff size={10} style={{ display: 'inline', marginRight: 3 }} />Showing offline pass</> : '✓ Offline-ready cached'}
                  </span>
                  {order.proxyPin && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '3px 9px', fontSize: 11 }}
                      onClick={copyProxyPass}
                    >
                      <Copy size={11} /> Friend Proxy PIN: {order.proxyPin}
                    </button>
                  )}
                </div>
              </div>
            </div>
            {order.packingNote && (
              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--brand-border)', fontSize: 12, color: '#92400e', fontWeight: 600 }}>
                Thermal Check: {order.packingNote}
              </div>
            )}
          </div>

          {/* Bag Code Handover Form + Live 10:00 Gate Countdown */}
          {order.canHandover && (
            <div className="panel" style={{ borderColor: '#1ba672', background: '#f0fdf8' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                <h2 className="panel-title" style={{ margin: 0 }}>
                  <KeyRound size={19} color="#1ba672" /> Verify Gate Handover
                </h2>
                <span className="status-pill" style={{ background: waitSecsLeft < 120 ? '#fff1f2' : '#dcfce7', color: waitSecsLeft < 120 ? '#be123c' : '#166534' }}>
                  <Clock size={12} /> Gate wait: {String(Math.floor(waitSecsLeft / 60)).padStart(2, '0')}:{String(waitSecsLeft % 60).padStart(2, '0')} left
                </span>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                Enter sealed bag code (<code>{order.bagCode}</code>) or roommate Proxy PIN (<code>{order.proxyPin || order.bagCode}</code>).
              </p>
              {handoverError && <div className="error-banner">{handoverError}</div>}
              <form onSubmit={handleHandover} style={{ display: 'flex', gap: 10 }}>
                <input
                  type="text"
                  placeholder="e.g. B4-K9"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  style={{
                    flex: 1,
                    border: '1.5px solid #1ba672',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                  }}
                />
                <button type="submit" className="btn btn-veg">
                  Confirm Pickup
                </button>
              </form>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ marginTop: 10, padding: '6px 0', fontSize: 12, color: '#be123c' }}
                onClick={() => setShowMissed((s) => !s)}
              >
                <AlertTriangle size={14} /> Missed the 10-minute gate wait? Open support flow
              </button>
            </div>
          )}

          {/* Missed Pickup Flow */}
          {showMissed && (
            <form className="panel" onSubmit={handleMissed} style={{ borderColor: '#fecdd3', background: '#fff1f2' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Missed-Pickup Resolution</h3>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#881337' }}>
                Rider waits 10 minutes at the gate. Choose how you want to handle this drop.
              </p>
              <div className="field">
                <label>Preferred Resolution</label>
                <select value={missedResolution} onChange={(e) => setMissedResolution(e.target.value)}>
                  <option value="REDROP_NEXT_SLOT">Re-drop in next available slot</option>
                  <option value="REQUEST_REFUND">Request partial/full refund review</option>
                  <option value="CONTACT_SUPPORT">Escalate to Campus Gate Lead</option>
                </select>
              </div>
              <div className="field">
                <label>Short Note (optional)</label>
                <input
                  placeholder="Was stuck in lab / class..."
                  value={missedNote}
                  onChange={(e) => setMissedNote(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-danger-outline">
                Log Missed-Pickup Ticket
              </button>
            </form>
          )}

          {order.supportTicket && (
            <div className="error-banner" style={{ marginBottom: 18 }}>
              <strong>Support Ticket {order.supportTicket.id}</strong> ·{' '}
              {order.supportTicket.resolution.replaceAll('_', ' ')} — {order.supportTicket.note}
            </div>
          )}

          {/* Quick-Tag Rating (feeds Phase 2 Campus Picks) */}
          {order.canRate && (
            <div className="panel" style={{ borderColor: 'var(--brand-border)', background: '#fffaf5' }}>
              <h2 className="panel-title">
                <Tag size={18} color="#fc8019" /> Rate with Quick Tags
              </h2>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                Pick up to 4 tags from your verified order. These directly power <strong>Campus Picks</strong>!
              </p>
              <div className="city-chips" style={{ marginBottom: 14 }}>
                {QUICK_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`city-chip ${selectedTags.includes(tag) ? 'active' : ''}`}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedTags.length === 0}
                onClick={handleRate}
              >
                Submit Verified Tags
              </button>
            </div>
          )}

          {order.rating && (
            <div className="panel" style={{ borderColor: '#a7f3d0', background: '#ecfdf5' }}>
              <strong style={{ color: '#065f46', fontSize: 14 }}>
                ✓ Verified rating saved: {order.rating.tags.join(' · ')}
              </strong>
            </div>
          )}

          {/* Slot Lifecycle Timeline */}
          <div className="panel">
            <h2 className="panel-title">Slot Tracking Timeline</h2>
            {order.status === 'CANCELLED' ? (
              <div className="error-banner">Order cancelled before slot cut-off lock.</div>
            ) : order.status === 'MISSED_PICKUP' ? (
              <div className="error-banner">
                Marked as missed pickup after the 10-minute gate wait. Check your support ticket above.
              </div>
            ) : (
              <div className="timeline">
                {order.steps.map((step, idx) => {
                  const done = idx < order.stepIndex;
                  const active = idx === order.stepIndex;
                  return (
                    <div
                      key={step.key}
                      className={`timeline-step ${done ? 'done' : ''} ${active ? 'active' : ''}`}
                    >
                      <div className="timeline-dot">
                        {done || active ? <Check size={14} /> : idx + 1}
                      </div>
                      <div>
                        <h4>
                          {step.label}{' '}
                          <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>
                            · {step.timeHint}
                          </span>
                        </h4>
                        <p>{step.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="demo-note">
              Simulated slot operations for demo evaluation. Use <strong>Advance Stage (Demo Ops)</strong>{' '}
              above to step through Slot Lock → Batch Preparing → Dispatched → At Hostel Gate.
            </div>
          </div>
        </div>

        {/* Right Info Column */}
        <div>
          <div className="panel">
            <h2 className="panel-title">
              <MapPin size={18} color="#fc8019" /> Gate &amp; Rider
            </h2>
            <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-secondary)' }}>
              <strong>{order.hostel.name}</strong>
              <br />
              {order.hostel.cluster} · Scheduled drop: {order.dropTime}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <span
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: 'var(--brand-soft)',
                  color: 'var(--brand)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <Bike size={18} />
              </span>
              <div style={{ fontSize: 13 }}>
                <strong>{order.rider.name}</strong>
                <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  Simulated gate rider · {order.rider.vehicle}
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <h2 className="panel-title">Drop Receipt</h2>
            {order.items.map((item) => (
              <div key={item.itemId} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 14 }}>
                <div>
                  <strong>{item.quantity} × {item.name}</strong>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.restaurantName}</div>
                </div>
                <strong>₹{item.price * item.quantity}</strong>
              </div>
            ))}
            <div style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12 }}>
              <div className="bill-row">
                <span>Meal Total</span>
                <span>₹{order.bill.itemTotal}</span>
              </div>
              <div className="bill-row">
                <span>
                  {order.fulfillmentMethod === 'PICKUP'
                    ? 'Self-pickup Fee'
                    : order.fulfillmentMethod === 'DELIVERY'
                    ? 'Individual Delivery Fee'
                    : 'Base Student Drop Fee'}
                </span>
                <span>₹{order.bill.studentFee}</span>
              </div>
              {(order.bill.platformFee || 0) > 0 && (
                <div className="bill-row">
                  <span>Platform Fee</span>
                  <span>₹{order.bill.platformFee}</span>
                </div>
              )}
              {(order.bill.distanceFee || 0) > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>Gate Distance Charge</span>
                  <span>+₹{order.bill.distanceFee}</span>
                </div>
              )}
              {(order.bill.timeFee || 0) > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>{order.bill.pricingFactors?.timeLabel || 'Peak'} Time Fee</span>
                  <span>+₹{order.bill.timeFee}</span>
                </div>
              )}
              {(order.bill.demandFee || 0) > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>{order.bill.pricingFactors?.demandLabel || 'Demand'} Surge</span>
                  <span>+₹{order.bill.demandFee}</span>
                </div>
              )}
              <div className="bill-row">
                <span>GST (5%)</span>
                <span>₹{order.bill.gst}</span>
              </div>
              <div className="bill-row discount">
                <span>Saved vs Solo Delivery</span>
                <span>₹{order.bill.studentSavings}</span>
              </div>
              <div className="bill-row total">
                <span>Total Paid ({order.paymentMethod})</span>
                <span>₹{order.bill.toPay}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
