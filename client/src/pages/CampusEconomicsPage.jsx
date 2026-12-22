import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Ban, Calculator, CheckCircle2, TrendingUp } from 'lucide-react';
import { apiFetch } from '../api/client';

export default function CampusEconomicsPage() {
  const [data, setData] = useState(null);
  const [ops, setOps] = useState(null);
  const [mealPrice, setMealPrice] = useState(120);
  const [commissionPct, setCommissionPct] = useState(20);
  const [studentFee, setStudentFee] = useState(7);
  const [riderCost, setRiderCost] = useState(60);
  const [ordersPerTrip, setOrdersPerTrip] = useState(5);
  const [dailyOrders, setDailyOrders] = useState(60);
  const [discountType, setDiscountType] = useState('none');

  useEffect(() => {
    apiFetch('/api/campus/economics')
      .then((d) => setData(d))
      .catch(() => {});
    apiFetch('/api/campus/ops')
      .then((o) => setOps(o))
      .catch(() => {});
  }, []);

  const calc = useMemo(() => {
    const otherVar = 6;
    const foodCost = 48;
    const packaging = 8;
    const restDisc = discountType === 'restaurant_10' ? Math.round(mealPrice * 0.1) : 0;
    const swiggyDisc = discountType === 'swiggy_15' ? Math.round(mealPrice * 0.15) : 0;
    const netMeal = mealPrice - restDisc;
    const comm = Math.round((netMeal * commissionPct) / 100);
    const riderPerOrder = riderCost / ordersPerTrip;
    const contrib = comm + studentFee - otherVar - riderPerOrder - swiggyDisc;
    const marginBeforeRider = comm + studentFee - otherVar - swiggyDisc;
    const breakEven = marginBeforeRider > 0 ? riderCost / marginBeforeRider : Infinity;
    const monthlyOrders = dailyOrders * 26;
    const monthlyContrib = Math.round(monthlyOrders * contrib);
    const afterLead = monthlyContrib - 25000;
    return {
      comm,
      riderPerOrder,
      contrib,
      breakEven,
      studentPays: mealPrice - restDisc - swiggyDisc + studentFee,
      soloPays: mealPrice + 30,
      restKeeps: netMeal - comm - foodCost - packaging,
      monthlyOrders,
      monthlyContrib,
      afterLead,
    };
  }, [mealPrice, commissionPct, studentFee, riderCost, ordersPerTrip, dailyOrders, discountType]);

  return (
    <div className="container section" style={{ paddingBottom: 64 }}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/campus-drop" className="btn btn-ghost" style={{ paddingLeft: 0 }}>
          <ArrowLeft size={16} /> Back to Campus Drop
        </Link>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14, marginBottom: 18 }}>
        <div>
          <span className="status-pill">
            FOOD FOR THOUGHT 2.0 · UNIT ECONOMICS
          </span>
          <h1 className="section-title" style={{ marginTop: 8 }}>
            Campus Drop Economics &amp; Pilot Gates
          </h1>
          <p className="section-subtitle">
            All figures are <strong>planning assumptions</strong> from the draft execution plan (not actual Swiggy data).
          </p>
        </div>
      </div>

      {/* Interactive Calculator KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Swiggy Contribution / Order</div>
          <div className={`kpi-value ${calc.contrib >= 0 ? 'pos' : 'neg'}`}>
            {calc.contrib >= 0 ? `₹${calc.contrib.toFixed(1)}` : `−₹${Math.abs(calc.contrib).toFixed(1)}`}
          </div>
          <div className="kpi-sub">
            ₹{calc.comm} comm + ₹{studentFee} fee − ₹6 var − ₹{calc.riderPerOrder.toFixed(1)} rider
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Break-even Orders / Trip</div>
          <div className="kpi-value">
            {Number.isFinite(calc.breakEven) ? calc.breakEven.toFixed(1) : '∞'}
          </div>
          <div className="kpi-sub">Launch gate: 5.0 orders / trip</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Student Pays vs Solo</div>
          <div className="kpi-value pos">₹{calc.studentPays}</div>
          <div className="kpi-sub">vs ₹{calc.soloPays} solo (saves ₹{calc.soloPays - calc.studentPays})</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Monthly Net (after ₹25k lead)</div>
          <div className={`kpi-value ${calc.afterLead >= 0 ? 'pos' : 'neg'}`}>
            {calc.afterLead >= 0
              ? `₹${calc.afterLead.toLocaleString('en-IN')}`
              : `−₹${Math.abs(calc.afterLead).toLocaleString('en-IN')}`}
          </div>
          <div className="kpi-sub">{calc.monthlyOrders.toLocaleString('en-IN')} orders / 26 days</div>
        </div>
      </div>

      <div className="split-grid-equal">
        <div className="panel">
          <h2 className="panel-title">
            <Calculator size={19} color="#fc8019" /> Live Economics Simulator
          </h2>

          <div className="slider-row">
            <label>Orders per trip</label>
            <input type="range" min={1} max={12} value={ordersPerTrip} onChange={(e) => setOrdersPerTrip(Number(e.target.value))} />
            <strong>{ordersPerTrip} orders</strong>
          </div>
          <div className="slider-row">
            <label>Avg meal price (₹)</label>
            <input type="range" min={80} max={200} step={5} value={mealPrice} onChange={(e) => setMealPrice(Number(e.target.value))} />
            <strong>₹{mealPrice}</strong>
          </div>
          <div className="slider-row">
            <label>Commission (%)</label>
            <input type="range" min={10} max={30} value={commissionPct} onChange={(e) => setCommissionPct(Number(e.target.value))} />
            <strong>{commissionPct}%</strong>
          </div>
          <div className="slider-row">
            <label>Student drop fee (₹)</label>
            <input type="range" min={0} max={20} value={studentFee} onChange={(e) => setStudentFee(Number(e.target.value))} />
            <strong>₹{studentFee}</strong>
          </div>
          <div className="slider-row">
            <label>Rider cost / trip (₹)</label>
            <input type="range" min={40} max={100} step={5} value={riderCost} onChange={(e) => setRiderCost(Number(e.target.value))} />
            <strong>₹{riderCost}</strong>
          </div>
          <div className="slider-row">
            <label>Orders / day (26 days)</label>
            <input type="range" min={20} max={150} step={5} value={dailyOrders} onChange={(e) => setDailyOrders(Number(e.target.value))} />
            <strong>{dailyOrders}/day</strong>
          </div>

          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
              Discount Policy Test
            </div>
            <div className="city-chips">
              <button type="button" className={`city-chip ${discountType === 'none' ? 'active' : ''}`} onClick={() => setDiscountType('none')}>
                No Discount
              </button>
              <button type="button" className={`city-chip ${discountType === 'restaurant_10' ? 'active' : ''}`} onClick={() => setDiscountType('restaurant_10')}>
                10% Restaurant-funded
              </button>
              <button type="button" className={`city-chip ${discountType === 'swiggy_15' ? 'active' : ''}`} onClick={() => setDiscountType('swiggy_15')}>
                15% Swiggy-funded
              </button>
            </div>
          </div>

          {discountType === 'swiggy_15' && (
            <div className="error-banner" style={{ marginTop: 14 }}>
              <AlertTriangle size={14} style={{ display: 'inline', marginRight: 6 }} />
              <strong>PM Rule Violated:</strong> A 15% Swiggy-funded discount erases contribution to ~₹1 even at 10 orders/trip. Do not fund deep discounts on ₹120 baskets.
            </div>
          )}
        </div>

        <div className="panel">
          <h2 className="panel-title">
            <TrendingUp size={19} color="#1ba672" /> Baseline Contribution by Trip Density
          </h2>
          <div className="table-wrap">
            <table className="econ-table">
              <thead>
                <tr>
                  <th>Orders / Trip</th>
                  <th>Rider / Order</th>
                  <th>Swiggy Contrib.</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(data?.tableRows || []).map((row) => (
                  <tr key={row.ordersPerTrip}>
                    <td><strong>{row.ordersPerTrip}</strong></td>
                    <td>₹{row.riderPerOrder}</td>
                    <td style={{ fontWeight: 800, color: row.swiggyContribution >= 0 ? 'var(--veg-ink)' : 'var(--non-veg)' }}>
                      {row.swiggyContribution >= 0 ? `₹${row.swiggyContribution}` : `−₹${Math.abs(row.swiggyContribution)}`}
                    </td>
                    <td>
                      <span className={`status-pill ${row.ordersPerTrip >= 5 ? 'DELIVERED' : row.swiggyContribution < 0 ? 'CANCELLED' : ''}`}>
                        {row.ordersPerTrip >= 5 ? 'Launch Gate' : row.swiggyContribution >= 0 ? 'Profitable' : 'Loss'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="demo-note" style={{ marginTop: 16 }}>
            <strong>Public Scale Context:</strong> A public summary of Swiggy&apos;s FY26 results puts
            food delivery AOV at <strong>₹484</strong> and contribution margin at <strong>7.5%</strong>.
            Small ₹120 student baskets are harder than that average — density and repeat use decide this business.
          </div>
        </div>
      </div>

      {/* Live Batch Tickets */}
      {data?.activeBatches && (
        <div className="panel">
          <h2 className="panel-title">Live Slot Batch Tickets (Grouped by Hostel Gate)</h2>
          <div className="table-wrap">
            <table className="econ-table">
              <thead>
                <tr>
                  <th>Slot</th>
                  <th>Hostel Gate</th>
                  <th>Orders</th>
                  <th>Partner Kitchens</th>
                  <th>Est. Contrib / Order</th>
                  <th>Gate Status</th>
                </tr>
              </thead>
              <tbody>
                {data.activeBatches.map((b, idx) => (
                  <tr key={idx}>
                    <td><strong>{b.slotLabel}</strong></td>
                    <td>{b.hostelName}</td>
                    <td><strong>{b.orders}</strong></td>
                    <td>{b.restaurants.join(', ')}</td>
                    <td style={{ fontWeight: 700, color: b.contributionPerOrder >= 0 ? 'var(--veg-ink)' : 'var(--non-veg)' }}>
                      ₹{b.contributionPerOrder}
                    </td>
                    <td>
                      <span className={`status-pill ${b.status === 'LAUNCH_GATE_MET' ? 'DELIVERED' : ''}`}>
                        {b.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ops Engine: Kitchen Staggered Tickets + Auto-Split Trips */}
      {ops && (
        <>
          <div className="panel">
            <h2 className="panel-title">Auto-Split Rider Trip Manifests (Max {ops.maxBagsPerTrip} Bags / Trip)</h2>
            <p className="section-subtitle" style={{ marginBottom: 12 }}>
              Orders are clustered by hostel gate proximity and automatically split above {ops.maxBagsPerTrip} bags to protect transit time and thermal quality.
            </p>
            <div className="table-wrap">
              <table className="econ-table">
                <thead>
                  <tr>
                    <th>Trip</th>
                    <th>Cluster</th>
                    <th>Bags</th>
                    <th>Route Sequence (Pickups → Gates)</th>
                    <th>Est. Transit</th>
                    <th>Thermal Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {ops.trips.map((t) => (
                    <tr key={t.tripId}>
                      <td><strong>{t.tripId}</strong><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.slotLabel}</div></td>
                      <td>{t.cluster}</td>
                      <td><strong>{t.bagCount}/{t.maxBags}</strong></td>
                      <td style={{ fontSize: 12.5 }}>
                        {t.pickupSequence.join(' + ')} → <strong>{t.dropSequence.join(' → ')}</strong>
                      </td>
                      <td>~{t.estTransitMins} mins</td>
                      <td>
                        <span className={`status-pill ${t.thermalRisk === 'THERMAL_SAFE' ? 'DELIVERED' : t.thermalRisk === 'SPLIT_RECOMMENDED' ? 'CANCELLED' : ''}`}>
                          {t.thermalRisk.replaceAll('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <h2 className="panel-title">Consolidated Kitchen Batch Tickets (Staggered Prep Timing)</h2>
            <p className="section-subtitle" style={{ marginBottom: 14 }}>
              Slow kitchens start earlier so every bag lands hot together at dispatch. Crisp-sensitive dishes (dosa/rolls) are flagged <strong>Pack Last</strong>.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
              {ops.kitchenTickets.map((kt) => (
                <div key={`${kt.slotId}-${kt.partnerId}`} className="ticket-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 8 }}>
                    <div>
                      <strong style={{ fontSize: 14 }}>{kt.restaurantName}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{kt.slotLabel} · Prep {kt.prepLeadMins}m</div>
                    </div>
                    <span className="status-pill neutral">
                      {kt.totalUnits} units
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 12, marginBottom: 10, color: 'var(--veg-ink)', fontWeight: 700 }}>
                    <span>Start: {kt.startCookingAt}</span>
                    <span>Pack by: {kt.packBy}</span>
                  </div>
                  <div style={{ display: 'grid', gap: 6, fontSize: 12.5 }}>
                    {kt.items.map((it) => (
                      <div key={it.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>{it.quantity} × {it.name}</span>
                        <span className={`tag-mini ${it.thermalClass === 'CRISP_SENSITIVE' ? 'tag-warn' : ''}`} style={{ flexShrink: 0 }}>
                          {it.thermalClass === 'CRISP_SENSITIVE' ? 'PACK LAST' : 'HOT HOLD'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <h2 className="panel-title">Research-Backed Hostel Drop Failure Modes &amp; Mitigations</h2>
            <div className="table-wrap">
              <table className="econ-table">
                <thead>
                  <tr>
                    <th>Real-World Failure Mode</th>
                    <th>Engineering / Ops Fix</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {ops.mitigations.map((m) => (
                    <tr key={m.failureMode}>
                      <td><strong>{m.failureMode}</strong></td>
                      <td>{m.solution}</td>
                      <td style={{ color: 'var(--veg-ink)', fontWeight: 700 }}>{m.impact}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Pilot Targets + Cut From MVP */}
      <div className="split-grid-wide">
        <div className="panel">
          <h2 className="panel-title">
            <CheckCircle2 size={19} color="#1ba672" /> Pilot Success &amp; Kill Targets
          </h2>
          <div className="table-wrap">
            <table className="econ-table">
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Target</th>
                  <th>Stop / Rethink If</th>
                </tr>
              </thead>
              <tbody>
                {(data?.pilotTargets || []).map((t) => (
                  <tr key={t.metric}>
                    <td><strong>{t.metric}</strong></td>
                    <td style={{ color: 'var(--veg-ink)', fontWeight: 700 }}>{t.target}</td>
                    <td style={{ color: 'var(--non-veg)', fontWeight: 600 }}>{t.stopIf}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <h2 className="panel-title">
            <Ban size={19} color="#e43b4f" /> Deliberately Cut From MVP
          </h2>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 10, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {(data?.cutFromMvp || []).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p style={{ marginTop: 14, fontSize: 12, color: 'var(--text-muted)' }}>
            Discipline beats feature bloat: everything either supports the hostel-gate drop loop or waits.
          </p>
        </div>
      </div>
    </div>
  );
}
