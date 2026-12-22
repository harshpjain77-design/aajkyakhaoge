import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import RestaurantCard from '../components/RestaurantCard';
import SafeImage from '../components/SafeImage';

export default function HomePage() {
  const { selectedCity } = useApp();
  const [cuisines, setCuisines] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [filters, setFilters] = useState({
    cuisine: '',
    veg: false,
    fastDelivery: false,
    rating45: false,
    hasOffers: false,
    sort: 'relevance',
  });

  useEffect(() => {
    apiFetch('/api/restaurants/meta/cuisines')
      .then((d) => setCuisines(d.cuisines || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (selectedCity && selectedCity !== 'All Cities') params.set('city', selectedCity);
    if (filters.cuisine) params.set('cuisine', filters.cuisine);
    if (filters.veg) params.set('veg', 'true');
    if (filters.fastDelivery) params.set('fastDelivery', 'true');
    if (filters.rating45) params.set('rating', '4.5');
    if (filters.hasOffers) params.set('hasOffers', 'true');
    if (filters.sort) params.set('sort', filters.sort);

    apiFetch(`/api/restaurants?${params.toString()}`)
      .then((d) => {
        if (active) setRestaurants(d.restaurants || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load restaurants.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCity, filters]);

  const toggle = (key) => setFilters((f) => ({ ...f, [key]: !f[key] }));
  const clearFilters = () =>
    setFilters({
      cuisine: '',
      veg: false,
      fastDelivery: false,
      rating45: false,
      hasOffers: false,
      sort: 'relevance',
    });

  const hasActiveFilter =
    Boolean(filters.cuisine) ||
    filters.veg ||
    filters.fastDelivery ||
    filters.rating45 ||
    filters.hasOffers ||
    filters.sort !== 'relevance';

  return (
    <div className="container">
      {/* Flagship Campus Drop Entry Banner */}
      <div
        style={{
          marginTop: 22,
          padding: '16px 20px',
          borderRadius: 16,
          background: 'linear-gradient(90deg, #1c1e21 0%, #2d1e14 100%)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 14,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: 'rgba(252,128,25,0.2)',
              color: '#fc8019',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <GraduationCap size={22} />
          </span>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>
              New: Swiggy <span style={{ color: '#fc8019' }}>Campus Drop</span> — ₹7 Hostel Gate Delivery + Budget Buddy AI
            </div>
            <div style={{ fontSize: 12.5, color: '#d1d5db' }}>
              Order individually from budget meals, share Lunch (12:30 PM) or Dinner (8:30 PM) drops, and pick up with a sealed bag code.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link to="/campus-drop/economics" className="btn btn-outline" style={{ background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,0.28)', padding: '8px 14px', fontSize: 12 }}>
            Unit Economics
          </Link>
          <Link to="/campus-drop" className="btn btn-primary" style={{ padding: '8px 16px', fontSize: 12 }}>
            Open Campus Drop →
          </Link>
        </div>
      </div>

      {/* Cuisine carousel */}
      <section className="section" style={{ borderBottom: '1px solid var(--border)' }}>
        <div className="section-header">
          <div>
            <h2 className="section-title">What&apos;s on your mind?</h2>
            <p className="section-subtitle">Tap any craving to filter restaurants</p>
          </div>
          {filters.cuisine && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: '7px 12px', fontSize: 13 }}
              onClick={() => setFilters((f) => ({ ...f, cuisine: '' }))}
            >
              <X size={14} /> Clear {filters.cuisine}
            </button>
          )}
        </div>

        <div className="cuisine-strip">
          {cuisines.map((c) => {
            const active = filters.cuisine === c.name;
            return (
              <button
                key={c.name}
                type="button"
                className={`cuisine-item ${active ? 'active' : ''}`}
                onClick={() =>
                  setFilters((f) => ({ ...f, cuisine: f.cuisine === c.name ? '' : c.name }))
                }
              >
                <SafeImage src={c.image} alt={c.name} />
                <span>{c.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Restaurant discovery grid */}
      <section className="section" style={{ paddingBottom: 60 }}>
        <div className="section-header">
          <div>
            <h1 className="section-title">
              Restaurants with online food delivery{' '}
              {selectedCity && selectedCity !== 'All Cities' ? `in ${selectedCity}` : ''}
            </h1>
            <p className="section-subtitle">
              {loading ? 'Finding best kitchens...' : `${restaurants.length} restaurant${restaurants.length === 1 ? '' : 's'} available`}
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <span
            className="filter-chip"
            style={{ background: 'var(--bg-subtle)', borderColor: 'transparent', cursor: 'default' }}
          >
            <SlidersHorizontal size={14} /> Filters
          </span>

          <select
            className="filter-select"
            value={filters.sort}
            onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
            aria-label="Sort restaurants"
          >
            <option value="relevance">Sort: Relevance</option>
            <option value="rating">Rating: High to Low</option>
            <option value="deliveryTime">Delivery Time</option>
            <option value="costLow">Cost: Low to High</option>
            <option value="costHigh">Cost: High to Low</option>
          </select>

          <button
            type="button"
            className={`filter-chip ${filters.fastDelivery ? 'active' : ''}`}
            onClick={() => toggle('fastDelivery')}
          >
            Fast Delivery (≤25 min)
          </button>

          <button
            type="button"
            className={`filter-chip ${filters.rating45 ? 'active' : ''}`}
            onClick={() => toggle('rating45')}
          >
            Ratings 4.5+
          </button>

          <button
            type="button"
            className={`filter-chip ${filters.veg ? 'active' : ''}`}
            onClick={() => toggle('veg')}
          >
            Pure Veg
          </button>

          <button
            type="button"
            className={`filter-chip ${filters.hasOffers ? 'active' : ''}`}
            onClick={() => toggle('hasOffers')}
          >
            <Sparkles size={13} /> Offers
          </button>

          {hasActiveFilter && (
            <button type="button" className="btn btn-ghost" onClick={clearFilters}>
              Reset All
            </button>
          )}
        </div>

        {error && <div className="error-banner">{error}</div>}

        {loading ? (
          <div className="rest-grid">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx}>
                <div className="skeleton" style={{ aspectRatio: '16 / 10', marginBottom: 10 }} />
                <div className="skeleton" style={{ height: 18, width: '72%', marginBottom: 8 }} />
                <div className="skeleton" style={{ height: 14, width: '50%' }} />
              </div>
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="empty-state">
            <h2>No restaurants matched</h2>
            <p>
              Try clearing a filter or switching your city to explore all kitchens available across
              India.
            </p>
            <button type="button" className="btn btn-primary" onClick={clearFilters}>
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="rest-grid">
            {restaurants.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
