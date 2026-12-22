const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const store = require('../db/store');
const { requireAuth } = require('../middleware/auth');
const { calculateBill } = require('../utils/billing');
const { computeLiveOrder } = require('../utils/orderStatus');

const router = express.Router();
router.use(requireAuth);

const placeOrderSchema = z.object({
  addressId: z.string().min(1, 'Please select a delivery address.'),
  paymentMethod: z.enum(['UPI', 'CARD', 'WALLET', 'COD']),
  instructions: z.string().trim().max(240).optional().default(''),
});

const DELIVERY_PARTNERS = [
  { name: 'Rohan Verma', rating: 4.9, vehicle: 'KA 01 EV 4821' },
  { name: 'Karan Mehta', rating: 4.8, vehicle: 'MH 02 DL 9310' },
  { name: 'Vikram Singh', rating: 4.9, vehicle: 'DL 04 CS 2205' },
  { name: 'Siddharth Nair', rating: 4.7, vehicle: 'TS 09 AB 6174' },
];

router.get('/', (req, res) => {
  const orders = store
    .getData()
    .orders.filter((o) => o.userId === req.user.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(computeLiveOrder);
  res.json({ orders });
});

router.get('/:id', (req, res) => {
  const order = store
    .getData()
    .orders.find((o) => o.id === req.params.id && o.userId === req.user.id);
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  return res.json({ order: computeLiveOrder(order) });
});

router.post('/', (req, res, next) => {
  try {
    const parsed = placeOrderSchema.parse(req.body);
    const data = store.getData();

    const cart = data.carts[req.user.id];
    if (!cart || !cart.items || cart.items.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty.' });
    }

    const address = data.addresses.find(
      (a) => a.id === parsed.addressId && a.userId === req.user.id
    );
    if (!address) {
      return res.status(404).json({ error: 'Selected delivery address was not found.' });
    }

    const restaurant = data.restaurants.find((r) => r.id === cart.restaurantId);
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant is no longer available.' });
    }

    const bill = calculateBill(cart.items, data.coupons, cart.couponCode);
    const partner = DELIVERY_PARTNERS[Math.floor(Math.random() * DELIVERY_PARTNERS.length)];
    const orderNumber = `AKK-${crypto.randomInt(100000, 999999)}`;

    const order = {
      id: orderNumber,
      userId: req.user.id,
      status: 'PLACED',
      restaurant: {
        id: restaurant.id,
        slug: restaurant.slug,
        name: restaurant.name,
        area: restaurant.area,
        city: restaurant.city,
        image: restaurant.image,
      },
      items: cart.items.map((item) => ({ ...item })),
      bill,
      address: {
        label: address.label,
        flatNo: address.flatNo,
        street: address.street,
        landmark: address.landmark,
        city: address.city,
        pincode: address.pincode,
      },
      paymentMethod: parsed.paymentMethod,
      paymentStatus: parsed.paymentMethod === 'COD' ? 'PENDING_ON_DELIVERY' : 'DEMO_PAID',
      instructions: parsed.instructions,
      estimatedMinutes: restaurant.deliveryTime + 5,
      deliveryPartner: partner,
      createdAt: new Date().toISOString(),
    };

    data.orders.unshift(order);
    data.carts[req.user.id] = { restaurantId: null, items: [], couponCode: null };
    store.persist();

    return res.status(201).json({ order: computeLiveOrder(order) });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/cancel', (req, res) => {
  const data = store.getData();
  const order = data.orders.find(
    (o) => o.id === req.params.id && o.userId === req.user.id
  );
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  const live = computeLiveOrder(order);
  if (!live.canCancel) {
    return res
      .status(400)
      .json({ error: 'This order can no longer be cancelled once preparation starts.' });
  }
  order.status = 'CANCELLED';
  order.cancelledAt = new Date().toISOString();
  store.persist();
  return res.json({ order: computeLiveOrder(order) });
});

router.post('/:id/reorder', (req, res) => {
  const data = store.getData();
  const order = data.orders.find(
    (o) => o.id === req.params.id && o.userId === req.user.id
  );
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  const restaurant = data.restaurants.find((r) => r.id === order.restaurant.id);
  if (!restaurant) {
    return res.status(404).json({ error: 'Restaurant is no longer available.' });
  }

  const freshItems = order.items
    .map((old) => {
      const liveItem = restaurant.menu.find((m) => m.id === old.itemId);
      if (!liveItem) return null;
      return {
        itemId: liveItem.id,
        name: liveItem.name,
        price: liveItem.price,
        veg: liveItem.veg,
        image: liveItem.image,
        quantity: old.quantity,
      };
    })
    .filter(Boolean);

  if (freshItems.length === 0) {
    return res.status(400).json({ error: 'None of the items from this order are currently available.' });
  }

  data.carts[req.user.id] = {
    restaurantId: restaurant.id,
    items: freshItems,
    couponCode: null,
  };
  store.persist();

  const bill = calculateBill(freshItems, data.coupons, null);
  return res.json({
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      area: restaurant.area,
      city: restaurant.city,
      image: restaurant.image,
      deliveryTime: restaurant.deliveryTime,
    },
    items: freshItems,
    bill,
  });
});

module.exports = router;
