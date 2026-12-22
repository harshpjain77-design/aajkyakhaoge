# Swiggy Clone — Food for Thought Challenge

A full-stack **Swiggy Clone** built with **React 18 + Vite + Node.js/Express** for the **Swiggy Food for Thought Challenge**. No login wall or external database setup required — open the app and immediately browse restaurants, search dishes, build a cart, apply coupons, place orders, and watch live delivery tracking.

---

## Features

- **Zero-Friction Guest Experience**: Browse, search, favorite, cart, checkout, and track orders instantly — no sign-up or login required. Each browser gets its own isolated persisted session via `X-Guest-Id`.
- **Swiggy-Style Discovery Home (`/`)**: City selector (`Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Pune`, or `All Cities`), **"What's on your mind?"** cuisine carousel, multi-filter bar (`Fast Delivery`, `Ratings 4.5+`, `Pure Veg`, `Offers`), and sorting (`Relevance`, `Rating`, `Delivery Time`, `Cost Low→High`, `Cost High→Low`).
- **Restaurant Menu Pages (`/restaurants/:slug`)**: 12 curated restaurants with categorized collapsible menus, veg/non-veg indicators, bestseller badges, in-menu dish search, and `ADD` → `- qty +` steppers.
- **Global Search (`/search`)**: Debounced search across **both dishes and restaurants** with direct `ADD` buttons from dish results.
- **Single-Restaurant Cart & Server-Side Billing (`/checkout`)**:
  - Enforces Swiggy's single-restaurant cart rule (`409 DIFFERENT_RESTAURANT` replace-cart prompt).
  - Item total, delivery fee (free ≥ ₹499), platform fee, 5% GST, coupon discounts, and `TO PAY` calculated strictly on the server.
  - Pre-seeded sample delivery address + full address book CRUD (`Home`, `Work`, `Other`).
- **Promo Codes (`/offers`)**:
  - `SWIGGY50` — 50% off up to ₹100 (min order ₹199)
  - `WELCOME100` — Flat ₹100 off (min order ₹299)
  - `FREEDEL` — Free delivery (min order ₹149)
  - `FEAST20` — 20% off up to ₹150 (min order ₹499)
- **Orders & Simulated Live Tracking (`/orders`, `/orders/:id`)**:
  - Unique order IDs (`SWG-XXXXXX`) saved to disk.
  - Auto-polling live timeline (`Order Placed` → `Confirmed` → `Preparing` → `Out for Delivery` → `Delivered`).
  - Cancel before preparation starts & 1-click **Reorder**.
- **Saved Restaurants (`/favorites`)**: Heart restaurants to keep them bookmarked.

---

## Tech Stack

- **Frontend (`client/`)**: React 18, Vite 6, React Router 6, Lucide Icons, modular CSS design system
- **Backend (`server/`)**: Node.js (≥18), Express 4, `zod`, `helmet`, `cors`, zero-config atomic JSON store (`server/data/store.json`, gitignored)
- **Tests**: Built-in `node:test` + `node:assert`

---

## Quick Start

```bash
npm run install:all
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000`

### Run Tests
```bash
npm test
```

### Production Build & Single-Server Start
```bash
npm run build
npm start
```
Serves both the built React app and `/api/*` from `http://localhost:5000`.

---

## Disclaimer
This is an educational / hackathon prototype built for the **Swiggy Food for Thought Challenge**. It is **not** officially affiliated with Swiggy. Payments and delivery tracking are simulated locally for demonstration.
