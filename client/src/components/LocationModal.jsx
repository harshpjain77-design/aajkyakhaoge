import React from 'react';
import { MapPin, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function LocationModal() {
  const { locationOpen, setLocationOpen, cities, selectedCity, setSelectedCity } = useApp();
  if (!locationOpen) return null;

  return (
    <div className="backdrop center" onClick={() => setLocationOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="drawer-header" style={{ marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Select delivery city</h3>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Filter restaurants available in your city.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setLocationOpen(false)}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          {cities.map((c) => (
            <button
              key={c.slug}
              type="button"
              className={`address-card ${selectedCity === c.name ? 'selected' : ''}`}
              style={{ textAlign: 'left', background: selectedCity === c.name ? undefined : '#fff' }}
              onClick={() => {
                setSelectedCity(c.name);
                setLocationOpen(false);
              }}
            >
              <div className="address-card-label">
                <MapPin size={15} color="#fc8019" /> {c.name}
              </div>
              <p>{c.areas.join(' · ')}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
