import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Star, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import SafeImage from './SafeImage';

export default function RestaurantCard({ restaurant }) {
  const { favoriteIds, toggleFavorite } = useApp();
  const isFav = favoriteIds.includes(restaurant.id);
  const summary = restaurant.allInSummary;

  return (
    <article className="rest-card" data-rise>
      <div className="rest-img-wrap">
        <Link to={`/restaurants/${restaurant.slug}`} style={{ display: 'block', height: '100%' }}>
          <SafeImage src={restaurant.image} alt={restaurant.name} />
          <div className="rest-img-gradient" />
          {restaurant.offerText && (
            <span className="rest-offer-badge">{restaurant.offerText}</span>
          )}
        </Link>

        {restaurant.vegOnly && <span className="veg-only-tag">PURE VEG</span>}

        <button
          type="button"
          className={`fav-btn ${isFav ? 'active' : ''}`}
          onClick={(e) => {
            e.preventDefault();
            toggleFavorite(restaurant.id);
          }}
          aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
        >
          <Heart size={16} fill={isFav ? 'currentColor' : 'none'} />
        </button>
      </div>

      <Link to={`/restaurants/${restaurant.slug}`} className="rest-body">
        <h3 className="rest-name">{restaurant.name}</h3>
        <div className="rest-meta">
          <span className={`rating-pill ${restaurant.rating < 4.3 ? 'mid' : ''}`}>
            <Star size={11} fill="currentColor" /> {restaurant.rating.toFixed(1)}
          </span>
          <span>• {restaurant.deliveryTime} mins</span>
          <span>• ₹{restaurant.costForTwo} for two</span>
        </div>
        <p className="rest-cuisines">{restaurant.cuisines.join(', ')}</p>
        <p className="rest-area">
          {restaurant.area}, {restaurant.city}
        </p>

        {summary && summary.minAllIn !== null && (
          <div className="rest-allin-pill">
            <Wallet size={12} />
            {summary.maxTotal
              ? `${summary.matchingCount} option${summary.matchingCount === 1 ? '' : 's'} ≤ ₹${summary.maxTotal} · from ₹${summary.minAllIn}`
              : `From ₹${summary.minAllIn} all-in (${summary.fulfillmentMethod === 'PICKUP' ? 'Pickup' : summary.fulfillmentMethod === 'DROP' ? 'Campus Drop' : 'Delivery'})`}
          </div>
        )}
      </Link>
    </article>
  );
}
