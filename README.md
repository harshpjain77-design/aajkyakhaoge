# AajKyaKhaoge — Modern Swiggy-Inspired Food Delivery Platform

A full-stack **React 18 + Vite + Node.js/Express** food discovery and ordering application inspired by Swiggy. This repository started as a legacy 2022 student MERN prototype and was rebuilt to fix security flaws, remove broken external dependencies, and implement a complete end-to-end ordering workflow.

---

## Key Features

### Real Swiggy Data (Official MCP Integration)
- **Live Swiggy Mode (`/live`)**: Connects directly to Swiggy's **official Food MCP server** (`https://mcp.swiggy.com/food`) via **OAuth 2.1 + PKCE (`S256`)** and RFC 7591 Dynamic Client Registration.
- **Real Nearby Addresses, Restaurants & Menus**: Sign in with your phone number & OTP directly on Swiggy's consent screen — AajKyaKhaoge never sees your password or writes OAuth tokens to disk.
- **Safe Read-Only Explorer**: Allows discovering real restaurants, addresses, and menus via JSON-RPC 2.0 Streamable HTTP while **blocking order/cart mutation tools** (`place_food_order`, `update_food_cart`, `apply_food_coupon`, etc.) so nothing can accidentally spend real money.
- **Curated Local Catalog Fallback (`/restaurants`)**: 12 curated restaurants across 5 cities remain available without signing in to Swiggy.

### Discovery & Browsing
- **City Selection & Filtering**: Switch between **Bengaluru, Mumbai, Delhi NCR, Hyderabad, Pune**, or browse all cities.
- **Cuisine Carousel**: Tap cuisines (`Biryani`, `Pizza`, `Burgers`, `South Indian`, `Chinese`, `Desserts`, etc.) to filter live.
- **Rich Restaurant & Menu Hierarchy**: 12 curated restaurants with categorized menus, veg/non-veg indicators, bestseller tags, ratings, delivery times, and realistic dish descriptions.
- **Smart Filters & Sorting**: Pure Veg, Fast Delivery (≤25 min), Ratings 4.5+, Offers, Sort by Relevance / Rating / Delivery Time / Cost.
- **Global Search**: Debounced search across **both dishes and restaurants**, with direct `ADD` buttons from dish results.
- **In-Menu Search & Collapsible Categories**: Search within any restaurant menu and toggle Veg Only / Bestseller.
- **Saved Favorites**: Heart restaurants to save them per user account.

### Cart, Coupons & Checkout
- **Authenticated Per-User Cart**: Server-backed cart persisted per user account.
- **Single-Restaurant Cart Rule**: Adding a dish from a different restaurant prompts a confirmation modal to replace the cart (`409 DIFFERENT_RESTAURANT`).
- **Server-Side Billing**: Item total, delivery fee (free above ₹499), platform fee, 5% GST, coupon discounts, and `TO PAY` are always computed on the server.
- **Real Promo Codes**:
  - `SWIGGY50` — 50% off up to ₹100 (min order ₹199)
  - `WELCOME100` — Flat ₹100 off (min order ₹299)
  - `FREEDEL` — Free delivery (min order ₹149)
  - `FEAST20` — 20% off up to ₹150 (min order ₹499)
- **Address Book**: Add, select, and delete saved delivery addresses (`Home`, `Work`, `Other`).

### Orders & Live Tracking
- **Persisted Order History**: Real orders stored per user with unique IDs (`AKK-XXXXXX`).
- **Simulated Live Order Tracking**: Auto-polling status timeline (`Order Placed` → `Confirmed` → `Preparing` → `Out for Delivery` → `Delivered`) that progresses automatically over ~90 seconds for demo walkthroughs.
- **Order Cancellation & 1-Click Reorder**: Cancel orders while in `PLACED` or `CONFIRMED` stage, or reorder past meals straight back into the cart.

### Security Fixes (vs. Legacy Template)
- Removed hardcoded MongoDB Atlas credentials from source code.
- Replaced plaintext passwords and phone-only login with **`bcryptjs` password hashing**, **JWT authentication**, and `requireAuth` middleware on all private endpoints (`/api/auth/me`, `/api/cart`, `/api/addresses`, `/api/orders`, `/api/favorites`).
- Removed exposed endpoints (`GET /user/register` dumping all users and global unauthenticated `GET /cart`).
- Added **`helmet`**, configurable **CORS allowlist**, **rate limiting** on auth routes, and **`zod`** request validation.
- Removed dead 2022 Swiggy Cloudinary links (404) and hardcoded Render URLs in favor of env-configurable API base URLs and verified food photography with SVG fallbacks.

