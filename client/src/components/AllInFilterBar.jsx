import React, { useEffect, useState } from 'react';
import { Bike, CalendarClock, Clock, SlidersHorizontal, Store, TrendingUp, Wallet, X } from 'lucide-react';

const PRESETS = [150, 175, 200];

const FULFILLMENT_CHOICES = [
  { key: 'PICKUP', label: 'Self-pickup', icon: Store },
  { key: 'DROP', label: 'Campus / PG Drop', icon: CalendarClock },
  { key: 'DELIVERY', label: 'Delivery', icon: Bike },
];

export default function AllInFilterBar({
  mode = 'regular',
  maxTotal,
  onMaxTotalChange,
  fulfillment,
  onFulfillmentChange,
  timeTier,
  onTimeTierChange,
  demandTier,
  onDemandTierChange,
  pricingMeta = null,
  summaryText = '',
  addresses = [],
  selectedAddressId = '',
  onAddressChange = null,
}) {
  const [customVal, setCustomVal] = useState(maxTotal ? String(maxTotal) : '');
  const [showSimulator, setShowSimulator] = useState(false);

  useEffect(() => {
    setCustomVal(maxTotal ? String(maxTotal) : '');
  }, [maxTotal]);

  const isPickup = fulfillment === 'PICKUP';
  const isDrop = fulfillment === 'DROP';
  const simActive = timeTier !== 'auto' || demandTier !== 'auto';

  const applyCustom = (e) => {
    e.preventDefault();
    const num = Number(customVal);
    if (!customVal.trim() || Number.isNaN(num) || num <= 0) {
      onMaxTotalChange(null);
      return;
    }
    onMaxTotalChange(Math.max(50, Math.min(2000, Math.round(num))));
  };

  const activeTimeFee = isPickup ? 0 : pricingMeta?.timeFee || 0;
  const activeDemandFee = isPickup ? 0 : pricingMeta?.demandFee || 0;
  const activeDistanceFee = isPickup ? 0 : pricingMeta?.distanceFee || 0;
  const activeBaseFee = isPickup
    ? 0
    : isDrop
    ? pricingMeta?.baseDropFee ?? pricingMeta?.baseDeliveryFee ?? 7
    : 39;
  const activePlatformFee =
    pricingMeta?.platformFee !== undefined
      ? pricingMeta.platformFee
      : isDrop
      ? 0
      : mode === 'campus' && isPickup
      ? 0
      : 6;

  return (
    <div className="allin-bar compact">
      <div className="allin-bar-row">
        {/* 3 Fulfilment Choices */}
        <div className="segmented-toggle three-way" role="tablist" aria-label="Fulfilment choices">
          {FULFILLMENT_CHOICES.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={fulfillment === key}
              className={fulfillment === key ? 'active' : ''}
              onClick={() => onFulfillmentChange(key)}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {/* All-In Budget Chips */}
        <div className="allin-chips">
          <span className="allin-label" style={{ marginRight: 2 }}>
            <Wallet size={12} /> Max:
          </span>
          <button
            type="button"
            className={`filter-chip allin-chip ${!maxTotal ? 'active' : ''}`}
            onClick={() => onMaxTotalChange(null)}
          >
            Any
          </button>
          {PRESETS.map((amt) => (
            <button
              key={amt}
              type="button"
              className={`filter-chip allin-chip ${maxTotal === amt ? 'active' : ''}`}
              onClick={() => onMaxTotalChange(maxTotal === amt ? null : amt)}
            >
              ₹{amt}
            </button>
          ))}
          <form className="allin-custom" onSubmit={applyCustom}>
            <span>₹</span>
            <input
              type="number"
              min={50}
              max={2000}
              placeholder="Other"
              value={customVal}
              onChange={(e) => setCustomVal(e.target.value)}
              aria-label="Custom max all-in total"
            />
            <button type="submit">Go</button>
            {maxTotal && (
              <button
                type="button"
                className="clear-x"
                onClick={() => {
                  setCustomVal('');
                  onMaxTotalChange(null);
                }}
                aria-label="Clear max all-in filter"
              >
                <X size={11} />
              </button>
            )}
          </form>
        </div>

        {/* Compact Simulator Toggle */}
        <button
          type="button"
          className={`filter-chip allin-chip ${showSimulator || simActive ? 'active' : ''}`}
          onClick={() => setShowSimulator((s) => !s)}
          title="Simulate address, time, and demand fee changes"
        >
          <SlidersHorizontal size={12} />
          Fees{simActive ? ' •' : ''}
        </button>
      </div>

      {/* Clean 1-line active fee readout + summary */}
      <div className="allin-meta-strip">
        <div className="allin-meta-pills">
          {isPickup ? (
            <span className="allin-fee-pill ok">
              ₹0 delivery/surge{activePlatformFee > 0 ? ` · ₹${activePlatformFee} platform` : ''} · 5% GST
            </span>
          ) : (
            <>
              <span className="allin-fee-pill">
                {isDrop ? 'Drop' : 'Delivery'} ₹{activeBaseFee}
              </span>
              {activeDistanceFee > 0 && (
                <span className="allin-fee-pill warn">Distance +₹{activeDistanceFee}</span>
              )}
              {activeTimeFee > 0 && (
                <span className="allin-fee-pill warn">
                  <Clock size={11} /> {pricingMeta?.timeLabel} +₹{activeTimeFee}
                </span>
              )}
              {activeDemandFee > 0 && (
                <span className="allin-fee-pill warn">
                  <TrendingUp size={11} /> {pricingMeta?.demandLabel} +₹{activeDemandFee}
                </span>
              )}
              {activePlatformFee > 0 && (
                <span className="allin-fee-pill">Platform ₹{activePlatformFee}</span>
              )}
              <span className="allin-fee-pill">GST 5%</span>
            </>
          )}
        </div>
        {summaryText && <span className="allin-summary-text">{summaryText}</span>}
      </div>

      {/* Collapsible Demo Fee Simulator */}
      {showSimulator && (
        <div className="allin-sim-drawer">
          {mode === 'regular' && onAddressChange && addresses.length > 0 && (
            <label className="sim-field">
              <span>Address (Distance)</span>
              <select
                value={selectedAddressId}
                onChange={(e) => onAddressChange(e.target.value)}
              >
                <option value="">Nearby estimate (₹0)</option>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.city} ({a.pincode})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="sim-field">
            <span>
              <Clock size={11} /> Time Window
            </span>
            <select value={timeTier} onChange={(e) => onTimeTierChange(e.target.value)}>
              <option value="auto">Auto (Live Clock)</option>
              <option value="off_peak">Off-Peak (+₹0)</option>
              <option value="peak">Peak Hour (+₹{isDrop ? 5 : 10})</option>
              <option value="late_night">Late Night (+₹{isDrop ? 8 : 15})</option>
            </select>
          </label>

          <label className="sim-field">
            <span>
              <TrendingUp size={11} /> Demand Level
            </span>
            <select value={demandTier} onChange={(e) => onDemandTierChange(e.target.value)}>
              <option value="auto">Auto (Live Load)</option>
              <option value="normal">Normal (+₹0)</option>
              <option value="high">High Demand (+₹{isDrop ? 6 : 12})</option>
              <option value="surge">Peak Surge (+₹{isDrop ? 12 : 22})</option>
            </select>
          </label>

          {simActive && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ fontSize: 12, padding: '6px 10px', alignSelf: 'flex-end' }}
              onClick={() => {
                onTimeTierChange('auto');
                onDemandTierChange('auto');
              }}
            >
              Reset
            </button>
          )}
        </div>
      )}
    </div>
  );
}
