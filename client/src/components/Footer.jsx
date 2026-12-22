import React from 'react';
import { Link } from 'react-router-dom';
import SwiggyLogo from './SwiggyLogo';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Link to="/" className="brand-mark" style={{ color: '#fff', marginBottom: 12 }}>
              <SwiggyLogo size={38} inverted />
              <span className="brand-text" style={{ color: '#fff' }}>
                Swiggy
              </span>
            </Link>
            <p style={{ fontSize: 13, lineHeight: 1.6, maxWidth: 300, color: '#9ca3af' }}>
              Swiggy clone prototype created for the <strong>Swiggy Food for Thought Challenge</strong>.
              Full-stack discovery, menu browsing, cart, coupons, checkout, and order tracking.
            </p>
          </div>
          <div>
            <h4>Company</h4>
            <ul>
              <li><Link to="/">Home</Link></li>
              <li><Link to="/search">Search Dishes</Link></li>
              <li><Link to="/offers">Offers &amp; Coupons</Link></li>
              <li><Link to="/orders">Orders</Link></li>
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
            <h4>Challenge Note</h4>
            <ul>
              <li>No sign-in required</li>
              <li>Simulated checkout &amp; tracking</li>
              <li>Server-computed GST &amp; bills</li>
              <li>Educational prototype</li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Swiggy Clone · Food for Thought Challenge Prototype</span>
          <span>Not officially affiliated with Swiggy</span>
        </div>
      </div>
    </footer>
  );
}