---

## Tech Stack

- **Frontend (`client/`)**: React 18, Vite 6, React Router 6, Lucide Icons, modular CSS design system
- **Backend (`server/`)**: Node.js (≥18), Express 4, `bcryptjs`, `jsonwebtoken`, `zod`, `helmet`, `cors`, `express-rate-limit`
- **Persistence**: Zero-config atomic JSON file store (`server/data/store.json`, auto-seeded on first run; gitignored). No external database credentials required to run locally.
- **Testing**: Built-in `node:test` + `node:assert` API integration test suite

---

## Quick Start

### Prerequisites
- Node.js **18+** and npm **9+**

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Run in Development (Backend + Frontend)
```bash
npm run dev
```
- Frontend: `http://localhost:5173` (proxies `/api` to port `5000`)
- Backend API: `http://localhost:5000`

*(Or run separately with `npm run dev:server` and `npm run dev:client`.)*

### 3. Run Automated API Tests
```bash
npm test
```

### 4. Production Build & Single-Server Run
```bash
npm run build
npm start
```
In production, Express automatically serves the built `client/dist` bundle alongside `/api/*`. Set `JWT_SECRET` in `server/.env` (required when `NODE_ENV=production`).

---

## Demo Account

A seeded demo account is created automatically on first run:
- **Email:** `demo@aajkyakhaoge.in`
- **Mobile:** `9999999999`
- **Password:** `Demo@1234`

You can also click **Autofill Demo Credentials** inside the Login drawer or register a brand-new account.

---

## API Overview

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API health check |
| `POST` | `/api/auth/register` | Public | Register a new user (returns JWT) |
| `POST` | `/api/auth/login` | Public | Login with email/mobile + password |
| `GET` | `/api/auth/me` | JWT | Current authenticated user |
| `GET` | `/api/restaurants` | Public | Filter & sort restaurants (`city`, `cuisine`, `veg`, `rating`, `fastDelivery`, `hasOffers`, `sort`, `q`) |
| `GET` | `/api/restaurants/search` | Public | Search both restaurants and dishes |
| `GET` | `/api/restaurants/:idOrSlug` | Public | Restaurant detail + categorized menu + offers |
| `GET` | `/api/restaurants/meta/cities` | Public | Supported cities & areas |
| `GET` | `/api/restaurants/meta/cuisines` | Public | Cuisine carousel items |
| `GET` | `/api/restaurants/meta/coupons` | Public | Available promo codes |
| `GET` | `/api/cart` | JWT | Get user's cart + server-computed bill |
| `POST` | `/api/cart/items` | JWT | Add item (`replaceCart: true` to switch restaurant) |
| `PATCH` | `/api/cart/items/:itemId` | JWT | Update item quantity |
| `DELETE` | `/api/cart/items/:itemId` | JWT | Remove item from cart |
| `DELETE` | `/api/cart` | JWT | Clear cart |
| `POST` | `/api/cart/coupon` | JWT | Validate & apply promo code |
| `DELETE` | `/api/cart/coupon` | JWT | Remove applied promo code |
| `GET` / `POST` | `/api/addresses` | JWT | List or add saved delivery addresses |
| `PUT` / `DELETE` | `/api/addresses/:id` | JWT | Update or delete saved address |
| `GET` / `POST` | `/api/orders` | JWT | List order history or place new order |
| `GET` | `/api/orders/:id` | JWT | Get order details + live tracking status |
| `POST` | `/api/orders/:id/cancel` | JWT | Cancel order before preparation begins |
| `POST` | `/api/orders/:id/reorder` | JWT | Restore past order items into cart |
| `GET` | `/api/favorites` | JWT | List saved favorite restaurants |
| `POST` | `/api/favorites/:restaurantId` | JWT | Toggle favorite restaurant |

---

## Limitations / Demo Notes
- **Payments are simulated**: No real payment gateway (Razorpay/Stripe) is connected; online payment methods record `DEMO_PAID` for demonstration.
- **Delivery tracking is simulated**: Order status advances based on elapsed time rather than real courier GPS.
- **Local JSON persistence**: Data is saved to `server/data/store.json`. For multi-instance cloud deployments, replace `server/src/db/store.js` with MongoDB or PostgreSQL.

---

## License / Credits
Originally forked from a 2022 student MERN prototype and thoroughly modernized as **AajKyaKhaoge v2**. Food imagery served via Unsplash. Not affiliated with Swiggy.
