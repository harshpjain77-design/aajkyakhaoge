const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const store = require('../db/store');
const {
  HOSTELS,
  SLOTS,
  CAMPUS_PARTNERS,
  MENU_VOTE_ITEMS,
  CLOSING_SPECIALS,
  QUICK_RATING_TAGS,
  UNIT_ECONOMICS_ASSUMPTIONS,
  MEAL_PLAN_DAYS,
  MEAL_PLAN_POLICY,
  MEAL_PLAN_CATALOG,
  getAllCampusItems,
} = require('../data/campusSeed');
const {
  computeAllInItemPrice,
  calculateSlotBill,
  calculateContributionModel,
} = require('../utils/campusBilling');
const { recommendBudgetMeals } = require('../utils/budgetBuddy');
const { buildBatchPlan, HOSTEL_DROP_MITIGATIONS } = require('../utils/batchPlanner');
const {
  buildCampusPricingContext,
  buildThreeWayAllowance,
  normalizeFulfillment,
  diffTotals,
  parseMaxTotal,
} = require('../utils/pricingContext');

const router = express.Router();

const ORDER_STATES = [
  { key: 'ORDER_PLACED', label: 'Order Placed', timeHint: 'Before cut-off', description: 'Locked into your selected hostel drop slot.' },
  { key: 'SLOT_LOCKED', label: 'Slot Locked', timeHint: 'Cut-off reached', description: 'Orders grouped by restaurant, hostel gate & drop window.' },
  { key: 'BATCH_PREPARING', label: 'Batch Preparing', timeHint: '+15 min', description: 'One batch ticket sent to partner kitchen.' },
  { key: 'DISPATCHED', label: 'Dispatched', timeHint: '+40 min', description: 'Sealed coded bags scanned and out with rider.' },
  { key: 'AT_GATE', label: 'At Hostel Gate', timeHint: 'Drop time', description: 'Rider is waiting at your gate for 10 minutes. Show bag code!' },
  { key: 'COLLECTED', label: 'Collected', timeHint: 'Done', description: 'Bag code verified and meal handed over.' },
];

const FORWARD_STATES = ['ORDER_PLACED', 'SLOT_LOCKED', 'BATCH_PREPARING', 'DISPATCHED', 'AT_GATE'];

function getSlotStatus(slot) {
  const campus = store.getData().campus;
  const seedOrders = (campus.seedBatches || [])
    .filter((b) => b.slotId === slot.id)
    .reduce((sum, b) => sum + b.orderCount, 0);
  const liveOrders = (campus.campusOrders || []).filter(
    (o) => o.slotId === slot.id && o.status !== 'CANCELLED'
  ).length;
  const totalOrders = seedOrders + liveOrders;

  // For demo usability, slots default open during evaluation while clearly showing cut-off timings
  return {
    ...slot,
    isOpen: totalOrders < slot.maxCapacity,
    currentOrders: totalOrders,
    remainingCapacity: Math.max(0, slot.maxCapacity - totalOrders),
    breakEvenReached: totalOrders >= 3,
    launchGateReached: totalOrders >= 5,
    modeLabel: 'Pilot demo slot (open for testing)',
  };
}

function getSlotById(slotId) {
  const raw = SLOTS.find((s) => s.id === slotId);
  return raw ? getSlotStatus(raw) : null;
}

function getCartKey(guestId, slotId) {
  return `${guestId}::${slotId}`;
}

function getSlotCart(guestId, slotId) {
  const campus = store.getData().campus;
  const key = getCartKey(guestId, slotId);
  if (!campus.slotCarts[key]) {
    campus.slotCarts[key] = {
      slotId,
      hostelId: HOSTELS[0].id,
      fulfillmentMethod: 'DROP',
      timeTier: 'auto',
      demandTier: 'auto',
      items: [],
    };
  }
  const cart = campus.slotCarts[key];
  if (!cart.fulfillmentMethod) cart.fulfillmentMethod = 'DROP';
  if (!cart.timeTier) cart.timeTier = 'auto';
  if (!cart.demandTier) cart.demandTier = 'auto';
  return cart;
}

function serializeSlotCart(guestId, slotId, overrides = {}) {
  const slot = getSlotById(slotId) || getSlotStatus(SLOTS[1]);
  const cart = getSlotCart(guestId, slot.id);
  const effectiveHostelId = overrides.hostelId || cart.hostelId;
  const hostel = HOSTELS.find((h) => h.id === effectiveHostelId) || HOSTELS[0];
  const pricingContext = buildCampusPricingContext({
    fulfillmentMethod: normalizeFulfillment(overrides.fulfillmentMethod || cart.fulfillmentMethod, 'campus'),
    hostel,
    slot,
    timeTier: overrides.timeTier || cart.timeTier || 'auto',
    demandTier: overrides.demandTier || cart.demandTier || 'auto',
  });
  const bill = calculateSlotBill(cart.items, slot, pricingContext);
  return {
    slotId: slot.id,
    slotLabel: slot.label,
    cutoffTime: slot.cutoffTime,
    dropTime: slot.dropTime,
    hostel,
    context: {
      fulfillmentMethod: pricingContext.fulfillmentMethod,
      hostelId: hostel.id,
      timeTier: cart.timeTier || 'auto',
      demandTier: cart.demandTier || 'auto',
    },
    items: cart.items,
    bill,
  };
}

function generateBagCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const l1 = letters[crypto.randomInt(0, letters.length)];
  const d1 = digits[crypto.randomInt(0, digits.length)];
  const l2 = letters[crypto.randomInt(0, letters.length)];
  const d2 = digits[crypto.randomInt(0, digits.length)];
  return `${l1}${d1}-${l2}${d2}`;
}

function generateSealId() {
  return `TS-${crypto.randomInt(10000, 99999)}`;
}

function generateProxyPin() {
  return String(crypto.randomInt(1000, 9999));
}

function decorateOrder(order) {
  if (!order) return null;
  const stateIdx = FORWARD_STATES.indexOf(order.status);
  const collectedIdx = order.status === 'COLLECTED' ? 5 : stateIdx;
  return {
    ...order,
    stepIndex: collectedIdx,
    steps: ORDER_STATES,
    canCancel: order.status === 'ORDER_PLACED',
    canAdvance: FORWARD_STATES.includes(order.status) && order.status !== 'AT_GATE',
    canHandover: order.status === 'AT_GATE',
    canRate: order.status === 'COLLECTED' && !order.rating,
    gateWaitSeconds: 600,
  };
}

