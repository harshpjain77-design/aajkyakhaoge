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
          users: Array.isArray(parsed.users) ? parsed.users : [],
          addresses: Array.isArray(parsed.addresses) ? parsed.addresses : [],
          carts: parsed.carts && typeof parsed.carts === 'object' ? parsed.carts : {},
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          favorites: parsed.favorites && typeof parsed.favorites === 'object' ? parsed.favorites : {},
          // Always serve fresh catalog definitions from seed so schema updates apply cleanly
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
        users: this.data.users,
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
