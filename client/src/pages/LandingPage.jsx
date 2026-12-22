import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, MapPin, ShieldCheck, Sparkles, UtensilsCrossed, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

const HEADLINES = [
  'Hungry right now?',
  'Unexpected guests?',
  'Late night cravings?',
  'Movie marathon tonight?',
  'Cooking gone wrong?',
];

export default function LandingPage() {
  const { user, cities, selectedCity, setSelectedCity, openAuth } = useApp();
  const [headlineIndex, setHeadlineIndex] = useState(0);
  const [cityChoice, setCityChoice] = useState(selectedCity || 'All Cities');
  const navigate = useNavigate();

  useEffect(() => {
    const id = setInterval(() => {
      setHeadlineIndex((i) => (i + 1) % HEADLINES.length);
    }, 2800);
    return () => clearInterval(id);
  }, []);

  const handleExplore = (targetCity) => {
    const chosen = targetCity || cityChoice;
    setSelectedCity(chosen);
    navigate('/restaurants');
  };

  return (
    <div>
      <section className="hero">
        <div className="container">
          <div className="hero-nav">
            <Link to="/" className="brand-mark">
              <span className="brand-badge">
                <UtensilsCrossed size={20} />
              </span>
              <span className="brand-text">
                Aaj<span>Kya</span>Khaoge
              </span>
            </Link>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {user ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate('/restaurants')}>
                  Browse Restaurants
                </button>
              ) : (
                <>
                  <button type="button" className="btn btn-ghost" onClick={() => openAuth('login')}>
                    Login
                  </button>
                  <button type="button" className="btn btn-dark" onClick={() => openAuth('signup')}>
                    Sign up
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="hero-grid">
            <div>
              <div className="hero-eyebrow">
                <Sparkles size={14} /> Order from 12 curated kitchens across 5 cities
              </div>
              <h1 className="hero-title">
                <span>{HEADLINES[headlineIndex]}</span>
                <br />
                Order food delivered hot.
              </h1>
              <p className="hero-subtitle">
                Discover top-rated biryani, woodfired pizza, South Indian tiffin, desserts &amp;
                more with real server-side billing, coupons, and live order tracking.
              </p>

              <div className="hero-search-box">
                <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 14 }}>
                  <MapPin size={18} color="#fc8019" />
                </div>
                <select
                  className="hero-city-select"
                  value={cityChoice}
                  onChange={(e) => setCityChoice(e.target.value)}
                  aria-label="Choose city"
                >
                  {(cities.length ? cities : [{ name: 'All Cities', slug: 'all' }]).map((c) => (
                    <option key={c.slug} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="hero-search-cta"
                  onClick={() => handleExplore()}
                >
                  FIND FOOD
                </button>
              </div>

              <div className="hero-cities">
                <div className="hero-cities-label">Popular cities in India</div>
                <div className="city-chips">
                  {cities.map((c) => (
                    <button
                      key={c.slug}
                      type="button"
                      className={`city-chip ${cityChoice === c.name ? 'active' : ''}`}
                      onClick={() => handleExplore(c.name)}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="hero-photo">
                <SafeImage
                  src="https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80"
                  alt="Hyderabadi Dum Biryani"
                />
              </div>
              <div className="hero-photo offset">
                <SafeImage
                  src="https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=80"
                  alt="Woodfired Pizza"
                />
              </div>
              <div className="hero-float-card">
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: '#ecfdf5',
                    color: '#1ba672',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Zap size={20} />
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>Use code SWIGGY50</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    50% off up to ₹100 on ₹199+
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="features-band">
        <div className="container">
          <div className="features-grid">
            <div className="feature-card">
              <div className="feature-icon">
                <ShieldCheck size={28} />
              </div>
              <h3>No Minimum Order</h3>
              <p>
                Order for yourself or for the whole group, with real server-computed GST, delivery
                fees, and promo codes.
              </p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">
                <Clock size={28} />
              </div>
              <h3>Live Order Tracking</h3>
              <p>
                Follow every order from confirmation and kitchen prep to delivery (simulated live
                demo timeline).
              </p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">
                <Zap size={28} />
              </div>
              <h3>Lightning-Fast Discovery</h3>
              <p>
                Filter by pure veg, rating 4.5+, fast delivery, cuisines, or search directly for
                your favorite dish.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