// 1. Overview (slots, hostels, menus, student verification status, live counts, cluster density, all-in pricing)
router.get('/overview', (req, res) => {
  const campus = store.getData().campus;
  const student = campus.students[req.guestId] || { verified: false, hostelId: HOSTELS[0].id };
  const slots = SLOTS.map(getSlotStatus);
  const allItems = getAllCampusItems();
  const activeSlotId = String(req.query.slotId || 'dinner-2030');
  const activeSlot = slots.find((s) => s.id === activeSlotId) || slots[1];
  const fulfillmentMethod = normalizeFulfillment(req.query.fulfillment, 'campus');
  const hostelId = String(req.query.hostelId || student.hostelId || HOSTELS[0].id);
  const hostel = HOSTELS.find((h) => h.id === hostelId) || HOSTELS[0];
  const timeTier = String(req.query.timeTier || 'auto');
  const demandTier = String(req.query.demandTier || 'auto');
  const maxTotal = parseMaxTotal(req.query.maxTotal);

  const pricingContext = buildCampusPricingContext({
    fulfillmentMethod,
    hostel,
    slot: activeSlot,
    timeTier,
    demandTier,
  });

  const batchPlan = buildBatchPlan({
    slots: SLOTS,
    hostels: HOSTELS,
    partners: CAMPUS_PARTNERS,
    seedBatches: campus.seedBatches,
    liveOrders: campus.campusOrders,
  });

  const hotKitchensBySlot = {};
  for (const s of SLOTS) {
    hotKitchensBySlot[s.id] = [
      ...new Set(
        batchPlan.slotClusterSummary
          .filter((c) => c.slotId === s.id)
          .flatMap((c) => c.hotKitchenIds)
      ),
    ];
  }

  let totalMatchingItems = 0;
  const overBudgetItems = [];
  const partners = CAMPUS_PARTNERS.map((partner) => ({
    ...partner,
    alreadyInSlotIds: SLOTS.filter((s) => hotKitchensBySlot[s.id].includes(partner.id)).map((s) => s.id),
    items: partner.items
      .map((item) => {
        const remainingStock =
          campus.stockOverrides[item.id] !== undefined ? campus.stockOverrides[item.id] : item.stock;
        const ratingMeta = campus.itemRatings[item.id] || { count: 0, tags: {} };
        const topTags = Object.entries(ratingMeta.tags)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([tag]) => tag);
        const priceBreakdown = computeAllInItemPrice(item.price, pricingContext);
        const allowance = buildThreeWayAllowance({
          itemPrice: item.price,
          maxTotal,
          activeMethod: fulfillmentMethod,
          flow: 'campus',
          hostel,
          slot: activeSlot,
          timeTier,
          demandTier,
        });
        const withinLimit = maxTotal === null || priceBreakdown.allInTotal <= maxTotal;
        const enriched = {
          ...item,
          partnerId: partner.id,
          restaurantName: partner.name,
          onTimeRate: partner.onTimeRate,
          thermalClass: item.thermalClass || 'INSULATED_HOT',
          remainingStock,
          priceBreakdown,
          allowance,
          withinLimit,
          verifiedOrdersCount: ratingMeta.count,
          topTags,
        };
        if (withinLimit) totalMatchingItems += 1;
        else overBudgetItems.push(enriched);
        return enriched;
      })
      .filter((item) => item.withinLimit),
  }));

  overBudgetItems.sort((a, b) => a.allowance.overBy - b.allowance.overBy);

  res.json({
    student,
    hostels: HOSTELS,
    slots,
    partners,
    overBudgetItems,
    quickRatingTags: QUICK_RATING_TAGS,
    totalMenuItems: allItems.length,
    totalMatchingItems,
    activePlansCount: (campus.mealPlans || []).filter(
      (p) => p.guestId === req.guestId && p.status === 'ACTIVE'
    ).length,
    pricingMeta: {
      maxTotal,
      ...pricingContext,
    },
    clusterSummary: batchPlan.slotClusterSummary,
    carts: {
      'lunch-1230': serializeSlotCart(req.guestId, 'lunch-1230', { fulfillmentMethod, hostelId, timeTier, demandTier }),
      'dinner-2030': serializeSlotCart(req.guestId, 'dinner-2030', { fulfillmentMethod, hostelId, timeTier, demandTier }),
    },
    activeOrdersCount: (campus.campusOrders || []).filter(
      (o) => o.guestId === req.guestId && !['COLLECTED', 'CANCELLED', 'MISSED_PICKUP'].includes(o.status)
    ).length,
    assumptions: UNIT_ECONOMICS_ASSUMPTIONS,
  });
});

// 2. Student Rewards lightweight verification (zero password / zero auth wall)
const verifySchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid campus email address.'),
  hostelId: z.string().min(1),
  collegeName: z.string().trim().min(2).max(100).optional().default('Partner Campus'),
});

router.post('/verify', (req, res, next) => {
  try {
    const parsed = verifySchema.parse(req.body);
    const hostel = HOSTELS.find((h) => h.id === parsed.hostelId);
    if (!hostel) {
      return res.status(400).json({ error: 'Selected hostel gate not found.' });
    }
    const domain = parsed.email.split('@')[1] || '';
    const isAcademicDomain = /\.(edu|ac\.in|edu\.in)$/i.test(domain);
    const campus = store.getData().campus;
    const student = {
      verified: true,
      emailDomain: domain,
      verificationMethod: isAcademicDomain
        ? 'Campus email domain (Student Rewards simulated)'
        : 'Student Rewards demo pass (simulated)',
      collegeName: parsed.collegeName,
      hostelId: hostel.id,
      hostelName: hostel.name,
      verifiedAt: new Date().toISOString(),
    };
    campus.students[req.guestId] = student;
    store.persist();
    return res.json({ student });
  } catch (err) {
    return next(err);
  }
});

router.delete('/verify', (req, res) => {
  const campus = store.getData().campus;
  delete campus.students[req.guestId];
  store.persist();
  res.json({ student: { verified: false, hostelId: HOSTELS[0].id } });
});

function ensureBuddyStats(campus) {
  if (!campus.budgetBuddyStats || typeof campus.budgetBuddyStats !== 'object') {
    campus.budgetBuddyStats = { totalSearches: 0, addToCartTaps: 0, ordersConverted: 0, byGuest: {} };
  }
  if (!campus.budgetBuddyStats.byGuest || typeof campus.budgetBuddyStats.byGuest !== 'object') {
    campus.budgetBuddyStats.byGuest = {};
  }
  if (!campus.weeklyBudgets || typeof campus.weeklyBudgets !== 'object') {
    campus.weeklyBudgets = {};
  }
  return campus.budgetBuddyStats;
}

function getGuestBuddyStats(campus, guestId) {
  const stats = ensureBuddyStats(campus);
  if (!stats.byGuest[guestId]) {
    stats.byGuest[guestId] = { searches: 0, addToCartTaps: 0, ordersConverted: 0 };
  }
  return stats.byGuest[guestId];
}

function getBudgetBuddyStatsSnapshot(campus) {
  const stats = ensureBuddyStats(campus);
  const totalSearches = Number(stats.totalSearches || 0);
  const addToCartTaps = Number(stats.addToCartTaps || 0);
  const ordersConverted = Number(stats.ordersConverted || 0);
  const searchToOrderRate = totalSearches > 0 ? Math.round((ordersConverted / totalSearches) * 100) : 0;
  return { totalSearches, addToCartTaps, ordersConverted, searchToOrderRate };
}

function getWeeklyBudgetStatus(campus, guestId) {
  ensureBuddyStats(campus);
  const weeklyBudget =
    campus.weeklyBudgets[guestId] !== undefined && campus.weeklyBudgets[guestId] !== null
      ? Number(campus.weeklyBudgets[guestId])
      : null;

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentOrders = (campus.campusOrders || []).filter((o) => {
    if (o.guestId !== guestId || o.status === 'CANCELLED') return false;
    const ts = new Date(o.createdAt).getTime();
    return Number.isFinite(ts) && ts >= weekAgo;
  });

  const spentThisWeek = recentOrders.reduce((sum, o) => sum + Number(o.bill?.toPay || 0), 0);
  const remainingThisWeek = weeklyBudget !== null ? Math.max(0, weeklyBudget - spentThisWeek) : null;
  const overWeeklyBy = weeklyBudget !== null && spentThisWeek > weeklyBudget ? spentThisWeek - weeklyBudget : 0;

  return {
    weeklyBudget,
    spentThisWeek,
    remainingThisWeek,
    overWeeklyBy,
    weeklyOrderCount: recentOrders.length,
  };
}

// 3. Budget Buddy (4-step deterministic logic; never invents prices or auto-adds to cart)
const buddySchema = z.object({
  query: z.string().max(240).optional().default(''),
  slotId: z.string().optional().default('dinner-2030'),
  diet: z.enum(['auto', 'any', 'veg', 'non-veg']).optional().default('auto'),
  budget: z.number().min(50).max(1000).optional(),
  mood: z.enum(['any', 'filling', 'light', 'protein', 'fastest']).optional().default('any'),
  trackSearch: z.boolean().optional().default(true),
  fulfillmentMethod: z.enum(['DROP', 'PICKUP', 'DELIVERY']).optional().default('DROP'),
  hostelId: z.string().optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional().default('auto'),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional().default('auto'),
});

