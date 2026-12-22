import React from 'react';
import { Link } from 'react-router-dom';
import { UtensilsCrossed } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Link to="/" className="brand-mark" style={{ color: '#fff', marginBottom: 12 }}>
              <span className="brand-badge">
                <UtensilsCrossed size={20} />
              </span>
              <span className="brand-text">
                Aaj<span>Kya</span>Khaoge
              </span>
            </Link>
            <p style={{ fontSize: 13, lineHeight: 1.6, maxWidth: 280, color: '#9ca3af' }}>
              Full-stack Swiggy-inspired food ordering &amp; discovery platform built with React,
              Vite, Express, JWT authentication, and server-side billing.
            </p>
          </div>
          <div>
            <h4>Explore</h4>
            <ul>
              <li><Link to="/restaurants">Restaurants</Link></li>
              <li><Link to="/search">Search Dishes</Link></li>
              <li><Link to="/offers">Offers &amp; Coupons</Link></li>
              <li><Link to="/orders">Order History</Link></li>
            </ul>
          </div>
          <div>
            <h4>We deliver to</h4>
            <ul>
              <li>Bengaluru</li>
              <li>Mumbai</li>
              <li>Delhi NCR</li>
              <li>Hyderabad &amp; Pune</li>
            </ul>
          </div>
          <div>
            <h4>Demo Notes</h4>
            <ul>
              <li>No real payment charged</li>
              <li>Simulated live tracking</li>
              <li>Local JSON persistence</li>
              <li>Demo: demo@aajkyakhaoge.in</li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} AajKyaKhaoge. Educational full-stack demo project.</span>
          <span>Powered by React 18 + Vite + Node/Express</span>
        </div>
      </div>
    </footer>
  );
}
