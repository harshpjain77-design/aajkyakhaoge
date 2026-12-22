import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  GraduationCap,
  Heart,
  MapPin,
  Package,
  Percent,
  Radio,
  Search,
  ShoppingBag,
  Soup,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SwiggyLogo from './SwiggyLogo';

export default function Navbar() {
  const { cart, selectedCity, setLocationOpen, place } = useApp();
  const { pathname } = useLocation();
  const [liveConnected, setLiveConnected] = useState(false);
  const itemCount = cart?.bill?.itemCount || 0;

  useEffect(() => {
    apiFetch('/api/swiggy/status')
      .then((d) => setLiveConnected(Boolean(d.connected)))
      .catch(() => setLiveConnected(false));
  }, [pathname]);

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <div className="nav-left">
          <Link to="/" className="brand-mark">
            <SwiggyLogo size={40} />
            <span className="brand-text" style={{ letterSpacing: '-0.03em' }}>
              Swiggy
            </span>
          </Link>

          <button
            type="button"
            className="location-btn"
            onClick={() => (place ? place.open() : setLocationOpen(true))}
            title="Change delivery location"
          >
            <MapPin size={16} color="#fc8019" />
            <span className="loc-label">{place ? place.label : selectedCity}</span>
            {!place && <span className="loc-sub">India</span>}
            <ChevronDown size={15} color="#fc8019" />
          </button>
        </div>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/ghar-ka-khana" className="nav-link nav-link-featured" title="Ghar Ka Khana">
            <Soup size={17} />
            <span className="nav-label">Ghar Ka Khana</span>
          </NavLink>

          <NavLink to="/campus-drop" className="nav-link nav-link-featured" title="Campus Drop">
            <GraduationCap size={17} />
            <span className="nav-label">Campus Drop</span>
          </NavLink>

          <NavLink to="/budget-buddy" className="nav-link" title="Budget Buddy">
            <Sparkles size={17} />
            <span className="nav-label">Budget Buddy</span>
          </NavLink>

          <NavLink
            to="/live"
            className="nav-link"
            title={liveConnected ? 'Live Swiggy MCP connected' : 'Optional: Connect Live Swiggy MCP'}
          >
            <Radio size={17} color={liveConnected ? '#1ba672' : undefined} />
            <span className="nav-label">{liveConnected ? 'Live On' : 'Live Swiggy'}</span>
          </NavLink>

          <NavLink to="/search" className="nav-link" title="Search">
            <Search size={18} />
            <span className="nav-label">Search</span>
          </NavLink>

          <NavLink to="/offers" className="nav-link" title="Offers">
            <Percent size={18} />
            <span className="nav-label">Offers</span>
          </NavLink>

          <NavLink to="/orders" className="nav-link" title="Orders">
            <Package size={18} />
            <span className="nav-label">Orders</span>
          </NavLink>

          <NavLink to="/favorites" className="nav-link" title="Saved">
            <Heart size={18} />
            <span className="nav-label">Saved</span>
          </NavLink>

          <NavLink to="/checkout" className="nav-link" title="Cart">
            <ShoppingBag size={18} />
            <span className="nav-label">Cart</span>
            {itemCount > 0 && <span className="cart-badge">{itemCount}</span>}
          </NavLink>
        </nav>
      </div>
    </header>
  );
}