router.post('/budget-buddy', (req, res, next) => {
  try {
    const parsed = buddySchema.parse(req.body);
    const slot = getSlotById(parsed.slotId) || getSlotStatus(SLOTS[1]);
    const hostel = HOSTELS.find((h) => h.id === parsed.hostelId) || HOSTELS[0];
    const pricingContext = buildCampusPricingContext({
      fulfillmentMethod: parsed.fulfillmentMethod,
      hostel,
      slot,
      timeTier: parsed.timeTier,
      demandTier: parsed.demandTier,
    });
    const campus = store.getData().campus;
    const result = recommendBudgetMeals({
      items: getAllCampusItems(),
      slot,
      query: parsed.query,
      dietOverride: parsed.diet,
      budgetOverride: parsed.budget,
      mood: parsed.mood,
      stockOverrides: campus.stockOverrides,
      itemRatings: campus.itemRatings,
      pricingContext,
    });

    if (parsed.trackSearch) {
      const stats = ensureBuddyStats(campus);
      const guestStats = getGuestBuddyStats(campus, req.guestId);
      stats.totalSearches = Number(stats.totalSearches || 0) + 1;
      guestStats.searches = Number(guestStats.searches || 0) + 1;
      store.persist();
    }

    return res.json({
      slotId: slot.id,
      slotLabel: slot.label,
      ...result,
      weeklyBudgetStatus: getWeeklyBudgetStatus(campus, req.guestId),
      stats: getBudgetBuddyStatsSnapshot(campus),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/budget-buddy/stats', (req, res) => {
  const campus = store.getData().campus;
  return res.json({
    weeklyBudgetStatus: getWeeklyBudgetStatus(campus, req.guestId),
    stats: getBudgetBuddyStatsSnapshot(campus),
  });
});

const weeklyBudgetSchema = z.object({
  weeklyBudget: z.number().min(100).max(10000).nullable(),
});

router.put('/budget-buddy/settings', (req, res, next) => {
  try {
    const parsed = weeklyBudgetSchema.parse(req.body);
    const campus = store.getData().campus;
    ensureBuddyStats(campus);
    if (parsed.weeklyBudget === null) {
      delete campus.weeklyBudgets[req.guestId];
    } else {
      campus.weeklyBudgets[req.guestId] = Math.round(parsed.weeklyBudget);
    }
    store.persist();
    return res.json({
      weeklyBudgetStatus: getWeeklyBudgetStatus(campus, req.guestId),
    });
  } catch (err) {
    return next(err);
  }
});

// 4. Separate Campus Drop Cart per slot (supports multi-restaurant individual ordering inside one drop!)
router.get('/cart', (req, res) => {
  const slotId = String(req.query.slotId || 'dinner-2030');
  res.json(serializeSlotCart(req.guestId, slotId));
});

const campusContextSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  fulfillmentMethod: z.enum(['DROP', 'PICKUP', 'DELIVERY']).optional(),
  hostelId: z.string().optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
  maxAllIn: z.number().positive().nullable().optional(),
});

router.patch('/cart/context', (req, res, next) => {
  try {
    const parsed = campusContextSchema.parse(req.body);
    const slot = getSlotById(parsed.slotId) || getSlotStatus(SLOTS[1]);
    const cart = getSlotCart(req.guestId, slot.id);
    const prevHostel = HOSTELS.find((h) => h.id === cart.hostelId) || HOSTELS[0];
    const prevCtx = buildCampusPricingContext({
      fulfillmentMethod: cart.fulfillmentMethod,
      hostel: prevHostel,
      slot,
      timeTier: cart.timeTier,
      demandTier: cart.demandTier,
    });
    const prevBill = calculateSlotBill(cart.items, slot, prevCtx);

    if (parsed.fulfillmentMethod) cart.fulfillmentMethod = parsed.fulfillmentMethod;
    if (parsed.hostelId && HOSTELS.some((h) => h.id === parsed.hostelId)) {
      cart.hostelId = parsed.hostelId;
    }
    if (parsed.timeTier) cart.timeTier = parsed.timeTier;
    if (parsed.demandTier) cart.demandTier = parsed.demandTier;

    store.persist();
    const serialized = serializeSlotCart(req.guestId, slot.id);
    const priceChange =
      cart.items.length > 0
        ? diffTotals(prevBill.toPay, serialized.bill, parseMaxTotal(parsed.maxAllIn))
        : null;

    return res.json({ ...serialized, priceChange });
  } catch (err) {
    return next(err);
  }
});

const addSlotItemSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  hostelId: z.string().optional(),
  fulfillmentMethod: z.enum(['DROP', 'PICKUP', 'DELIVERY']).optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(10).optional().default(1),
  source: z.string().optional(),
});

router.post('/cart/items', (req, res, next) => {
  try {
    const parsed = addSlotItemSchema.parse(req.body);
    const slot = getSlotById(parsed.slotId);
    const cart = getSlotCart(req.guestId, parsed.slotId);
    const effectiveMethod = normalizeFulfillment(
      parsed.fulfillmentMethod || cart.fulfillmentMethod,
      'campus'
    );
    if (!slot || (effectiveMethod === 'DROP' && !slot.isOpen)) {
      return res.status(400).json({ error: 'This drop slot is currently full or locked.' });
    }
    const campus = store.getData().campus;
    const item = getAllCampusItems().find((i) => i.id === parsed.itemId);
    if (!item) {
      return res.status(404).json({ error: 'Slot menu item not found.' });
    }
    const remaining =
      campus.stockOverrides[item.id] !== undefined ? campus.stockOverrides[item.id] : item.stock;
    if (remaining <= 0) {
      return res.status(409).json({ error: 'Sorry, this dish is sold out for this slot.' });
    }

    if (parsed.hostelId && HOSTELS.some((h) => h.id === parsed.hostelId)) {
      cart.hostelId = parsed.hostelId;
    }
    if (parsed.fulfillmentMethod) cart.fulfillmentMethod = parsed.fulfillmentMethod;
    if (parsed.timeTier) cart.timeTier = parsed.timeTier;
    if (parsed.demandTier) cart.demandTier = parsed.demandTier;

    const existing = cart.items.find((i) => i.itemId === item.id);
    if (existing) {
      if (existing.quantity + parsed.quantity > remaining) {
        return res.status(409).json({ error: `Only ${remaining} left in stock for this slot.` });
      }
      existing.quantity += parsed.quantity;
      if (parsed.source === 'budget-buddy') {
        existing.fromBudgetBuddy = true;
      }
    } else {
      cart.items.push({
        itemId: item.id,
        partnerId: item.partnerId,
        restaurantName: item.restaurantName,
        name: item.name,
        price: item.price,
        veg: item.veg,
        image: item.image,
        quantity: parsed.quantity,
        ...(parsed.source === 'budget-buddy' ? { fromBudgetBuddy: true } : {}),
      });
    }

    if (parsed.source === 'budget-buddy') {
      const stats = ensureBuddyStats(campus);
      const guestStats = getGuestBuddyStats(campus, req.guestId);
      stats.addToCartTaps = Number(stats.addToCartTaps || 0) + 1;
      guestStats.addToCartTaps = Number(guestStats.addToCartTaps || 0) + 1;
    }

    store.persist();
    return res.json(serializeSlotCart(req.guestId, slot.id));
  } catch (err) {
    return next(err);
  }
});

// 4b. Add a LIVE Swiggy MCP dish directly into a Campus Drop slot cart!
const addLiveItemSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']).default('dinner-2030'),
  hostelId: z.string().optional(),
  itemId: z.string().min(1),
  partnerId: z.string().optional(),
  restaurantName: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(160),
  price: z.number().finite().positive().max(10000),
  veg: z.boolean().optional().default(true),
  image: z.string().optional().default(''),
  quantity: z.number().int().min(1).max(10).optional().default(1),
});

