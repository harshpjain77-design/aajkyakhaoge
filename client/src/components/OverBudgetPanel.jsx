import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, Bike, CalendarClock, ChevronDown, ChevronUp, Store } from 'lucide-react';

const ICON_MAP = {
  PICKUP: Store,
  DROP: CalendarClock,
  DELIVERY: Bike,
};

/**
 * Section 6.5 — Collapsible Over-Budget & Fulfilment Fallback Panel.
 * Shows remaining charge allowance math (e.g., ₹149 meal under ₹200 cap = ₹51 left for mandatory charges)
 * and offers 1-click switching to Self-pickup or Scheduled Campus / PG Drop when they qualify.
 */
export default function OverBudgetPanel({
  maxTotal,
  activeFulfillment,
  items = [], // dish or restaurant entries with `allowance`
  kind = 'dish', // 'dish' | 'restaurant'
  onSwitchFulfillment,
  defaultOpen = false,
}) {
  const [open, setOpen] = useState(defaultOpen);

  if (!maxTotal || !items || items.length === 0) return null;

  const rescueCount = items.filter((entry) => {
    const allowance = kind === 'restaurant' ? entry.allInSummary?.cheapestAllowance : entry.allowance;
    return allowance?.fallbackOptions?.length > 0;
  }).length;

  return (
    <div className="overbudget-panel">
      <button
        type="button"
        className="overbudget-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', textAlign: 'left' }}>
          <AlertCircle size={18} color="#c2410c" />
          <strong>
            {items.length} {kind === 'restaurant' ? 'restaurant' : 'option'}
            {items.length === 1 ? '' : 's'} over your ₹{maxTotal} cap on{' '}
            {activeFulfillment === 'PICKUP'
              ? 'Self-pickup'
              : activeFulfillment === 'DROP'
              ? 'Campus / PG Drop'
              : 'Individual Delivery'}
          </strong>
          {rescueCount > 0 && (
            <span className="allin-fee-pill ok">
              {rescueCount} qualify via Pickup / Scheduled Drop
            </span>
          )}
        </div>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {open && (
        <div className="overbudget-body">
          <p className="overbudget-intro">
            Under a <strong>₹{maxTotal}</strong> ceiling, each item&apos;s remaining charge allowance
            is <code>₹{maxTotal} − listed price</code>. If mandatory charges exceed that allowance,
            we suggest <strong>Self-pickup</strong> or <strong>Scheduled Campus / PG Drop</strong> when
            they fit — or flag the option honestly as over budget.
          </p>

          <div className="overbudget-list">
            {items.map((entry) => {
              const allowance =
                kind === 'restaurant' ? entry.allInSummary?.cheapestAllowance : entry.allowance;
              if (!allowance) return null;

              const title =
                kind === 'restaurant'
                  ? `${entry.name} (${entry.allInSummary?.cheapestDishName || 'lowest dish'})`
                  : entry.name;
              const subtitle =
                kind === 'restaurant'
                  ? `${entry.area}, ${entry.city}`
                  : entry.restaurantName || entry.restaurant?.name || '';
              const linkTo =
                kind === 'restaurant'
                  ? `/restaurants/${entry.slug}`
                  : entry.restaurant?.slug
                  ? `/restaurants/${entry.restaurant.slug}`
                  : null;

              return (
                <div key={entry.id} className="overbudget-row">
                  <div className="overbudget-row-info">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {linkTo ? (
                        <Link to={linkTo} style={{ fontWeight: 800, fontSize: 14 }}>
                          {title}
                        </Link>
                      ) : (
                        <strong style={{ fontSize: 14 }}>{title}</strong>
                      )}
                      <span className="overbudget-badge">
                        Over by ₹{allowance.overBy}
                      </span>
                    </div>
                    {subtitle && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {subtitle}
                      </div>
                    )}
                    <div className="allowance-math">
                      Listed <strong>₹{allowance.itemPrice}</strong> →{' '}
                      <strong>₹{allowance.remainingAllowance}</strong> allowance for charges · Actual
                      charges <strong>₹{allowance.activeCharges}</strong> →{' '}
                      <strong style={{ color: '#be123c' }}>₹{allowance.activeTotal} all-in</strong>
                    </div>

                    {/* Side-by-side 3-way fulfilment prices */}
                    <div className="threeway-pills">
                      {['PICKUP', 'DROP', 'DELIVERY'].map((m) => {
                        const opt = allowance.options?.[m];
                        if (!opt) return null;
                        const Icon = ICON_MAP[m];
                        const isActive = m === activeFulfillment;
                        return (
                          <span
                            key={m}
                            className={`threeway-pill ${opt.qualifies ? 'fit' : 'miss'} ${isActive ? 'active' : ''}`}
                          >
                            <Icon size={11} /> {opt.label}: <strong>₹{opt.allInTotal}</strong>
                            {opt.qualifies ? ' ✓' : ` (+₹${opt.overBy})`}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="overbudget-actions">
                    {allowance.fallbackOptions?.length > 0 ? (
                      allowance.fallbackOptions.slice(0, 2).map((fb) => {
                        const Icon = ICON_MAP[fb.method];
                        return (
                          <button
                            key={fb.method}
                            type="button"
                            className="btn btn-outline overbudget-switch-btn"
                            onClick={() => onSwitchFulfillment?.(fb.method)}
                          >
                            <Icon size={13} />
                            Switch to {fb.label} (₹{fb.allInTotal})
                            <ArrowRight size={12} />
                          </button>
                        );
                      })
                    ) : (
                      <span className="overbudget-none">
                        Over ₹{maxTotal} on all 3 options
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
