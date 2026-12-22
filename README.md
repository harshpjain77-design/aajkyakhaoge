# Swiggy Clone — Food for Thought Challenge

A full-stack **Swiggy Clone** built with **React 18 + Vite + Node.js/Express** for the **Swiggy Food for Thought Challenge**. No login wall or external database setup required — open the app and immediately browse restaurants, search dishes, build a cart, apply coupons, place orders, and watch live delivery tracking.

---

## Ghar Ka Khana Slots and Campus Picks

Built from the feature guide of 22 December 2026, including the items it lists as later additions.

| Page | What it does |
| --- | --- |
| `/ghar-ka-khana` | Pick your college, see menus with all-in prices, get suggestions, book a plate |
| `/campus-picks` | Budget, Filling and Late-Night lists, naming the college whose students recommend each dish |
| `/ghar-ka-khana/packs` | Meal packs, with optional daily auto-booking |
| `/ghar-ka-khana/orders` | Status, pickup code, cancel, substitutions, feedback and reviews |
| `/ghar-ka-khana/kitchen` | Menu photo to live menu (guide section 2.3), portions, packing list, what sells |
| `/ghar-ka-khana/ops` | Approve kitchens and colleges, code handover, refunds, reported reviews, pilot measures |

### Try the whole loop

Demo sign-ins work unless `NODE_ENV=production`.

1. **Kitchen**: open *For kitchens*, choose *Try it with a demo kitchen*, then *Use a sample board*. The board lists lunch and dinner, so one photo fills both slots. Enter plates and publish. (Login: `9000000002` / `demo1234`.)
2. **Student**: choose IIT Bombay, or use your current location. Book a dish. Sign in with the suggested demo address; the code appears on screen. Note the 4-digit pickup code.
3. **Kitchen**: Close orders now, Start cooking, Mark all ready.
4. **Operations**: sign in with `ops-demo`, mark the bags picked up, enter the student's code.
5. **Student**: open the order and answer the feedback questions.

Campus Picks starts empty because a dish needs five real voters. To present it with data, stop the server and run `npm --prefix server run demo:picks`. The page then says the votes are simulated. Delete `server/data/store.json` to reset.

### Real restaurants from Swiggy

Choose *Connect Swiggy* on the menus page and sign in on Swiggy's own page. The server then asks Swiggy's Food MCP server for restaurants near the chosen college, using the college's coordinates, and shows their dishes and prices as orange menus. Saved Swiggy addresses also appear in the location panel.

Only read-only tools are called. Booking one of these dishes is a demo inside this app: nothing is sent to Swiggy or the restaurant, and the menus, checkout and order pages say so. Menus are kept in memory for five minutes.

### Colleges

`server/src/ghar/colleges.json` holds 69 colleges with area, PIN code, coordinates and email domains. A student's college comes from their email, so ratings always land on the right campus. Students can ask for a missing college from the location panel, and operations approves it. Before a real launch, check each email domain with the college.

### Rules the server enforces

- **Overselling**: portions are counted from orders, and checking and reserving happen in one uninterrupted step. Unpaid holds end after 5 minutes.
- **Prices**: each order keeps its own copy of the item and price. Budget filters use price plus fee.
- **Votes and reviews**: only for a dish in the student's own delivered order, one per student per dish. Emails are stored only as a keyed hash. Three reports hide a review until operations checks it.
- **Percentages** are plain counts. Recent votes (45-day half-life) only affect the order of the list.
- **Delivery**: a handover needs the student's code, which kitchens and operations never see on their screens.
- **Menu photos**: reading a photo makes a draft. Unclear lines must be checked before the server accepts the menu.

### Optional services (`server/.env`)

| Setting | Turns on |
| --- | --- |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Real payments and refunds. Without them, payment is simulated. |
| `SMTP_URL`, `MAIL_FROM` | Emailing sign-in codes instead of showing them |
| `ANTHROPIC_API_KEY` | Reading menu photos with Claude (better for joined-up handwriting) and AI review summaries |

These three are covered by code but were not run against the live services. Use Razorpay test keys first.

### Before real use

FSSAI numbers are checked by hand in operations. Data is in one JSON file, so run one server process only and move to a database before running more. The built-in photo reader handles print, block letters and chalkboards; joined-up handwriting needs the Claude option.

---

## Campus Drop (Food for Thought 2.0)

Built directly from the **Campus Drop product and execution plan (22 Dec 2026)**:

- **Student Rewards Verification (`/campus-drop`)**: Optional lightweight campus email verification (reuses Student Rewards concept; no new password system).
- **College Drop Slots (`Lunch · 12:30 PM` & `Dinner · 8:30 PM`)**: Separate carts per slot (strictly separate from the regular Swiggy cart), ₹7 fixed drop fee vs ₹30 solo, multi-restaurant individual ordering inside the same drop, and live batch progress (`Break-even: 2.4 · Launch gate: 5`).
- **Budget Buddy AI Recommender**: Deterministic 4-step logic — hard-filters by diet, open slot, stock, and **all-in price (meal + ₹7 fee + 5% GST) ≤ budget**, ranks by preference + value + on-time %, returns **top 3 options with one-line reasons**, and **never auto-adds to cart**.
- **Slot Tracking & Gate Handover (`/campus-drop/orders/:id`)**: Full state machine (`ORDER_PLACED` → `SLOT_LOCKED` → `BATCH_PREPARING` → `DISPATCHED` → `AT_GATE` → `COLLECTED`), **sealed bag code verification**, **missed-pickup support ticket flow** (10-minute gate wait), demo ops stage stepper, and **quick-tag ratings**.
- **Phase 2 Features (badged clearly)**: **Menu Vote** (weekly student voting), and **Closing-Time Specials** (9:30 PM surplus meals — bundle into an existing drop or pickup only, never solo delivered).
- **Unit Economics & Pilot Gates (`/campus-drop/economics`)**: Interactive simulator matching the plan's formula (`₹24 + ₹7 − ₹6 − ₹60 ÷ orders/trip`), discount policy guardrail (warns against 15% Swiggy-funded discounts), live batch tickets, pilot kill/target thresholds, and FY26 public benchmark context. All economics numbers are clearly labeled **planning assumptions, not actual Swiggy data**.
- **Later Phases (1-line roadmap)**: Weekly Meal Plans, Squad Dineout/Instamart plans, and optional capped streaks.
- **Privacy Control**: One-click **Delete my Campus Drop data** button (`DELETE /api/campus/privacy/data`).

## Optional Live Swiggy MCP Mode (`/live`)

The entire clone stays **100% zero-auth by default**. When you want to demo **real nearby Swiggy restaurants and live menus**, open **`/live`** (or click **Live Swiggy** in the navbar):
- Uses Swiggy's **official Food MCP server** (`https://mcp.swiggy.com/food`) with **OAuth 2.1 + PKCE (`S256`)** and RFC 7591 dynamic client registration.
- Login/OTP happens directly on Swiggy's official authorization screen. Access/refresh tokens stay **strictly in server memory** behind an `HttpOnly; SameSite=Lax` cookie.
- Runs in **strict read-only safe mode** (`place_food_order`, `update_food_cart`, `apply_food_coupon`, `clear_food_cart`, `cancel_order` are blocked).
- Disconnect anytime to return cleanly to zero-auth mode.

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

- **Frontend (`client/`)**: React 18, Vite 6, GSAP (ScrollTrigger, Flip, SplitText), three.js, Lenis, React Router 6, Lucide Icons, modular CSS design system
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