router.post('/cart/live-item', (req, res, next) => {
  try {
    const parsed = addLiveItemSchema.parse(req.body);
    const slot = getSlotById(parsed.slotId);
    if (!slot || !slot.isOpen) {
      return res.status(400).json({ error: 'This drop slot is currently full or locked.' });
    }
    const cart = getSlotCart(req.guestId, slot.id);
    if (parsed.hostelId && HOSTELS.some((h) => h.id === parsed.hostelId)) {
      cart.hostelId = parsed.hostelId;
    }

    const safeItemId = `live-${parsed.itemId}`;
    const roundedPrice = Math.round(parsed.price);
    const existing = cart.items.find((i) => i.itemId === safeItemId);
    if (existing) {
      existing.quantity = Math.min(10, existing.quantity + parsed.quantity);
    } else {
      cart.items.push({
        itemId: safeItemId,
        partnerId: parsed.partnerId || `live-rest-${parsed.restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        restaurantName: parsed.restaurantName,
        name: parsed.name,
        price: roundedPrice,
        veg: parsed.veg,
        image: parsed.image,
        quantity: parsed.quantity,
        isLiveSwiggy: true,
      });
    }

    store.persist();
    return res.json(serializeSlotCart(req.guestId, slot.id));
  } catch (err) {
    return next(err);
  }
});

const patchSlotQtySchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  quantity: z.number().int().min(0).max(10),
});

router.patch('/cart/items/:itemId', (req, res, next) => {
  try {
    const parsed = patchSlotQtySchema.parse(req.body);
    const cart = getSlotCart(req.guestId, parsed.slotId);
    const idx = cart.items.findIndex((i) => i.itemId === req.params.itemId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Item not found in slot cart.' });
    }
    if (parsed.quantity === 0) {
      cart.items.splice(idx, 1);
    } else {
      cart.items[idx].quantity = parsed.quantity;
    }
    store.persist();
    return res.json(serializeSlotCart(req.guestId, parsed.slotId));
  } catch (err) {
    return next(err);
  }
});

router.delete('/cart', (req, res) => {
  const slotId = String(req.query.slotId || 'dinner-2030');
  const campus = store.getData().campus;
  const prev = getSlotCart(req.guestId, slotId);
  campus.slotCarts[getCartKey(req.guestId, slotId)] = {
    slotId,
    hostelId: prev.hostelId || HOSTELS[0].id,
    fulfillmentMethod: prev.fulfillmentMethod || 'DROP',
    timeTier: prev.timeTier || 'auto',
    demandTier: prev.demandTier || 'auto',
    items: [],
  };
  store.persist();
  res.json(serializeSlotCart(req.guestId, slotId));
});

// 5. Place Campus Drop order (generates sealed bag code + decrements slot stock)
const placeDropOrderSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  hostelId: z.string().min(1),
  fulfillmentMethod: z.enum(['DROP', 'PICKUP', 'DELIVERY']).optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
  expectedToPay: z.number().optional(),
  priceChangeConfirmed: z.boolean().optional().default(false),
  maxAllIn: z.number().positive().nullable().optional(),
  paymentMethod: z.enum(['UPI', 'CARD', 'WALLET']).default('UPI'),
  includeClosingSpecialId: z.string().optional(),
});

router.post('/orders', (req, res, next) => {
  try {
    const parsed = placeDropOrderSchema.parse(req.body);
    const campus = store.getData().campus;
    const slot = getSlotById(parsed.slotId);
    const cart = getSlotCart(req.guestId, parsed.slotId);
    const fulfillmentMethod = normalizeFulfillment(
      parsed.fulfillmentMethod || cart.fulfillmentMethod,
      'campus'
    );
    if (!slot || (fulfillmentMethod === 'DROP' && !slot.isOpen)) {
      return res.status(400).json({ error: 'This drop slot is locked or full.' });
    }
    const hostel = HOSTELS.find((h) => h.id === parsed.hostelId);
    if (!hostel) {
      return res.status(404).json({ error: 'Hostel gate not found.' });
    }

    if (!cart.items || cart.items.length === 0) {
      return res.status(400).json({ error: 'Add at least one meal to your drop cart first.' });
    }

    const orderItems = cart.items.map((i) => ({ ...i }));

    // Phase 2 safety rule: Closing-Time Specials can ONLY be added inside an existing drop (never solo delivered!)
    if (parsed.includeClosingSpecialId) {
      const special = CLOSING_SPECIALS.find((s) => s.id === parsed.includeClosingSpecialId);
      if (special) {
        orderItems.push({
          itemId: special.id,
          partnerId: special.partnerId,
          restaurantName: special.restaurantName,
          name: `${special.name} (Closing Special)`,
          price: special.specialPrice,
          veg: special.veg,
          image: special.image,
          quantity: 1,
          isClosingSpecial: true,
        });
      }
    }

    const pricingContext = buildCampusPricingContext({
      fulfillmentMethod,
      hostel,
      slot,
      timeTier: parsed.timeTier || cart.timeTier || 'auto',
      demandTier: parsed.demandTier || cart.demandTier || 'auto',
    });
    const bill = calculateSlotBill(orderItems, slot, pricingContext);

    if (
      parsed.expectedToPay !== undefined &&
      Math.round(parsed.expectedToPay) !== Math.round(bill.toPay) &&
      !parsed.priceChangeConfirmed
    ) {
      const priceChange = diffTotals(
        parsed.expectedToPay,
        bill,
        parseMaxTotal(parsed.maxAllIn)
      );
      return res.status(409).json({
        code: 'PRICE_CHANGED',
        error: `Your checkout total changed from ₹${Math.round(parsed.expectedToPay)} to ₹${bill.toPay}. Please review and confirm before paying.`,
        priceChange,
        bill,
      });
    }

    // Decrement stock cleanly for local catalog dishes (live Swiggy & closing specials skip local stock)
    for (const item of orderItems) {
      if (item.isClosingSpecial || item.isLiveSwiggy) continue;
      const base = getAllCampusItems().find((m) => m.id === item.itemId);
      if (base) {
        const curr =
          campus.stockOverrides[item.itemId] !== undefined ? campus.stockOverrides[item.itemId] : base.stock;
        campus.stockOverrides[item.itemId] = Math.max(0, curr - item.quantity);
      }
    }

    const bagCode = generateBagCode();
    const sealId = generateSealId();
    const proxyPin = generateProxyPin();
    const orderId = `DROP-${crypto.randomInt(100000, 999999)}`;
    const partnerNames = [...new Set(orderItems.map((i) => i.restaurantName))];
    const hasCrispItem = orderItems.some((i) => /dosa|roll|fries|vada|samosa/i.test(i.name));

    const order = {
      id: orderId,
      guestId: req.guestId,
      slotId: slot.id,
      slotLabel: slot.label,
      cutoffTime: slot.cutoffTime,
      dropTime: slot.dropTime,
      fulfillmentMethod,
      hostel: {
        id: hostel.id,
        name: hostel.name,
        cluster: hostel.cluster,
        dropRack: hostel.dropRack,
      },
      bagCode,
      sealId,
      proxyPin,
      packingNote: hasCrispItem
        ? 'Contains crisp-sensitive item: packed last in vented foil sleeve.'
        : 'All hot-hold items packed in sealed insulated sleeve.',
      status: 'ORDER_PLACED',
      items: orderItems,
      restaurants: partnerNames,
      bill,
      paymentMethod: parsed.paymentMethod,
      paymentStatus: 'DEMO_PREPAID',
      rider:
        fulfillmentMethod === 'PICKUP'
          ? { name: 'Kitchen Counter Pickup', vehicle: 'Self-Pickup', gatePoint: partnerNames[0] || 'Partner Kitchen' }
          : { name: 'Arjun Nair', vehicle: 'KA 01 EV 7742', gatePoint: hostel.dropRack || hostel.name },
      createdAt: new Date().toISOString(),
      atGateAt: null,
      collectedBy: null,
      rating: null,
      supportTicket: null,
    };

    campus.campusOrders.unshift(order);
    if (orderItems.some((i) => i.fromBudgetBuddy)) {
      const stats = ensureBuddyStats(campus);
      const guestStats = getGuestBuddyStats(campus, req.guestId);
      stats.ordersConverted = Number(stats.ordersConverted || 0) + 1;
      guestStats.ordersConverted = Number(guestStats.ordersConverted || 0) + 1;
    }
    campus.slotCarts[getCartKey(req.guestId, slot.id)] = {
      slotId: slot.id,
      hostelId: hostel.id,
      fulfillmentMethod,
      timeTier: parsed.timeTier || cart.timeTier || 'auto',
      demandTier: parsed.demandTier || cart.demandTier || 'auto',
      items: [],
    };
    store.persist();

    return res.status(201).json({ order: decorateOrder(order) });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders', (req, res) => {
  const campus = store.getData().campus;
  const orders = (campus.campusOrders || [])
    .filter((o) => o.guestId === req.guestId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(decorateOrder);
  res.json({ orders });
});

router.get('/orders/:id', (req, res) => {
  const campus = store.getData().campus;
  const order = (campus.campusOrders || []).find(
    (o) => o.id === req.params.id && o.guestId === req.guestId
  );
  if (!order) {
    return res.status(404).json({ error: 'Campus Drop order not found.' });
  }
  return res.json({ order: decorateOrder(order) });
});

// Demo Ops Stepper: advance slot lifecycle through realistic timestamps
router.post('/orders/:id/advance', (req, res) => {
  const campus = store.getData().campus;
  const order = (campus.campusOrders || []).find(
    (o) => o.id === req.params.id && o.guestId === req.guestId
  );
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const idx = FORWARD_STATES.indexOf(order.status);
  if (idx === -1 || idx >= FORWARD_STATES.length - 1) {
    return res.status(400).json({ error: `Cannot advance order from status ${order.status}.` });
  }
  order.status = FORWARD_STATES[idx + 1];
  if (order.status === 'AT_GATE' && !order.atGateAt) {
    order.atGateAt = new Date().toISOString();
  }
  store.persist();
  return res.json({ order: decorateOrder(order) });
});

// Gate Handover: verify exact sealed bag code OR friend's 4-digit Proxy Pickup PIN
const handoverSchema = z.object({
  bagCode: z.string().trim().min(2),
  mode: z.enum(['SELF', 'PROXY']).optional().default('SELF'),
});

router.post('/orders/:id/handover', (req, res, next) => {
  try {
    const parsed = handoverSchema.parse(req.body);
    const campus = store.getData().campus;
    const order = (campus.campusOrders || []).find(
      (o) => o.id === req.params.id && o.guestId === req.guestId
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.status !== 'AT_GATE') {
      return res.status(400).json({ error: 'Order must be at the hostel gate for bag code handover.' });
    }
    const entered = parsed.bagCode.toUpperCase();
    const validSelf = entered === order.bagCode.toUpperCase();
    const validProxy = order.proxyPin && entered === String(order.proxyPin);

    if (!validSelf && !validProxy) {
      return res.status(400).json({
        error: `Code mismatch. Enter your sealed bag code (${order.bagCode}) or roommate proxy PIN.`,
      });
    }
    order.status = 'COLLECTED';
    order.collectedAt = new Date().toISOString();
    order.collectedBy = validProxy && !validSelf ? 'FRIEND_PROXY' : 'STUDENT';
    store.persist();
    return res.json({ order: decorateOrder(order) });
  } catch (err) {
    return next(err);
  }
});

// Operations & Spatial-Temporal Batch Planner (Kitchen tickets, auto-split trips, thermal risk)
router.get('/ops', (_req, res) => {
  const campus = store.getData().campus;
  const plan = buildBatchPlan({
    slots: SLOTS,
    hostels: HOSTELS,
    partners: CAMPUS_PARTNERS,
    seedBatches: campus.seedBatches,
    liveOrders: campus.campusOrders,
  });
  res.json({
    ...plan,
    mitigations: HOSTEL_DROP_MITIGATIONS,
  });
});

// Missed-Pickup Flow: 10-min gate wait elapsed -> support / re-drop / refund ticket
const missedSchema = z.object({
  resolution: z.enum(['REDROP_NEXT_SLOT', 'REQUEST_REFUND', 'CONTACT_SUPPORT']).default('CONTACT_SUPPORT'),
  note: z.string().trim().max(240).optional().default(''),
});

router.post('/orders/:id/missed-pickup', (req, res, next) => {
  try {
    const parsed = missedSchema.parse(req.body);
    const campus = store.getData().campus;
    const order = (campus.campusOrders || []).find(
      (o) => o.id === req.params.id && o.guestId === req.guestId
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (['COLLECTED', 'CANCELLED'].includes(order.status)) {
      return res.status(400).json({ error: 'Missed-pickup flow is not available for completed/cancelled orders.' });
    }

    const ticket = {
      id: `SUP-${crypto.randomInt(1000, 9999)}`,
      orderId: order.id,
      resolution: parsed.resolution,
      note: parsed.note || '10-minute gate waiting window elapsed.',
      status: 'OPEN',
      createdAt: new Date().toISOString(),
    };
    order.status = 'MISSED_PICKUP';
    order.supportTicket = ticket;
    campus.supportTickets.unshift(ticket);
    store.persist();
    return res.json({ order: decorateOrder(order), ticket });
  } catch (err) {
    return next(err);
  }
});

router.post('/orders/:id/cancel', (req, res) => {
  const campus = store.getData().campus;
  const order = (campus.campusOrders || []).find(
    (o) => o.id === req.params.id && o.guestId === req.guestId
  );
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.status !== 'ORDER_PLACED') {
    return res.status(400).json({ error: 'Orders cannot be cancelled after the slot cut-off locks.' });
  }
  order.status = 'CANCELLED';
  store.persist();
  return res.json({ order: decorateOrder(order) });
});

// Quick-tag Rating -> feeds Phase 2 Campus Picks directly from verified orders!
const rateSchema = z.object({
  tags: z.array(z.string()).min(1, 'Pick at least one quick tag.').max(4),
});

router.post('/orders/:id/rate', (req, res, next) => {
  try {
    const parsed = rateSchema.parse(req.body);
    const campus = store.getData().campus;
    const order = (campus.campusOrders || []).find(
      (o) => o.id === req.params.id && o.guestId === req.guestId
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.status !== 'COLLECTED') {
      return res.status(400).json({ error: 'Ratings are allowed only on verified collected orders.' });
    }
    order.rating = { tags: parsed.tags, ratedAt: new Date().toISOString() };

    for (const item of order.items) {
      if (item.isClosingSpecial) continue;
      if (!campus.itemRatings[item.itemId]) {
        campus.itemRatings[item.itemId] = { count: 0, tags: {} };
      }
      const entry = campus.itemRatings[item.itemId];
      entry.count += 1;
      for (const tag of parsed.tags) {
        entry.tags[tag] = (entry.tags[tag] || 0) + 1;
      }
    }

    store.persist();
    return res.json({ order: decorateOrder(order) });
  } catch (err) {
    return next(err);
  }
});

// Phase 2: Campus Picks (recommendations + short tags ONLY from verified orders)
router.get('/picks', (_req, res) => {
  const campus = store.getData().campus;
  const allItems = getAllCampusItems();
  const picks = allItems
    .map((item) => {
      const meta = campus.itemRatings[item.id];
      if (!meta || meta.count === 0) return null;
      const topTags = Object.entries(meta.tags)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([tag, votes]) => ({ tag, votes }));
      return {
        ...item,
        verifiedOrders: meta.count,
        topTags,
        priceBreakdown: computeAllInItemPrice(item.price),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.verifiedOrders - a.verifiedOrders);

  res.json({ picks });
});

// Phase 2: Menu Vote (weekly student voting for next week's slot menu)
router.get('/menu-votes', (req, res) => {
  const campus = store.getData().campus;
  const votedIds = campus.userVotes[req.guestId] || [];
  const totalVotes = MENU_VOTE_ITEMS.reduce((s, i) => s + (campus.menuVotes[i.id] || 0), 0);
  const items = MENU_VOTE_ITEMS.map((i) => {
    const votes = campus.menuVotes[i.id] || 0;
    return {
      ...i,
      votes,
      percent: totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0,
      hasVoted: votedIds.includes(i.id),
    };
  }).sort((a, b) => b.votes - a.votes);

  res.json({ totalVotes, items });
});

router.post('/menu-votes/:itemId', (req, res) => {
  const campus = store.getData().campus;
  const target = MENU_VOTE_ITEMS.find((i) => i.id === req.params.itemId);
  if (!target) return res.status(404).json({ error: 'Vote candidate not found.' });

  if (!campus.userVotes[req.guestId]) campus.userVotes[req.guestId] = [];
  const voted = campus.userVotes[req.guestId];
  const exists = voted.includes(target.id);

  if (exists) {
    campus.userVotes[req.guestId] = voted.filter((id) => id !== target.id);
    campus.menuVotes[target.id] = Math.max(0, (campus.menuVotes[target.id] || 1) - 1);
  } else {
    campus.userVotes[req.guestId] = [...voted, target.id];
    campus.menuVotes[target.id] = (campus.menuVotes[target.id] || 0) + 1;
  }

  store.persist();
  const totalVotes = MENU_VOTE_ITEMS.reduce((s, i) => s + (campus.menuVotes[i.id] || 0), 0);
  return res.json({
    totalVotes,
    items: MENU_VOTE_ITEMS.map((i) => {
      const votes = campus.menuVotes[i.id] || 0;
      return {
        ...i,
        votes,
        percent: totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0,
        hasVoted: campus.userVotes[req.guestId].includes(i.id),
      };
    }).sort((a, b) => b.votes - a.votes),
  });
});

// Phase 2: Closing-Time Specials (surplus only — pickup or inside an existing drop)
router.get('/closing-specials', (_req, res) => {
  res.json({
    rule: 'No solo delivery allowed (a ₹72 meal delivered alone loses ~₹45). Reserve for kitchen pickup or bundle inside an existing drop.',
    specials: CLOSING_SPECIALS,
  });
});

// Unit Economics + Batch Health + Pilot Targets Dashboard
router.get('/economics', (_req, res) => {
  const campus = store.getData().campus;
  const tableRows = [1, 2, 3, 5, 10].map((ordersPerTrip) => ({
    ordersPerTrip,
    ...calculateContributionModel({ ordersPerTrip }),
  }));

  const discountComparison = [
    { label: 'No discount (baseline at 5/trip)', ...calculateContributionModel({ ordersPerTrip: 5, discountType: 'none' }) },
    { label: '10% Restaurant-funded (at 10/trip)', ...calculateContributionModel({ ordersPerTrip: 10, discountType: 'restaurant_10' }) },
    { label: '15% Swiggy-funded — DO NOT DO (at 10/trip)', ...calculateContributionModel({ ordersPerTrip: 10, discountType: 'swiggy_15' }) },
  ];

  // Live batch tickets grouped by slot + hostel + restaurant
  const liveOrders = (campus.campusOrders || []).filter((o) => o.status !== 'CANCELLED');
  const batchMap = new Map();
  for (const sb of campus.seedBatches || []) {
    const k = `${sb.slotId}::${sb.hostelId}`;
    if (!batchMap.has(k)) {
      batchMap.set(k, {
        slotId: sb.slotId,
        slotLabel: SLOTS.find((s) => s.id === sb.slotId)?.label || sb.slotId,
        hostelName: HOSTELS.find((h) => h.id === sb.hostelId)?.name || sb.hostelId,
        orders: 0,
        restaurants: new Set(),
      });
    }
    const b = batchMap.get(k);
    b.orders += sb.orderCount;
    const partner = CAMPUS_PARTNERS.find((p) => p.id === sb.restaurantId);
    if (partner) b.restaurants.add(partner.name);
  }
  for (const o of liveOrders) {
    const k = `${o.slotId}::${o.hostel.id}`;
    if (!batchMap.has(k)) {
      batchMap.set(k, {
        slotId: o.slotId,
        slotLabel: o.slotLabel,
        hostelName: o.hostel.name,
        orders: 0,
        restaurants: new Set(),
      });
    }
    const b = batchMap.get(k);
    b.orders += 1;
    for (const r of o.restaurants || []) b.restaurants.add(r);
  }
  const activeBatches = Array.from(batchMap.values()).map((b) => ({
    ...b,
    restaurants: Array.from(b.restaurants),
    contributionPerOrder: calculateContributionModel({ ordersPerTrip: Math.max(1, b.orders) }).swiggyContribution,
    status: b.orders >= 5 ? 'LAUNCH_GATE_MET' : b.orders >= 3 ? 'BREAK_EVEN_MET' : 'BUILDING_BATCH',
  }));

  const missedCount = liveOrders.filter((o) => o.status === 'MISSED_PICKUP').length;
  const collectedCount = liveOrders.filter((o) => o.status === 'COLLECTED').length;

  res.json({
    assumptions: UNIT_ECONOMICS_ASSUMPTIONS,
    tableRows,
    discountComparison,
    activeBatches,
    liveMetrics: {
      totalLiveOrders: liveOrders.length,
      collectedCount,
      missedCount,
      openSupportTickets: (campus.supportTickets || []).filter((t) => t.status === 'OPEN').length,
    },
    pilotTargets: [
      { metric: 'Orders per trip', target: '5 or more', stopIf: 'Below 3 after week 4', status: 'Planning Gate' },
      { metric: 'On-time drops', target: '90% or more', stopIf: 'Below 80%', status: 'Pilot Target' },
      { metric: 'Students ordering again (14d)', target: '35% or more', stopIf: 'Below 20%', status: 'Pilot Target' },
      { metric: 'Contribution per order', target: 'Positive', stopIf: 'Negative after week 4', status: 'Launch Gate' },
      { metric: 'Refund or missing-item rate', target: 'Under 2%', stopIf: 'Above 5%', status: 'Pilot Target' },
      { metric: 'Restaurants wishing to continue', target: 'Most partners', stopIf: 'Half want to leave', status: 'Pilot Target' },
    ],
    cutFromMvp: [
      'Cancelled-order auctions',
      'Separate Dineout student discount (Swiggy Student Rewards already advertises 20% off bills above ₹799)',
      'Group discounts at 30, 60, and 100 orders (erases margin on small baskets)',
      'AI auto-joining pools or spending money without student tap',
      'Swiggy-funded 15% discounts on ₹120 meals (leaves only ~₹1 contribution at 10/trip)',
    ],
  });
});

// 6. Weekly & Monthly Meal Plans (Section 6.4)
function getTodayDayCode() {
  const idx = new Date().getDay();
  return ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][idx];
}

function decoratePlan(plan) {
  const skippedCount = (plan.skippedDates || []).length;
  const remainingMeals =
    plan.status === 'CANCELLED' ? 0 : Math.max(0, plan.totalMeals - skippedCount);
  const netPaid = Math.max(0, plan.totalPaid - (plan.refundedAmount || 0));
  return {
    ...plan,
    skippedCount,
    remainingMeals,
    netPaid,
    policy: MEAL_PLAN_POLICY,
  };
}

router.get('/plans', (req, res) => {
  const campus = store.getData().campus;
  const myPlans = (campus.mealPlans || [])
    .filter((p) => p.guestId === req.guestId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(decoratePlan);

  res.json({
    catalog: MEAL_PLAN_CATALOG,
    days: MEAL_PLAN_DAYS,
    hostels: HOSTELS,
    policy: MEAL_PLAN_POLICY,
    myPlans,
  });
});

const subscribePlanSchema = z.object({
  planId: z.string().min(1),
  cadence: z.enum(['WEEKLY', 'MONTHLY']),
  slotType: z.enum(['LUNCH', 'DINNER', 'BOTH']),
  days: z.array(z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])).min(1, 'Select at least one meal day.'),
  fulfillmentMethod: z.enum(['DROP', 'PICKUP']).default('DROP'),
  hostelId: z.string().min(1),
  paymentMethod: z.enum(['UPI', 'CARD', 'WALLET']).default('UPI'),
});

router.post('/plans/subscribe', (req, res, next) => {
  try {
    const parsed = subscribePlanSchema.parse(req.body);
    const catalogPlan = MEAL_PLAN_CATALOG.find((p) => p.id === parsed.planId);
    if (!catalogPlan) return res.status(404).json({ error: 'Meal plan not found.' });

    const hostel = HOSTELS.find((h) => h.id === parsed.hostelId);
    if (!hostel) return res.status(404).json({ error: 'Hostel gate not found.' });

    const uniqueDays = [...new Set(parsed.days)];
    const weeks = parsed.cadence === 'MONTHLY' ? 4 : 1;
    const slotsPerDay = parsed.slotType === 'BOTH' ? 2 : 1;
    const totalMeals = uniqueDays.length * slotsPerDay * weeks;

    const pricePerMeal = catalogPlan.pricing[parsed.slotType];
    const dropFeePerMeal = parsed.fulfillmentMethod === 'PICKUP' ? 0 : catalogPlan.dropFeePerMeal;
    const gstPerMeal = Math.round(pricePerMeal * 0.05);
    const allInPerMeal = pricePerMeal + dropFeePerMeal + gstPerMeal;

    const mealSubtotal = pricePerMeal * totalMeals;
    const totalDropFees = dropFeePerMeal * totalMeals;
    const totalGst = gstPerMeal * totalMeals;
    const totalPaid = mealSubtotal + totalDropFees + totalGst;

    const campus = store.getData().campus;
    if (!Array.isArray(campus.mealPlans)) campus.mealPlans = [];

    const subscription = {
      id: `PLAN-${crypto.randomInt(100000, 999999)}`,
      guestId: req.guestId,
      planId: catalogPlan.id,
      partnerId: catalogPlan.partnerId,
      restaurantName: catalogPlan.restaurantName,
      planName: catalogPlan.name,
      cadence: parsed.cadence,
      weeks,
      slotType: parsed.slotType,
      days: uniqueDays,
      fulfillmentMethod: parsed.fulfillmentMethod,
      hostel: { id: hostel.id, name: hostel.name, cluster: hostel.cluster },
      rotation: catalogPlan.rotation,
      pricePerMeal,
      dropFeePerMeal,
      gstPerMeal,
      allInPerMeal,
      totalMeals,
      mealSubtotal,
      totalDropFees,
      totalGst,
      totalPaid,
      refundedAmount: 0,
      skippedDates: [],
      status: 'ACTIVE',
      paymentMethod: parsed.paymentMethod,
      paymentStatus: 'DEMO_PREPAID',
      createdAt: new Date().toISOString(),
    };

    campus.mealPlans.unshift(subscription);
    store.persist();
    return res.status(201).json({ plan: decoratePlan(subscription) });
  } catch (err) {
    return next(err);
  }
});

router.post('/plans/:id/pause', (req, res) => {
  const campus = store.getData().campus;
  const plan = (campus.mealPlans || []).find(
    (p) => p.id === req.params.id && p.guestId === req.guestId
  );
  if (!plan) return res.status(404).json({ error: 'Meal plan not found.' });
  if (plan.status === 'CANCELLED') {
    return res.status(400).json({ error: 'Cancelled plans cannot be paused or resumed.' });
  }
  plan.status = plan.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
  plan.updatedAt = new Date().toISOString();
  store.persist();
  return res.json({ plan: decoratePlan(plan) });
});

const skipPlanSchema = z.object({
  day: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']),
  slot: z.enum(['LUNCH', 'DINNER']),
  simulatePastCutoff: z.boolean().optional().default(false),
});

router.post('/plans/:id/skip', (req, res, next) => {
  try {
    const parsed = skipPlanSchema.parse(req.body);
    const campus = store.getData().campus;
    const plan = (campus.mealPlans || []).find(
      (p) => p.id === req.params.id && p.guestId === req.guestId
    );
    if (!plan) return res.status(404).json({ error: 'Meal plan not found.' });
    if (plan.status !== 'ACTIVE') {
      return res.status(400).json({ error: 'Only active meal plans can skip a day.' });
    }
    if (!plan.days.includes(parsed.day)) {
      return res.status(400).json({ error: `${parsed.day} is not an active meal day on this plan.` });
    }
    if (plan.slotType !== 'BOTH' && plan.slotType !== parsed.slot) {
      return res.status(400).json({ error: `This plan does not include ${parsed.slot.toLowerCase()} meals.` });
    }

    if (parsed.simulatePastCutoff) {
      const cutoff = parsed.slot === 'LUNCH' ? MEAL_PLAN_POLICY.lunchCutoff : MEAL_PLAN_POLICY.dinnerCutoff;
      return res.status(400).json({
        code: 'CUTOFF_PASSED',
        error: `Skip window closed. ${parsed.slot === 'LUNCH' ? 'Lunch' : 'Dinner'} cut-off is ${cutoff} — portion is already committed to the kitchen.`,
      });
    }

    const skipKey = `${parsed.day}::${parsed.slot}`;
    if ((plan.skippedDates || []).some((s) => `${s.day}::${s.slot}` === skipKey)) {
      return res.status(409).json({ error: `${parsed.day} ${parsed.slot} is already skipped.` });
    }

    const refundAmount = plan.allInPerMeal;
    plan.skippedDates.push({
      day: parsed.day,
      slot: parsed.slot,
      refundAmount,
      dish: plan.rotation?.[parsed.day]?.[parsed.slot] || 'Scheduled meal',
      skippedAt: new Date().toISOString(),
    });
    plan.refundedAmount = Math.min(plan.totalPaid, (plan.refundedAmount || 0) + refundAmount);
    store.persist();
    return res.json({ plan: decoratePlan(plan), refundAmount });
  } catch (err) {
    return next(err);
  }
});

router.post('/plans/:id/cancel', (req, res) => {
  const campus = store.getData().campus;
  const plan = (campus.mealPlans || []).find(
    (p) => p.id === req.params.id && p.guestId === req.guestId
  );
  if (!plan) return res.status(404).json({ error: 'Meal plan not found.' });
  if (plan.status === 'CANCELLED') {
    return res.status(400).json({ error: 'This meal plan is already cancelled.' });
  }

  const remaining = Math.max(0, plan.totalMeals - (plan.skippedDates || []).length);
  const cancelRefund = remaining * plan.allInPerMeal;
  plan.status = 'CANCELLED';
  plan.refundedAmount = Math.min(plan.totalPaid, (plan.refundedAmount || 0) + cancelRefund);
  plan.cancelledAt = new Date().toISOString();
  plan.cancelRefund = cancelRefund;
  store.persist();
  return res.json({ plan: decoratePlan(plan), cancelRefund });
});

// 7. Provider Consolidated Forecast (Sections 6.3 & 6.4)
router.get('/forecast', (req, res) => {
  const campus = store.getData().campus;
  const rawDay = String(req.query.day || getTodayDayCode()).toUpperCase();
  const selectedDay = MEAL_PLAN_DAYS.includes(rawDay) ? rawDay : getTodayDayCode();

  const partnerMap = new Map();
  for (const partner of CAMPUS_PARTNERS) {
    partnerMap.set(partner.id, {
      partnerId: partner.id,
      restaurantName: partner.name,
      cuisine: partner.cuisine,
      onTimeRate: partner.onTimeRate,
      prepLeadMins: partner.prepLeadMins,
      slots: {
        'lunch-1230': {
          slotId: 'lunch-1230',
          label: 'Lunch Drop · 12:30 PM',
          cutoffTime: '11:30 AM',
          safePrepWindow: '11:45 AM – 12:10 PM',
          dropTime: '12:30 PM',
          oneOffDropOrders: 0,
          committedPlanPortions: 0,
          dropPortions: 0,
          pickupPortions: 0,
          totalPortions: 0,
          dishes: {},
          hostels: {},
        },
        'dinner-2030': {
          slotId: 'dinner-2030',
          label: 'Dinner Drop · 8:30 PM',
          cutoffTime: '7:30 PM',
          safePrepWindow: '7:45 PM – 8:10 PM',
          dropTime: '8:30 PM',
          oneOffDropOrders: 0,
          committedPlanPortions: 0,
          dropPortions: 0,
          pickupPortions: 0,
          totalPortions: 0,
          dishes: {},
          hostels: {},
        },
      },
    });
  }

  const addDish = (bucket, dishName, qty) => {
    if (!dishName || qty <= 0) return;
    bucket.dishes[dishName] = (bucket.dishes[dishName] || 0) + qty;
  };
  const addHostel = (bucket, hostelName, qty) => {
    if (!hostelName || qty <= 0) return;
    bucket.hostels[hostelName] = (bucket.hostels[hostelName] || 0) + qty;
  };

  for (const sb of campus.seedBatches || []) {
    const p = partnerMap.get(sb.restaurantId);
    if (!p || !p.slots[sb.slotId]) continue;
    const b = p.slots[sb.slotId];
    const hName = HOSTELS.find((h) => h.id === sb.hostelId)?.name || sb.hostelId;
    b.oneOffDropOrders += sb.orderCount;
    b.dropPortions += sb.orderCount;
    b.totalPortions += sb.orderCount;
    addHostel(b, hName, sb.orderCount);
    const catalogItem = CAMPUS_PARTNERS.find((cp) => cp.id === sb.restaurantId)?.items?.[0];
    addDish(b, catalogItem?.name || 'Batch slot meal', sb.orderCount);
  }

  for (const sp of campus.seedPlanCommitments || []) {
    const p = partnerMap.get(sp.partnerId);
    if (!p || !p.slots[sp.slotId]) continue;
    const b = p.slots[sp.slotId];
    const hName = HOSTELS.find((h) => h.id === sp.hostelId)?.name || sp.hostelId;
    const planDef = MEAL_PLAN_CATALOG.find((mp) => mp.partnerId === sp.partnerId);
    const slotKey = sp.slotId === 'lunch-1230' ? 'LUNCH' : 'DINNER';
    const dishName = planDef?.rotation?.[selectedDay]?.[slotKey] || 'Rotation Meal';
    const pickupCount = sp.pickupPortions || 0;
    const dropCount = Math.max(0, sp.portions - pickupCount);
    b.committedPlanPortions += sp.portions;
    b.dropPortions += dropCount;
    b.pickupPortions += pickupCount;
    b.totalPortions += sp.portions;
    addDish(b, dishName, sp.portions);
    if (dropCount > 0) addHostel(b, hName, dropCount);
  }

  for (const o of campus.campusOrders || []) {
    if (['CANCELLED', 'MISSED_PICKUP'].includes(o.status)) continue;
    for (const item of o.items || []) {
      const p = partnerMap.get(item.partnerId);
      if (!p || !p.slots[o.slotId]) continue;
      const b = p.slots[o.slotId];
      const qty = item.quantity || 1;
      b.oneOffDropOrders += qty;
      if (o.fulfillmentMethod === 'PICKUP') {
        b.pickupPortions += qty;
      } else {
        b.dropPortions += qty;
        addHostel(b, o.hostel?.name || 'Hostel Gate', qty);
      }
      b.totalPortions += qty;
      addDish(b, item.name, qty);
    }
  }

  let pausedPlansExcluded = 0;
  let skippedMealsExcluded = 0;
  for (const plan of campus.mealPlans || []) {
    if (plan.status === 'CANCELLED') continue;
    if (plan.status === 'PAUSED') {
      pausedPlansExcluded += 1;
      continue;
    }
    if (!plan.days.includes(selectedDay)) continue;

    const p = partnerMap.get(plan.partnerId);
    if (!p) continue;
    const targetSlots = plan.slotType === 'BOTH' ? ['LUNCH', 'DINNER'] : [plan.slotType];

    for (const sk of targetSlots) {
      const isSkipped = (plan.skippedDates || []).some(
        (s) => s.day === selectedDay && s.slot === sk
      );
      if (isSkipped) {
        skippedMealsExcluded += 1;
        continue;
      }
      const slotId = sk === 'LUNCH' ? 'lunch-1230' : 'dinner-2030';
      const b = p.slots[slotId];
      const dishName = plan.rotation?.[selectedDay]?.[sk] || 'Rotation Meal';
      b.committedPlanPortions += 1;
      if (plan.fulfillmentMethod === 'PICKUP') {
        b.pickupPortions += 1;
      } else {
        b.dropPortions += 1;
        addHostel(b, plan.hostel?.name || 'Hostel Gate', 1);
      }
      b.totalPortions += 1;
      addDish(b, dishName, 1);
    }
  }

  const providers = Array.from(partnerMap.values()).map((prov) => {
    const slotList = Object.values(prov.slots).map((s) => ({
      ...s,
      dishes: Object.entries(s.dishes)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      hostels: Object.entries(s.hostels)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    }));
    return {
      partnerId: prov.partnerId,
      restaurantName: prov.restaurantName,
      cuisine: prov.cuisine,
      onTimeRate: prov.onTimeRate,
      prepLeadMins: prov.prepLeadMins,
      totalDayPortions: slotList.reduce((acc, s) => acc + s.totalPortions, 0),
      slots: slotList,
    };
  });

  const totals = providers.reduce(
    (acc, prov) => {
      for (const s of prov.slots) {
        acc.totalPortions += s.totalPortions;
        acc.oneOffDropOrders += s.oneOffDropOrders;
        acc.committedPlanPortions += s.committedPlanPortions;
        acc.dropPortions += s.dropPortions;
        acc.pickupPortions += s.pickupPortions;
      }
      return acc;
    },
    {
      totalPortions: 0,
      oneOffDropOrders: 0,
      committedPlanPortions: 0,
      dropPortions: 0,
      pickupPortions: 0,
    }
  );

  res.json({
    selectedDay,
    days: MEAL_PLAN_DAYS,
    policy: MEAL_PLAN_POLICY,
    totals: {
      ...totals,
      pausedPlansExcluded,
      skippedMealsExcluded,
    },
    providers,
    disclaimer:
      'Scheduled demand consolidates individual one-off drop orders + active committed meal-plan portions per provider and window. Pilot seed commitments included alongside live guest orders.',
  });
});

// Privacy control from Page 8 risk table ("Collect little, ask consent, allow deletion")
router.delete('/privacy/data', (req, res) => {
  const campus = store.getData().campus;
  delete campus.students[req.guestId];
  delete campus.userVotes[req.guestId];
  if (campus.weeklyBudgets) delete campus.weeklyBudgets[req.guestId];
  if (campus.budgetBuddyStats?.byGuest) delete campus.budgetBuddyStats.byGuest[req.guestId];
  for (const key of Object.keys(campus.slotCarts)) {
    if (key.startsWith(`${req.guestId}::`)) delete campus.slotCarts[key];
  }
  campus.campusOrders = (campus.campusOrders || []).filter((o) => o.guestId !== req.guestId);
  campus.mealPlans = (campus.mealPlans || []).filter((p) => p.guestId !== req.guestId);
  store.persist();
  res.json({ deleted: true });
});

module.exports = router;
