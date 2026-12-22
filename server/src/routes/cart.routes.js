const express = require('express');
const { z } = require('zod');
const store = require('../db/store');
const { calculateBill } = require('../utils/billing');
const {
  buildRegularPricingContext,
  normalizeFulfillment,
  diffTotals,
  parseMaxTotal,
} = require('../utils/pricingContext');

const router = express.Router();

const addItemSchema = z.object({
  restaurantId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional().default(1),
  replaceCart: z.boolean().optional().default(false),
  fulfillmentMethod: z.enum(['DELIVERY', 'PICKUP', 'DROP']).optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
});

const updateQtySchema = z.object({
  quantity: z.number().int().min(0).max(20),
});

const couponSchema = z.object({
  code: z.string().trim().min(1, 'Please enter a coupon code.').max(30),
});

const contextSchema = z.object({
  fulfillmentMethod: z.enum(['DELIVERY', 'PICKUP', 'DROP']).optional(),
  addressId: z.string().nullable().optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
  maxAllIn: z.number().positive().nullable().optional(),
});

function getGuestCart(guestId) {
  const data = store.getData();
  if (!data.carts[guestId]) {
    data.carts[guestId] = {
      restaurantId: null,
      items: [],
      couponCode: null,
      fulfillmentMethod: 'DELIVERY',
      addressId: null,
      timeTier: 'auto',
      demandTier: 'auto',
    };
  }
  const cart = data.carts[guestId];
  if (!cart.fulfillmentMethod) cart.fulfillmentMethod = 'DELIVERY';
  if (!cart.timeTier) cart.timeTier = 'auto';
  if (!cart.demandTier) cart.demandTier = 'auto';
  return cart;
}

function getCartPricingContext(guestId, cart, overrides = {}) {
  const data = store.getData();
  const restaurant = cart.restaurantId
    ? data.restaurants.find((r) => r.id === cart.restaurantId) || null
    : null;
  const effectiveAddressId =
    overrides.addressId !== undefined ? overrides.addressId : cart.addressId;
  const address = effectiveAddressId
    ? data.addresses.find((a) => a.id === effectiveAddressId && a.guestId === guestId) || null
    : null;

  return {
    restaurant,
    address,
    pricingContext: buildRegularPricingContext({
      fulfillmentMethod: normalizeFulfillment(
        overrides.fulfillmentMethod || cart.fulfillmentMethod,
        'regular'
      ),
      address,
      restaurant,
      timeTier: overrides.timeTier || cart.timeTier || 'auto',
      demandTier: overrides.demandTier || cart.demandTier || 'auto',
    }),
  };
}

function serializeCart(guestId, queryOverrides = {}) {
  const data = store.getData();
  const cart = getGuestCart(guestId);
  const { restaurant, pricingContext } = getCartPricingContext(guestId, cart, queryOverrides);
  const bill = calculateBill(cart.items, data.coupons, cart.couponCode, pricingContext);

  if (cart.couponCode && !bill.appliedCoupon && cart.items.length > 0) {
    cart.couponCode = null;
    store.persist();
  }

  return {
    restaurant: restaurant
      ? {
          id: restaurant.id,
          slug: restaurant.slug,
          name: restaurant.name,
          area: restaurant.area,
          city: restaurant.city,
          image: restaurant.image,
          deliveryTime: restaurant.deliveryTime,
          rating: restaurant.rating,
        }
      : null,
    items: cart.items,
    context: {
      fulfillmentMethod: cart.fulfillmentMethod || 'DELIVERY',
      addressId: cart.addressId || null,
      timeTier: cart.timeTier || 'auto',
      demandTier: cart.demandTier || 'auto',
    },
    bill,
  };
}

router.get('/', (req, res) => {
  const overrides = {};
  if (req.query.fulfillment) overrides.fulfillmentMethod = req.query.fulfillment;
  if (req.query.addressId !== undefined) overrides.addressId = req.query.addressId || null;
  if (req.query.timeTier) overrides.timeTier = req.query.timeTier;
  if (req.query.demandTier) overrides.demandTier = req.query.demandTier;
  res.json(serializeCart(req.guestId, overrides));
});

