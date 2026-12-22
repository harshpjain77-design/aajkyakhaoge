const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const store = require('../db/store');
const { calculateBill } = require('../utils/billing');
const { computeLiveOrder } = require('../utils/orderStatus');
const {
  buildRegularPricingContext,
  normalizeFulfillment,
  diffTotals,
  parseMaxTotal,
} = require('../utils/pricingContext');

const router = express.Router();

const placeOrderSchema = z.object({
  addressId: z.string().optional().nullable(),
  fulfillmentMethod: z.enum(['DELIVERY', 'PICKUP', 'DROP']).optional(),
  timeTier: z.enum(['auto', 'off_peak', 'peak', 'late_night']).optional(),
  demandTier: z.enum(['auto', 'normal', 'high', 'surge']).optional(),
  expectedToPay: z.number().optional(),
  priceChangeConfirmed: z.boolean().optional().default(false),
  maxAllIn: z.number().positive().nullable().optional(),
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
    .orders.filter((o) => o.guestId === req.guestId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(computeLiveOrder);
  res.json({ orders });
});

router.get('/:id', (req, res) => {
  const order = store
    .getData()
    .orders.find((o) => o.id === req.params.id && o.guestId === req.guestId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  return res.json({ order: computeLiveOrder(order) });
});

router.post('/', (req, res, next) => {
  try {
    const parsed = placeOrderSchema.parse(req.body);
    const data = store.getData();

    const cart = data.carts[req.guestId];
    if (!cart || !cart.items || cart.items.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty.' });
    }

    const fulfillmentMethod = normalizeFulfillment(
      parsed.fulfillmentMethod || cart.fulfillmentMethod,
      'regular'
    );

    const addressIdToUse = parsed.addressId || cart.addressId;
    let address = null;
    if (fulfillmentMethod === 'DELIVERY') {
      if (!addressIdToUse) {
        return res.status(400).json({ error: 'Please select a delivery address.' });
      }
      address = data.addresses.find(
        (a) => a.id === addressIdToUse && a.guestId === req.guestId
      );
      if (!address) {
        return res.status(404).json({ error: 'Selected delivery address was not found.' });
      }
    } else if (addressIdToUse) {
      address = data.addresses.find(
        (a) => a.id === addressIdToUse && a.guestId === req.guestId
      ) || null;
    }

    const restaurant = data.restaurants.find((r) => r.id === cart.restaurantId);
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant is no longer available.' });
    }

    const pricingContext = buildRegularPricingContext({
      fulfillmentMethod,
      address,
      restaurant,
      timeTier: parsed.timeTier || cart.timeTier || 'auto',
      demandTier: parsed.demandTier || cart.demandTier || 'auto',
    });

    const bill = calculateBill(cart.items, data.coupons, cart.couponCode, pricingContext);

    // Protect customer against stale checkout totals before payment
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

    const partner =
      fulfillmentMethod === 'PICKUP'
        ? null
        : DELIVERY_PARTNERS[Math.floor(Math.random() * DELIVERY_PARTNERS.length)];
    const orderNumber = `SWG-${crypto.randomInt(100000, 999999)}`;

    const order = {
      id: orderNumber,
      guestId: req.guestId,
      status: 'PLACED',
      fulfillmentMethod,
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
      address: address
        ? {
            label: address.label,
            flatNo: address.flatNo,
            street: address.street,
            landmark: address.landmark,
            city: address.city,
            pincode: address.pincode,
          }
        : fulfillmentMethod === 'DROP'
        ? {
            label: 'Scheduled Campus / PG Drop',
            flatNo: 'Common Drop Gate',
            street: restaurant.area,
            landmark: 'Published batch window',
            city: restaurant.city,
            pincode: '',
          }
        : {
            label: 'Self-Pickup',
            flatNo: restaurant.name,
            street: restaurant.area,
            landmark: 'Counter pickup',
            city: restaurant.city,
            pincode: '',
          },
      paymentMethod: parsed.paymentMethod,
      paymentStatus: parsed.paymentMethod === 'COD' ? 'PENDING_ON_DELIVERY' : 'DEMO_PAID',
      instructions: parsed.instructions,
      estimatedMinutes: fulfillmentMethod === 'PICKUP' ? Math.max(12, restaurant.deliveryTime - 10) : restaurant.deliveryTime + 5,
      deliveryPartner: partner,
      createdAt: new Date().toISOString(),
    };

    data.orders.unshift(order);
    data.carts[req.guestId] = {
      restaurantId: null,
      items: [],
      couponCode: null,
      fulfillmentMethod,
      addressId: address ? address.id : null,
      timeTier: parsed.timeTier || cart.timeTier || 'auto',
      demandTier: parsed.demandTier || cart.demandTier || 'auto',
    };
    store.persist();

    return res.status(201).json({ order: computeLiveOrder(order) });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/cancel', (req, res) => {
  const data = store.getData();
  const order = data.orders.find(
    (o) => o.id === req.params.id && o.guestId === req.guestId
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
    (o) => o.id === req.params.id && o.guestId === req.guestId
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

  const fulfillmentMethod = order.fulfillmentMethod || 'DELIVERY';
  data.carts[req.guestId] = {
    restaurantId: restaurant.id,
    items: freshItems,
    couponCode: null,
    fulfillmentMethod,
    addressId: null,
    timeTier: 'auto',
    demandTier: 'auto',
  };
  store.persist();

  const pricingContext = buildRegularPricingContext({
    fulfillmentMethod,
    restaurant,
    timeTier: 'auto',
    demandTier: 'auto',
  });
  const bill = calculateBill(freshItems, data.coupons, null, pricingContext);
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
