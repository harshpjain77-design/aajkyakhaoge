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
  getAllCampusItems,
} = require('../data/campusSeed');
const {
  computeAllInItemPrice,
  calculateSlotBill,
  calculateContributionModel,
} = require('../utils/campusBilling');
const { recommendBudgetMeals } = require('../utils/budgetBuddy');
const { buildBatchPlan, HOSTEL_DROP_MITIGATIONS } = require('../utils/batchPlanner');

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
    campus.slotCarts[key] = { slotId, hostelId: HOSTELS[0].id, items: [] };
  }
  return campus.slotCarts[key];
}

function serializeSlotCart(guestId, slotId) {
  const slot = getSlotById(slotId) || getSlotStatus(SLOTS[1]);
  const cart = getSlotCart(guestId, slot.id);
  const hostel = HOSTELS.find((h) => h.id === cart.hostelId) || HOSTELS[0];
  const bill = calculateSlotBill(cart.items, slot);
  return {
    slotId: slot.id,
    slotLabel: slot.label,
    cutoffTime: slot.cutoffTime,
    dropTime: slot.dropTime,
    hostel,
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

// 1. Overview (slots, hostels, menus, student verification status, live counts, cluster density)
router.get('/overview', (req, res) => {
  const campus = store.getData().campus;
  const student = campus.students[req.guestId] || { verified: false, hostelId: HOSTELS[0].id };
  const slots = SLOTS.map(getSlotStatus);
  const allItems = getAllCampusItems();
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

  const partners = CAMPUS_PARTNERS.map((partner) => ({
    ...partner,
    alreadyInSlotIds: SLOTS.filter((s) => hotKitchensBySlot[s.id].includes(partner.id)).map((s) => s.id),
    items: partner.items.map((item) => {
      const remainingStock =
        campus.stockOverrides[item.id] !== undefined ? campus.stockOverrides[item.id] : item.stock;
      const ratingMeta = campus.itemRatings[item.id] || { count: 0, tags: {} };
      const topTags = Object.entries(ratingMeta.tags)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([tag]) => tag);
      return {
        ...item,
        partnerId: partner.id,
        restaurantName: partner.name,
        onTimeRate: partner.onTimeRate,
        thermalClass: item.thermalClass || 'INSULATED_HOT',
        remainingStock,
        priceBreakdown: computeAllInItemPrice(item.price),
        verifiedOrdersCount: ratingMeta.count,
        topTags,
      };
    }),
  }));

  res.json({
    student,
    hostels: HOSTELS,
    slots,
    partners,
    quickRatingTags: QUICK_RATING_TAGS,
    totalMenuItems: allItems.length,
    clusterSummary: batchPlan.slotClusterSummary,
    carts: {
      'lunch-1230': serializeSlotCart(req.guestId, 'lunch-1230'),
      'dinner-2030': serializeSlotCart(req.guestId, 'dinner-2030'),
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
});

router.post('/budget-buddy', (req, res, next) => {
  try {
    const parsed = buddySchema.parse(req.body);
    const slot = getSlotById(parsed.slotId) || getSlotStatus(SLOTS[1]);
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

const addSlotItemSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  hostelId: z.string().optional(),
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(10).optional().default(1),
  source: z.string().optional(),
});

router.post('/cart/items', (req, res, next) => {
  try {
    const parsed = addSlotItemSchema.parse(req.body);
    const slot = getSlotById(parsed.slotId);
    if (!slot || !slot.isOpen) {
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

    const cart = getSlotCart(req.guestId, slot.id);
    if (parsed.hostelId && HOSTELS.some((h) => h.id === parsed.hostelId)) {
      cart.hostelId = parsed.hostelId;
    }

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
  campus.slotCarts[getCartKey(req.guestId, slotId)] = { slotId, hostelId: HOSTELS[0].id, items: [] };
  store.persist();
  res.json(serializeSlotCart(req.guestId, slotId));
});

// 5. Place Campus Drop order (generates sealed bag code + decrements slot stock)
const placeDropOrderSchema = z.object({
  slotId: z.enum(['lunch-1230', 'dinner-2030']),
  hostelId: z.string().min(1),
  paymentMethod: z.enum(['UPI', 'CARD', 'WALLET']).default('UPI'),
  includeClosingSpecialId: z.string().optional(),
});

router.post('/orders', (req, res, next) => {
  try {
    const parsed = placeDropOrderSchema.parse(req.body);
    const campus = store.getData().campus;
    const slot = getSlotById(parsed.slotId);
    if (!slot || !slot.isOpen) {
      return res.status(400).json({ error: 'This drop slot is locked or full.' });
    }
    const hostel = HOSTELS.find((h) => h.id === parsed.hostelId);
    if (!hostel) {
      return res.status(404).json({ error: 'Hostel gate not found.' });
    }

    const cart = getSlotCart(req.guestId, slot.id);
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

    const bill = calculateSlotBill(orderItems, slot);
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
      rider: { name: 'Arjun Nair', vehicle: 'KA 01 EV 7742', gatePoint: hostel.dropRack || hostel.name },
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
    campus.slotCarts[getCartKey(req.guestId, slot.id)] = { slotId: slot.id, hostelId: hostel.id, items: [] };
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
  store.persist();
  res.json({ deleted: true });
});

module.exports = router;
