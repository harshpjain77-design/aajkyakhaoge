import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import RestaurantCard from '../components/RestaurantCard';

export default function FavoritesPage() {
  const { user, openAuth, favoriteIds } = useApp();
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    apiFetch('/api/favorites')
      .then((d) => setRestaurants(d.restaurants || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user, favoriteIds]);

  if (!user) {
    return (
      <div className="empty-state" style={{ paddingTop: 90 }}>
        <div className="empty-state-icon">
          <Heart size={30} />
        </div>
        <h2>Sign in to view favorites</h2>
        <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="container section" style={{ paddingBottom: 60 }}>
      <h1 className="section-title" style={{ marginBottom: 6 }}>
        Saved Restaurants
      </h1>
      <p className="section-subtitle" style={{ marginBottom: 24 }}>
        Your go-to kitchens saved across sessions.
      </p>

      {loading ? (
        <div className="skeleton" style={{ height: 220 }} />
      ) : restaurants.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Heart size={30} />
          </div>
          <h2>No saved restaurants yet</h2>
          <p>Tap the heart icon on any restaurant card to keep it handy here.</p>
          <Link to="/restaurants" className="btn btn-primary">
            Browse Restaurants
          </Link>
        </div>
      ) : (
        <div className="rest-grid">
          {restaurants.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      )}
    </div>
  );
}
