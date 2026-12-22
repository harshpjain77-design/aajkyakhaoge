import React from 'react';
import { useApp } from '../context/AppContext';

export default function ReplaceCartModal() {
  const { replacePrompt, setReplacePrompt, confirmReplaceCart } = useApp();
  if (!replacePrompt) return null;

  return (
    <div className="backdrop center" onClick={() => setReplacePrompt(null)}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Items already in cart</h3>
        <p style={{ margin: '0 0 22px', color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.5 }}>
          Your cart contains items from <strong>{replacePrompt.currentRestaurantName}</strong>.
          Would you like to reset your cart and add dishes from{' '}
          <strong>{replacePrompt.newRestaurantName}</strong>?
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ flex: 1 }}
            onClick={() => setReplacePrompt(null)}
          >
            NO
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={confirmReplaceCart}
          >
            YES, START AFRESH
          </button>
        </div>
      </div>
    </div>
  );
}
