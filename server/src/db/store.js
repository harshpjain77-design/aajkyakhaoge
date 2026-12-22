const fs = require('fs');
const path = require('path');
const { dataFile } = require('../config/env');
const { createInitialData, RESTAURANTS, COUPONS, CITIES, CUISINE_CAROUSEL } = require('../data/seed');

class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = null;
    this.load();
  }

  load() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.data = {
          addresses: Array.isArray(parsed.addresses) ? parsed.addresses : [],
          carts: parsed.carts && typeof parsed.carts === 'object' ? parsed.carts : {},
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          favorites: parsed.favorites && typeof parsed.favorites === 'object' ? parsed.favorites : {},
          restaurants: RESTAURANTS,
          coupons: COUPONS,
          cities: CITIES,
          cuisineCarousel: CUISINE_CAROUSEL,
        };
        return;
      } catch (err) {
        console.warn('[store] Failed to parse existing store, re-seeding:', err.message);
      }
    }

    this.data = createInitialData();
    this.persist();
  }

  persist() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = JSON.stringify(
      {
        addresses: this.data.addresses,
        carts: this.data.carts,
        orders: this.data.orders,
        favorites: this.data.favorites,
      },
      null,
      2
    );
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  ensureGuestAddresses(guestId) {
    const existing = this.data.addresses.filter((a) => a.guestId === guestId);
    if (existing.length > 0) return existing;
    const now = new Date().toISOString();
    const seeded = {
      id: `addr-${guestId}-home`,
      guestId,
      label: 'Home',
      flatNo: 'Flat 402, Lotus Residency',
      street: '100 Feet Road, Indiranagar',
      landmark: 'Near Metro Station',
      city: 'Bengaluru',
      pincode: '560038',
      createdAt: now,
    };
    this.data.addresses.push(seeded);
    this.persist();
    return [seeded];
  }

  reset() {
    this.data = createInitialData();
    this.persist();
  }

  getData() {
    return this.data;
  }
}

const store = new JsonStore(dataFile);

module.exports = store;
