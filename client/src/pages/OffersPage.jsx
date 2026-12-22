import React, { useEffect, useState } from 'react';
import { Copy, Tag } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import RestaurantCard from '../components/RestaurantCard';

export default function OffersPage() {
  const { toast } = useApp();
  const [coupons, setCoupons] = useState([]);
  const [restaurants, setRestaurants] = useState([]);

  useEffect(() => {
    apiFetch('/api/restaurants/meta/coupons')
      .then((d) => setCoupons(d.coupons || []))
      .catch(() => {});
    apiFetch('/api/restaurants?hasOffers=true')
      .then((d) => setRestaurants(d.restaurants || []))
      .catch(() => {});
  }, []);

  const copyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore
    }
    toast(`Copied ${code}! Apply it in checkout.`, 'success');
  };

  return (
    <div className="container section" style={{ paddingBottom: 60 }}>
      <h1 className="section-title">Offers &amp; Coupons</h1>
      <p className="section-subtitle" style={{ marginBottom: 24 }}>
        All promo codes are validated and applied directly on the server.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 16,
          marginBottom: 42,
        }}
      >
        {coupons.map((c) => (
          <div key={c.code} className="panel" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span className="offer-tile-icon">
                <Tag size={18} />
              </span>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{c.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Min order ₹{c.minOrder}
                </div>
              </div>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 16px' }}>
              {c.description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <code
                style={{
                  padding: '5px 10px',
                  borderRadius: 6,
                  border: '1.5px dashed var(--brand)',
                  background: 'var(--brand-soft)',
                  fontWeight: 800,
                  color: '#c2410c',
                }}
              >
                {c.code}
              </code>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '6px 12px', fontSize: 12 }}
                onClick={() => copyCode(c.code)}
              >
                <Copy size={13} /> Copy
              </button>
            </div>
          </div>
        ))}
      </div>

      <h2 className="section-title" style={{ marginBottom: 18 }}>
        Restaurants with great deals
      </h2>
      <div className="rest-grid">
        {restaurants.map((r) => (
          <RestaurantCard key={r.id} restaurant={r} />
        ))}
      </div>
    </div>
  );
}
