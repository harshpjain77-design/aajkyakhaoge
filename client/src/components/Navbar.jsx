import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Heart,
  LogOut,
  MapPin,
  Package,
  Radio,
  Search,
  ShoppingBag,
  Tag,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function Navbar() {
  const { user, cart, selectedCity, setLocationOpen, openAuth, logout } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();

  const itemCount = cart?.bill?.itemCount || 0;

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <div className="nav-left">
          <Link to="/restaurants" className="brand-mark">
            <span className="brand-badge">
              <UtensilsCrossed size={20} />
            </span>
            <span className="brand-text">
              Aaj<span>Kya</span>Khaoge
            </span>
          </Link>

          <button
            type="button"
            className="location-btn"
            onClick={() => setLocationOpen(true)}
            title="Change delivery city"
          >
            <MapPin size={16} color="#fc8019" />
            <span className="loc-label">{selectedCity}</span>
            <ChevronDown size={15} color="#fc8019" />
          </button>
        </div>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/live" className="nav-link">
            <Radio size={17} color="#1ba672" />
            <span className="nav-label">Swiggy Live</span>
          </NavLink>

          <NavLink to="/search" className="nav-link">
            <Search size={18} />
            <span className="nav-label">Search</span>
          </NavLink>

          <NavLink to="/offers" className="nav-link">
            <Tag size={18} />
            <span className="nav-label">Offers</span>
          </NavLink>

          {user ? (
            <div className="account-wrap">
              <button
                type="button"
                className="nav-link"
                onClick={() => setMenuOpen((o) => !o)}
                onBlur={() => setTimeout(() => setMenuOpen(false), 160)}
              >
                <User size={18} />
                <span className="nav-label">{user.name.split(' ')[0]}</span>
              </button>

              {menuOpen && (
                <div className="account-menu">
                  <div className="account-menu-header">
                    <div className="account-menu-name">{user.name}</div>
                    <div className="account-menu-email">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    className="account-menu-item"
                    onMouseDown={() => navigate('/orders')}
                  >
                    <Package size={16} /> My Orders
                  </button>
                  <button
                    type="button"
                    className="account-menu-item"
                    onMouseDown={() => navigate('/favorites')}
                  >
                    <Heart size={16} /> Favorites
                  </button>
                  <button
                    type="button"
                    className="account-menu-item danger"
                    onMouseDown={logout}
                  >
                    <LogOut size={16} /> Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button type="button" className="nav-link" onClick={() => openAuth('login')}>
              <User size={18} />
              <span className="nav-label">Sign In</span>
            </button>
          )}

          <NavLink to="/checkout" className="nav-link">
            <ShoppingBag size={18} />
            <span className="nav-label">Cart</span>
            {itemCount > 0 && <span className="cart-badge">{itemCount}</span>}
          </NavLink>
        </nav>
      </div>
    </header>
  );
}
