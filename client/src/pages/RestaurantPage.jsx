import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Heart,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

export default function RestaurantPage() {
  const { slug } = useParams();
  const {
    cart,
    favoriteIds,
    toggleFavorite,
    addItemToCart,
    updateCartQuantity,
    toast,
  } = useApp();

  const [restaurant, setRestaurant] = useState(null);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [menuQuery, setMenuQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [bestsellerOnly, setBestsellerOnly] = useState(false);
  const [collapsed, setCollapsed] = useState({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiFetch(`/api/restaurants/${slug}`)
      .then((d) => {
        if (!active) return;
        setRestaurant(d.restaurant);
        setOffers(d.offers || []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Restaurant not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const cartQtyMap = useMemo(() => {
    const map = {};
    if (cart?.restaurant?.id === restaurant?.id) {
      for (const item of cart.items || []) {
        map[item.itemId] = item.quantity;
      }
    }
    return map;
  }, [cart, restaurant]);

  const filteredCategories = useMemo(() => {
    if (!restaurant?.categories) return [];
    const q = menuQuery.trim().toLowerCase();
    return restaurant.categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) => {
          if (vegOnly && !item.veg) return false;
          if (bestsellerOnly && !item.bestseller) return false;
          if (
            q &&
            !item.name.toLowerCase().includes(q) &&
            !item.description.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        }),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [restaurant, menuQuery, vegOnly, bestsellerOnly]);

  const copyOffer = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    toast(`Coupon ${code} copied! Apply it at checkout.`, 'success');
  };

  if (loading) {
    return (
      <div className="menu-container">
        <div className="skeleton" style={{ height: 150, marginBottom: 24 }} />
        <div className="skeleton" style={{ height: 90, marginBottom: 14 }} />
        <div className="skeleton" style={{ height: 90, marginBottom: 14 }} />
      </div>
    );
  }

  if (error || !restaurant) {
    return (
      <div className="empty-state">
        <h2>Restaurant unavailable</h2>
        <p>{error || 'We could not find this restaurant.'}</p>
        <Link to="/restaurants" className="btn btn-primary">
          Back to Restaurants
        </Link>
      </div>
    );
  }

  const isFav = favoriteIds.includes(restaurant.id);
  const itemCount = cart?.bill?.itemCount || 0;

  return (
    <div className="menu-container">
      <div className="breadcrumb">
        <Link to="/restaurants">Home</Link>
        <ChevronRight size={13} />
        <span>{restaurant.city}</span>
        <ChevronRight size={13} />
        <strong style={{ color: 'var(--text)' }}>{restaurant.name}</strong>
      </div>

      <section className="rest-hero-card">
        <div>
          <h1 className="rest-hero-title">{restaurant.name}</h1>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14 }}>
            {restaurant.cuisines.join(', ')}
          </p>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
            {restaurant.area}, {restaurant.city}
          </p>
          <div className="rest-hero-stats">
            <span className="rating-pill">
              <Star size={12} fill="currentColor" /> {restaurant.rating.toFixed(1)} (
              {restaurant.ratingCount.toLocaleString('en-IN')}+ ratings)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Clock size={15} color="#fc8019" /> {restaurant.deliveryTime}–
              {restaurant.deliveryTime + 5} mins
            </span>
            <span>₹{restaurant.costForTwo} for two</span>
            {restaurant.vegOnly && <span className="veg-only-tag" style={{ position: 'static' }}>PURE VEG</span>}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 12 }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={() => toggleFavorite(restaurant.id)}
          >
            <Heart
              size={16}
              color={isFav ? '#e43b4f' : 'currentColor'}
              fill={isFav ? '#e43b4f' : 'none'}
            />
            {isFav ? 'Saved' : 'Save'}
          </button>
          <SafeImage
            src={restaurant.image}
            alt={restaurant.name}
            style={{
              width: 140,
              height: 92,
              borderRadius: 12,
              objectFit: 'cover',
            }}
          />
        </div>
      </section>

      <div className="offers-row">
        {offers.map((offer) => (
          <button
            key={offer.code}
            type="button"
            className="offer-tile"
            onClick={() => copyOffer(offer.code)}
          >
            <span className="offer-tile-icon">
              <Tag size={17} />
            </span>
            <div>
              <div className="offer-tile-title">{offer.title}</div>
              <div className="offer-tile-code">USE {offer.code} · Tap to copy</div>
            </div>
          </button>
        ))}
      </div>

      <div className="menu-controls">
        <div className="search-input-wrap">
          <Search size={16} color="#7e808c" />
          <input
            type="text"
            placeholder="Search for dishes in this menu..."
            value={menuQuery}
            onChange={(e) => setMenuQuery(e.target.value)}
          />
        </div>

        <button
          type="button"
          className={`filter-chip ${vegOnly ? 'active' : ''}`}
          onClick={() => setVegOnly((v) => !v)}
        >
          Veg Only
        </button>

        <button
          type="button"
          className={`filter-chip ${bestsellerOnly ? 'active' : ''}`}
          onClick={() => setBestsellerOnly((b) => !b)}
        >
          <Sparkles size={13} /> Bestseller
        </button>
      </div>

      {filteredCategories.length === 0 ? (
        <div className="empty-state">
          <h2>No dishes match</h2>
          <p>Try clearing your menu search or diet filter.</p>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setMenuQuery('');
              setVegOnly(false);
              setBestsellerOnly(false);
            }}
          >
            Reset Menu Filters
          </button>
        </div>
      ) : (
        filteredCategories.map((cat) => {
          const isClosed = Boolean(collapsed[cat.name]);
          return (
            <div key={cat.name} className="category-block">
              <button
                type="button"
                className="category-toggle"
                onClick={() => setCollapsed((c) => ({ ...c, [cat.name]: !c[cat.name] }))}
              >
                <span>
                  {cat.name} ({cat.items.length})
                </span>
                {isClosed ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
              </button>

              {!isClosed &&
                cat.items.map((item) => {
                  const qty = cartQtyMap[item.id] || 0;
                  return (
                    <div key={item.id} className="dish-card">
                      <div>
                        <div className="dish-tags">
                          <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                          {item.bestseller && (
                            <span className="bestseller-tag">
                              <Star size={11} fill="currentColor" /> Bestseller
                            </span>
                          )}
                        </div>
                        <h3 className="dish-name">{item.name}</h3>
                        <div className="dish-price">₹{item.price}</div>
                        <div className="dish-rating">
                          <Star size={12} fill="currentColor" /> {item.rating.toFixed(1)}{' '}
                          <span>({item.ratingCount})</span>
                        </div>
                        <p className="dish-desc">{item.description}</p>
                      </div>

                      <div className="dish-media">
                        <SafeImage src={item.image} alt={item.name} />
                        {qty === 0 ? (
                          <button
                            type="button"
                            className="add-control single"
                            onClick={() => addItemToCart(restaurant.id, item.id)}
                          >
                            ADD
                          </button>
                        ) : (
                          <div className="add-control stepper">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() => updateCartQuantity(item.id, qty - 1)}
                            >
                              −
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              onClick={() => updateCartQuantity(item.id, qty + 1)}
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          );
        })
      )}

      {itemCount > 0 && (
        <Link to="/checkout" className="floating-cart-bar">
          <div>
            <strong>
              {itemCount} {itemCount === 1 ? 'item' : 'items'} | ₹{cart.bill.itemTotal}
            </strong>
            <small>from {cart.restaurant?.name}</small>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800 }}>
            VIEW CART <ShoppingBag size={18} />
          </span>
        </Link>
      )}
    </div>
  );
}
