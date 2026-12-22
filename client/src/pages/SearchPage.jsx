import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Star, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import RestaurantCard from '../components/RestaurantCard';
import SafeImage from '../components/SafeImage';
import AllInFilterBar from '../components/AllInFilterBar';
import OverBudgetPanel from '../components/OverBudgetPanel';

const SUGGESTIONS = ['Biryani', 'Pizza', 'Dosa', 'Burger', 'Momos', 'Paneer', 'Cake', 'Chaat'];

export default function SearchPage() {
  const {
    selectedCity,
    addItemToCart,
    maxAllIn,
    setMaxAllIn,
    fulfillment,
    timeTier,
    demandTier,
    activeAddressId,
    addresses,
    selectFulfillment,
    selectTimeTier,
    selectDemandTier,
    selectAddress,
  } = useApp();

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('dishes');
  const [results, setResults] = useState({ restaurants: [], dishes: [], overBudgetDishes: [], pricingMeta: null });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ restaurants: [], dishes: [], pricingMeta: null });
      return;
    }

    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({
        q: trimmed,
        fulfillment,
        timeTier,
        demandTier,
      });
      if (selectedCity && selectedCity !== 'All Cities') params.set('city', selectedCity);
      if (maxAllIn) params.set('maxTotal', String(maxAllIn));
      if (activeAddressId) params.set('addressId', activeAddressId);

      apiFetch(`/api/restaurants/search?${params.toString()}`)
        .then((d) =>
          setResults({
            restaurants: d.restaurants || [],
            dishes: d.dishes || [],
            overBudgetDishes: d.overBudgetDishes || [],
            pricingMeta: d.pricingMeta || null,
          })
        )
        .catch(() => setResults({ restaurants: [], dishes: [], overBudgetDishes: [], pricingMeta: null }))
        .finally(() => setLoading(false));
    }, 220);

    return () => clearTimeout(timer);
  }, [query, selectedCity, maxAllIn, fulfillment, timeTier, demandTier, activeAddressId]);

  return (
    <div className="menu-container" style={{ maxWidth: 960 }}>
      <h1 className="section-title" style={{ marginBottom: 16 }}>
        Search restaurants &amp; dishes
      </h1>

      <div className="search-input-wrap" style={{ padding: '12px 16px', background: '#fff', marginBottom: 14 }}>
        <Search size={19} color="#7e808c" />
        <input
          autoFocus
          type="text"
          placeholder="Search for Biryani, Masala Dosa, Smash House, Paneer..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ fontSize: 16 }}
        />
        {query && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => setQuery('')}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <AllInFilterBar
        mode="regular"
        maxTotal={maxAllIn}
        onMaxTotalChange={setMaxAllIn}
        fulfillment={fulfillment}
        onFulfillmentChange={selectFulfillment}
        timeTier={timeTier}
        onTimeTierChange={selectTimeTier}
        demandTier={demandTier}
        onDemandTierChange={selectDemandTier}
        pricingMeta={results.pricingMeta}
        addresses={addresses}
        selectedAddressId={activeAddressId}
        onAddressChange={selectAddress}
        summaryText={
          query.trim() && maxAllIn
            ? `${results.dishes.length} dish${results.dishes.length === 1 ? '' : 'es'} ≤ ₹${maxAllIn} all-in`
            : ''
        }
      />

      {!query.trim() ? (
        <div style={{ marginTop: 22 }}>
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>Popular searches</h3>
          <div className="city-chips">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="city-chip" onClick={() => setQuery(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 20 }}>
          <div className="filter-bar">
            <button
              type="button"
              className={`filter-chip ${tab === 'dishes' ? 'active' : ''}`}
              onClick={() => setTab('dishes')}
            >
              Dishes ({results.dishes.length})
            </button>
            <button
              type="button"
              className={`filter-chip ${tab === 'restaurants' ? 'active' : ''}`}
              onClick={() => setTab('restaurants')}
            >
              Restaurants ({results.restaurants.length})
            </button>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: 140 }} />
          ) : tab === 'restaurants' ? (
            results.restaurants.length === 0 ? (
              <div className="empty-state">
                <h2>No restaurants found</h2>
                <p>
                  {maxAllIn
                    ? `No restaurants matched "${query}" with options ≤ ₹${maxAllIn} all-in.`
                    : `No kitchens matched "${query}".`}
                </p>
              </div>
            ) : (
              <div className="rest-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
                {results.restaurants.map((r) => (
                  <RestaurantCard key={r.id} restaurant={r} />
                ))}
              </div>
            )
          ) : results.dishes.length === 0 ? (
            <div className="empty-state">
              <h2>No dishes found</h2>
              <p>
                {maxAllIn
                  ? `No dishes matched "${query}" within ₹${maxAllIn} all-in for ${fulfillment === 'PICKUP' ? 'Self-Pickup' : 'Delivery'}.`
                  : 'Try another keyword like "biryani" or "pizza".'}
              </p>
              {maxAllIn && fulfillment === 'DELIVERY' && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => selectFulfillment('PICKUP')}
                >
                  Switch to Self-pickup (₹0 delivery)
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              {results.dishes.map((dish) => {
                const bd = dish.allInBreakdown;
                return (
                  <div
                    key={`${dish.restaurant.id}-${dish.id}`}
                    className="panel"
                    style={{ marginBottom: 0, padding: 18 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        borderBottom: '1px dashed var(--border)',
                        paddingBottom: 10,
                        marginBottom: 12,
                      }}
                    >
                      <div>
                        <Link
                          to={`/restaurants/${dish.restaurant.slug}`}
                          style={{ fontWeight: 800, fontSize: 14 }}
                        >
                          By {dish.restaurant.name}
                        </Link>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          <Star size={11} fill="#1ba672" color="#1ba672" />{' '}
                          {dish.restaurant.rating.toFixed(1)} · {dish.restaurant.deliveryTime} mins ·{' '}
                          {dish.restaurant.city}
                        </div>
                      </div>
                      <Link
                        to={`/restaurants/${dish.restaurant.slug}`}
                        className="btn btn-ghost"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                      >
                        View Menu →
                      </Link>
                    </div>

                    <div className="dish-card" style={{ padding: 0, borderBottom: 'none' }}>
                      <div>
                        <span className={`diet-mark ${dish.veg ? '' : 'non-veg'}`} />
                        <h3 className="dish-name" style={{ marginTop: 6 }}>
                          {dish.name}
                        </h3>
                        <div className="dish-price">
                          ₹{dish.price}
                          {bd && (
                            <span className={`dish-allin-line ${maxAllIn && bd.allInTotal > maxAllIn ? 'over' : ''}`}>
                              ₹{bd.allInTotal} all-in ({bd.fulfillmentMethod === 'PICKUP' ? 'Pickup' : bd.fulfillmentMethod === 'DROP' ? 'Drop' : 'Delivery'}: +₹{bd.deliveryTotal + bd.platformFee + bd.gst} fees/GST)
                            </span>
                          )}
                        </div>
                        <p className="dish-desc">{dish.description}</p>
                      </div>
                      <div className="dish-media">
                        <SafeImage src={dish.image} alt={dish.name} />
                        <button
                          type="button"
                          className="add-control single"
                          onClick={() => addItemToCart(dish.restaurant.id, dish.id)}
                        >
                          ADD
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'dishes' && (
            <OverBudgetPanel
              maxTotal={maxAllIn}
              activeFulfillment={fulfillment}
              items={results.overBudgetDishes}
              kind="dish"
              onSwitchFulfillment={selectFulfillment}
              defaultOpen={results.dishes.length === 0}
            />
          )}
        </div>
      )}
    </div>
  );
}