router.patch('/context', (req, res, next) => {
  try {
    const parsed = contextSchema.parse(req.body);
    const data = store.getData();
    const cart = getGuestCart(req.guestId);

    // Compute previous total BEFORE applying changes so we can return an honest diff
    const prevCtx = getCartPricingContext(req.guestId, cart).pricingContext;
    const prevBill = calculateBill(cart.items, data.coupons, cart.couponCode, prevCtx);

    if (parsed.fulfillmentMethod !== undefined) {
      cart.fulfillmentMethod = parsed.fulfillmentMethod;
    }
    if (parsed.addressId !== undefined) {
      cart.addressId = parsed.addressId;
    }
    if (parsed.timeTier !== undefined) {
      cart.timeTier = parsed.timeTier;
    }
    if (parsed.demandTier !== undefined) {
      cart.demandTier = parsed.demandTier;
    }

    store.persist();
    const serialized = serializeCart(req.guestId);
    const maxTotal = parseMaxTotal(parsed.maxAllIn);
    const priceChange =
      cart.items.length > 0 ? diffTotals(prevBill.toPay, serialized.bill, maxTotal) : null;

    return res.json({
      ...serialized,
      priceChange,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/items', (req, res, next) => {
  try {
    const parsed = addItemSchema.parse(req.body);
    const data = store.getData();

    const restaurant = data.restaurants.find((r) => r.id === parsed.restaurantId);
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant not found.' });
    }
    const menuItem = restaurant.menu.find((m) => m.id === parsed.itemId);
    if (!menuItem) {
      return res.status(404).json({ error: 'Dish not found in this restaurant menu.' });
    }

    const cart = getGuestCart(req.guestId);

    if (cart.restaurantId && cart.restaurantId !== restaurant.id && cart.items.length > 0) {
      if (!parsed.replaceCart) {
        const currentRest = data.restaurants.find((r) => r.id === cart.restaurantId);
        return res.status(409).json({
          code: 'DIFFERENT_RESTAURANT',
          error: `Your cart contains items from ${currentRest?.name || 'another restaurant'}. Replace cart to add items from ${restaurant.name}?`,
          currentRestaurantName: currentRest?.name || 'another restaurant',
          newRestaurantName: restaurant.name,
        });
      }
      cart.items = [];
      cart.couponCode = null;
    }

    if (parsed.fulfillmentMethod) cart.fulfillmentMethod = parsed.fulfillmentMethod;
    if (parsed.timeTier) cart.timeTier = parsed.timeTier;
    if (parsed.demandTier) cart.demandTier = parsed.demandTier;

    cart.restaurantId = restaurant.id;
    const existing = cart.items.find((i) => i.itemId === menuItem.id);
    if (existing) {
      existing.quantity = Math.min(20, existing.quantity + parsed.quantity);
    } else {
      cart.items.push({
        itemId: menuItem.id,
        name: menuItem.name,
        price: menuItem.price,
        veg: menuItem.veg,
        image: menuItem.image,
        quantity: parsed.quantity,
      });
    }

    store.persist();
    return res.status(200).json(serializeCart(req.guestId));
  } catch (err) {
    return next(err);
  }
});

router.patch('/items/:itemId', (req, res, next) => {
  try {
    const parsed = updateQtySchema.parse(req.body);
    const cart = getGuestCart(req.guestId);
    const idx = cart.items.findIndex((i) => i.itemId === req.params.itemId);

    if (idx === -1) {
      return res.status(404).json({ error: 'Item not found in cart.' });
    }

    if (parsed.quantity <= 0) {
      cart.items.splice(idx, 1);
    } else {
      cart.items[idx].quantity = parsed.quantity;
    }

    if (cart.items.length === 0) {
      cart.restaurantId = null;
      cart.couponCode = null;
    }

    store.persist();
    return res.json(serializeCart(req.guestId));
  } catch (err) {
    return next(err);
  }
});

router.delete('/items/:itemId', (req, res) => {
  const cart = getGuestCart(req.guestId);
  cart.items = cart.items.filter((i) => i.itemId !== req.params.itemId);
  if (cart.items.length === 0) {
    cart.restaurantId = null;
    cart.couponCode = null;
  }
  store.persist();
  res.json(serializeCart(req.guestId));
});

router.delete('/', (req, res) => {
  const data = store.getData();
  const prev = getGuestCart(req.guestId);
  data.carts[req.guestId] = {
    restaurantId: null,
    items: [],
    couponCode: null,
    fulfillmentMethod: prev.fulfillmentMethod || 'DELIVERY',
    addressId: prev.addressId || null,
    timeTier: prev.timeTier || 'auto',
    demandTier: prev.demandTier || 'auto',
  };
  store.persist();
  res.json(serializeCart(req.guestId));
});

router.post('/coupon', (req, res, next) => {
  try {
    const parsed = couponSchema.parse(req.body);
    const data = store.getData();
    const cart = getGuestCart(req.guestId);

    if (cart.items.length === 0) {
      return res.status(400).json({ error: 'Add items to your cart before applying a coupon.' });
    }

    const code = parsed.code.toUpperCase();
    const { pricingContext } = getCartPricingContext(req.guestId, cart);
    const preview = calculateBill(cart.items, data.coupons, code, pricingContext);
    if (!preview.appliedCoupon) {
      return res.status(400).json({ error: preview.couponMessage || 'Invalid coupon code.' });
    }

    cart.couponCode = code;
    store.persist();
    return res.json(serializeCart(req.guestId));
  } catch (err) {
    return next(err);
  }
});

router.delete('/coupon', (req, res) => {
  const cart = getGuestCart(req.guestId);
  cart.couponCode = null;
  store.persist();
  res.json(serializeCart(req.guestId));
});

module.exports = router;
