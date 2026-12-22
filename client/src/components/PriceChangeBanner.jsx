import React from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2 } from 'lucide-react';

export default function PriceChangeBanner({
  priceChange,
  maxTotal = null,
  currentToPay = 0,
  confirmed = false,
  onConfirmChange,
  onDismiss,
}) {
  const exceedsLimitOnly = !priceChange && maxTotal !== null && currentToPay > maxTotal;
  if (!priceChange && !exceedsLimitOnly) return null;

  const isIncrease = priceChange?.increased;
  const exceedsLimit =
    maxTotal !== null && (priceChange ? priceChange.newToPay > maxTotal : currentToPay > maxTotal);
  const needsConfirm = Boolean(isIncrease || exceedsLimit);
  const displayNew = priceChange ? priceChange.newToPay : currentToPay;
  const delta = priceChange?.delta || 0;

  return (
    <div
      className={`price-change-banner ${needsConfirm ? 'warn' : 'ok'}`}
      role="alert"
      aria-live="assertive"
    >
      <div className="price-change-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14 }}>
          {needsConfirm ? (
            <AlertTriangle size={18} color="#c2410c" />
          ) : (
            <CheckCircle2 size={18} color="#1ba672" />
          )}
          <span>
            {priceChange
              ? isIncrease
                ? 'Total updated — price increased before payment'
                : 'Total refreshed — you saved money!'
              : `Over your ₹${maxTotal} all-in limit`}
          </span>
        </div>

        {priceChange && (
          <span className={`delta-badge ${isIncrease ? 'up' : 'down'}`}>
            {isIncrease ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            ₹{priceChange.previousToPay} → ₹{priceChange.newToPay} ({delta > 0 ? `+₹${delta}` : `−₹${Math.abs(delta)}`})
          </span>
        )}
      </div>

      {priceChange?.reasons?.length > 0 && (
        <ul className="price-change-reasons">
          {priceChange.reasons.map((r, idx) => (
            <li key={idx}>{r}</li>
          ))}
        </ul>
      )}

      {exceedsLimit && (
        <div className="price-limit-note">
          Updated total (<strong>₹{displayNew}</strong>) exceeds your active all-in limit of{' '}
          <strong>₹{maxTotal}</strong> by <strong>₹{displayNew - maxTotal}</strong>. Switch to
          Self-Pickup, adjust items, or confirm below to continue.
        </div>
      )}

      {needsConfirm ? (
        <label className="price-confirm-check">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => onConfirmChange?.(e.target.checked)}
          />
          <span>
            I reviewed the updated total of <strong>₹{displayNew}</strong> and want to proceed with
            payment.
          </span>
        </label>
      ) : (
        onDismiss && (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '4px 8px', fontSize: 12, marginTop: 6 }}
            onClick={onDismiss}
          >
            Got it
          </button>
        )
      )}
    </div>
  );
}
