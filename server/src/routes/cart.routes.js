const express = require('express');
const { z } = require('zod');
const store = require('../db/store');
const { requireAuth } = require('../middleware/auth');
const { calculateBill } = require('../utils/billing');

const router = express.Router();
router.use(requireAuth);

const addItemSchema = z.object({
  restaurantId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional().default(1),
  replaceCart: z.boolean().optional().default(false),
});

const updateQtySchema = z.object({
  quantity: z.number().int().min(0).max(20),
});

const couponSchema = z.object({
  code: z.string().trim().min(1, 'Please enter a coupon code.').max(30),
});

function getUserCart(userId) {
  const data = store.getData();
  if (!data.carts[userId]) {
    data.carts[userId] = { restaurantId: null, items: [], couponCode: null };
  }
  return data.carts[userId];
}

function serializeCart(userId) {
  const data = store.getData();
  const cart = getUserCart(userId);
  const restaurant = cart.restaurantId
    ? data.restaurants.find((r) => r.id === cart.restaurantId)
    : null;

  const bill = calculateBill(cart.items, data.coupons, cart.couponCode);

  if (cart.couponCode && !bill.appliedCoupon && cart.items.length > 0) {
    // Keep couponCode cleared if cart no longer qualifies so UI stays accurate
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
        }
      : null,
    items: cart.items,
    bill,
  };
}

router.get('/', (req, res) => {
  res.json(serializeCart(req.user.id));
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

    const cart = getUserCart(req.user.id);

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
    return res.status(200).json(serializeCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

router.patch('/items/:itemId', (req, res, next) => {
  try {
    const parsed = updateQtySchema.parse(req.body);
    const cart = getUserCart(req.user.id);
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
    return res.json(serializeCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

router.delete('/items/:itemId', (req, res) => {
  const cart = getUserCart(req.user.id);
  cart.items = cart.items.filter((i) => i.itemId !== req.params.itemId);
  if (cart.items.length === 0) {
    cart.restaurantId = null;
    cart.couponCode = null;
  }
  store.persist();
  res.json(serializeCart(req.user.id));
});

router.delete('/', (req, res) => {
  const data = store.getData();
  data.carts[req.user.id] = { restaurantId: null, items: [], couponCode: null };
  store.persist();
  res.json(serializeCart(req.user.id));
});

router.post('/coupon', (req, res, next) => {
  try {
    const parsed = couponSchema.parse(req.body);
    const data = store.getData();
    const cart = getUserCart(req.user.id);

    if (cart.items.length === 0) {
      return res.status(400).json({ error: 'Add items to your cart before applying a coupon.' });
    }

    const code = parsed.code.toUpperCase();
    const preview = calculateBill(cart.items, data.coupons, code);
    if (!preview.appliedCoupon) {
      return res.status(400).json({ error: preview.couponMessage || 'Invalid coupon code.' });
    }

    cart.couponCode = code;
    store.persist();
    return res.json(serializeCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

router.delete('/coupon', (req, res) => {
  const cart = getUserCart(req.user.id);
  cart.couponCode = null;
  store.persist();
  res.json(serializeCart(req.user.id));
});

module.exports = router;
