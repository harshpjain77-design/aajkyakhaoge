import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  ChefHat,
  Clock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';

export default function CampusForecastPage() {
  const { toast } = useApp();
  const [selectedDay, setSelectedDay] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (dayParam = '') => {
    setLoading(true);
    try {
      const qs = dayParam ? `?day=${dayParam}` : '';
      const res = await apiFetch(`/api/campus/forecast${qs}`);
      setData(res);
      setSelectedDay(res.selectedDay);
    } catch (err) {
      toast(err.message || 'Could not load provider forecast.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="container section">
        <div className="skeleton" style={{ height: 160, marginBottom: 18 }} />
        <div className="skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="container" style={{ paddingBottom: 60 }}>
      {/* Hero */}
      <section className="campus-hero" style={{ marginTop: 20 }}>
        <div className="campus-hero-top">
          <div>
            <div className="campus-eyebrow">
              <span className="dot" /> Sections 6.3 &amp; 6.4 · Provider Consolidated Forecast
            </div>
            <h1 className="campus-title">
              Scheduled demand, <span>not just a shared cart</span>.
            </h1>
            <p className="campus-promise">
              Students order independently or commit to weekly/monthly plans. Partner kitchens receive
              one consolidated portion forecast per slot and drop gate so they can procure ingredients,
              staff properly, and cook strictly inside safe operating windows.
            </p>
          </div>
          <button type="button" className="btn btn-dark" onClick={() => load(selectedDay)}>
            <RefreshCw size={14} /> Refresh Forecast
          </button>
        </div>

        {/* Day Selector */}
        <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span className="allin-label">Forecast Day</span>
          {data.days.map((d) => (
            <button
              key={d}
              type="button"
              className={`day-chip ${selectedDay === d ? 'active' : ''}`}
              onClick={() => load(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </section>

      {/* Summary KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Confirmed Portions ({selectedDay})</div>
          <div className="kpi-value pos">{data.totals.totalPortions}</div>
          <div className="kpi-sub">All partner kitchens combined</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Committed Meal Plans</div>
          <div className="kpi-value">{data.totals.committedPlanPortions}</div>
          <div className="kpi-sub">
            {data.totals.pausedPlansExcluded} paused · {data.totals.skippedMealsExcluded} skipped excluded
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">One-Off Scheduled Drop Orders</div>
          <div className="kpi-value">{data.totals.oneOffDropOrders}</div>
          <div className="kpi-sub">Independent student orders</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Fulfilment Split</div>
          <div className="kpi-value" style={{ fontSize: 22 }}>
            {data.totals.dropPortions} Drop / {data.totals.pickupPortions} Pickup
          </div>
          <div className="kpi-sub">Consolidated gate routes vs counter pickup</div>
        </div>
      </div>

      {/* Per-Provider Prep Forecast Cards */}
      <div style={{ display: 'grid', gap: 18 }}>
        {data.providers.map((prov) => (
          <div key={prov.partnerId} className="partner-card" style={{ marginBottom: 0 }}>
            <div className="partner-head">
              <div>
                <h2 style={{ margin: '0 0 3px', fontSize: 19, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <ChefHat size={19} color="#fc8019" /> {prov.restaurantName}
                </h2>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {prov.cuisine} · Prep lead {prov.prepLeadMins} mins · {prov.onTimeRate}% on-time record
                </div>
              </div>
              <span className="slot-pill">
                {prov.totalDayPortions} portions on {selectedDay}
              </span>
            </div>

            <div className="forecast-slot-grid">
              {prov.slots.map((slot) => (
                <div key={slot.slotId} className="forecast-slot-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{slot.label}</h3>
                    <strong style={{ fontSize: 16, color: 'var(--veg)' }}>
                      {slot.totalPortions} portions
                    </strong>
                  </div>

                  <div className="forecast-meta">
                    <span>
                      <Clock size={12} /> Cut-off: <strong>{slot.cutoffTime}</strong>
                    </span>
                    <span style={{ color: '#065f46' }}>
                      <ShieldCheck size={12} /> Cook window: <strong>{slot.safePrepWindow}</strong>
                    </span>
                  </div>

                  <div className="forecast-chips">
                    <span className="allin-fee-pill">Plan committed: {slot.committedPlanPortions}</span>
                    <span className="allin-fee-pill">One-off drops: {slot.oneOffDropOrders}</span>
                    <span className="allin-fee-pill ok">Drop: {slot.dropPortions}</span>
                    <span className="allin-fee-pill">Pickup: {slot.pickupPortions}</span>
                  </div>

                  {slot.dishes.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div className="allin-label" style={{ marginBottom: 6 }}>Kitchen Prep List</div>
                      {slot.dishes.map((d) => (
                        <div key={d.name} className="forecast-line">
                          <span>{d.name}</span>
                          <strong>× {d.count}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--text-muted)' }}>
                      No confirmed portions for this window yet.
                    </div>
                  )}

                  {slot.hostels.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
                      <div className="allin-label" style={{ marginBottom: 4 }}>Drop Gate Grouping</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {slot.hostels.map((h) => (
                          <span key={h.name} className="tag-mini">
                            {h.name}: {h.count}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="demo-note" style={{ marginTop: 20 }}>
        <strong>Operating Note:</strong> {data.disclaimer}
      </div>
    </div>
  );
}
