const fs = require('fs');
const path = require('path');
const { dataFile } = require('../config/env');
const { createInitialData, RESTAURANTS, COUPONS, CITIES, CUISINE_CAROUSEL } = require('../data/seed');
const { createCampusSeedData } = require('../data/campusSeed');
const { createGharSeed } = require('../ghar/seed');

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
        const defaultCampus = createCampusSeedData();
        const savedCampus = parsed.campus || {};
        this.data = {
          addresses: Array.isArray(parsed.addresses) ? parsed.addresses : [],
          carts: parsed.carts && typeof parsed.carts === 'object' ? parsed.carts : {},
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          favorites: parsed.favorites && typeof parsed.favorites === 'object' ? parsed.favorites : {},
          campus: {
            students: savedCampus.students && typeof savedCampus.students === 'object' ? savedCampus.students : defaultCampus.students,
            slotCarts: savedCampus.slotCarts && typeof savedCampus.slotCarts === 'object' ? savedCampus.slotCarts : defaultCampus.slotCarts,
            campusOrders: Array.isArray(savedCampus.campusOrders) ? savedCampus.campusOrders : defaultCampus.campusOrders,
            mealPlans: Array.isArray(savedCampus.mealPlans) ? savedCampus.mealPlans : defaultCampus.mealPlans,
            menuVotes: savedCampus.menuVotes && typeof savedCampus.menuVotes === 'object' ? savedCampus.menuVotes : defaultCampus.menuVotes,
            userVotes: savedCampus.userVotes && typeof savedCampus.userVotes === 'object' ? savedCampus.userVotes : defaultCampus.userVotes,
            // Stores saved before version 2 hold made-up sample rating counts, so those are dropped.
            itemRatings: savedCampus.ratingsVersion === 2 && savedCampus.itemRatings ? savedCampus.itemRatings : defaultCampus.itemRatings,
            ratingsVersion: 2,
            seedBatches: Array.isArray(savedCampus.seedBatches) ? savedCampus.seedBatches : defaultCampus.seedBatches,
            seedPlanCommitments: Array.isArray(savedCampus.seedPlanCommitments) ? savedCampus.seedPlanCommitments : defaultCampus.seedPlanCommitments,
            supportTickets: Array.isArray(savedCampus.supportTickets) ? savedCampus.supportTickets : defaultCampus.supportTickets,
            stockOverrides: savedCampus.stockOverrides && typeof savedCampus.stockOverrides === 'object' ? savedCampus.stockOverrides : defaultCampus.stockOverrides,
            weeklyBudgets: savedCampus.weeklyBudgets && typeof savedCampus.weeklyBudgets === 'object' ? savedCampus.weeklyBudgets : {},
            budgetBuddyStats:
              savedCampus.budgetBuddyStats && typeof savedCampus.budgetBuddyStats === 'object'
                ? {
                    totalSearches: Number(savedCampus.budgetBuddyStats.totalSearches || 0),
                    addToCartTaps: Number(savedCampus.budgetBuddyStats.addToCartTaps || 0),
                    ordersConverted: Number(savedCampus.budgetBuddyStats.ordersConverted || 0),
                    byGuest:
                      savedCampus.budgetBuddyStats.byGuest && typeof savedCampus.budgetBuddyStats.byGuest === 'object'
                        ? savedCampus.budgetBuddyStats.byGuest
                        : {},
                  }
                : { totalSearches: 0, addToCartTaps: 0, ordersConverted: 0, byGuest: {} },
          },
          ghar: { ...createGharSeed(), ...(parsed.ghar?.version === 2 ? parsed.ghar : {}) },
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

    this.data = {
      ...createInitialData(),
      campus: {
        ...createCampusSeedData(),
        weeklyBudgets: {},
        budgetBuddyStats: { totalSearches: 0, addToCartTaps: 0, ordersConverted: 0, byGuest: {} },
      },
      ghar: createGharSeed(),
    };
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
        campus: this.data.campus,
        ghar: this.data.ghar,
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
    this.data = {
      ...createInitialData(),
      campus: {
        ...createCampusSeedData(),
        weeklyBudgets: {},
        budgetBuddyStats: { totalSearches: 0, addToCartTaps: 0, ordersConverted: 0, byGuest: {} },
      },
      ghar: createGharSeed(),
    };
    this.persist();
  }

  getData() {
    return this.data;
  }
}

const store = new JsonStore(dataFile);

module.exports = store;
