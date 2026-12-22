const {
  REGULAR_BASE_DELIVERY_FEE,
  REGULAR_FREE_DELIVERY_THRESHOLD,
  REGULAR_PLATFORM_FEE,
  GST_RATE,
  buildRegularPricingContext,
} = require('./pricingContext');

function evaluateCoupon(coupon, itemTotal, baseDeliveryFee) {
  if (!coupon) {
    return { valid: false, discount: 0, freeDelivery: false, reason: 'Coupon not found.' };
  }
  if (itemTotal < coupon.minOrder) {
    return {
      valid: false,
      discount: 0,
      freeDelivery: false,
      reason: `Add items worth ₹${coupon.minOrder - itemTotal} more to apply ${coupon.code}.`,
    };
  }
  if (coupon.discountType === 'free_delivery') {
    if (baseDeliveryFee <= 0) {
      return {
        valid: false,
        discount: 0,
        freeDelivery: false,
        reason: 'Delivery fee is already ₹0 for this order.',
      };
    }
    return {
      valid: true,
      discount: baseDeliveryFee,
      freeDelivery: true,
      reason: null,
    };
  }
  if (coupon.discountType === 'flat') {
    return {
      valid: true,
      discount: Math.min(coupon.value, itemTotal),
      freeDelivery: false,
      reason: null,
    };
  }
  if (coupon.discountType === 'percent') {
    const raw = Math.round((itemTotal * coupon.value) / 100);
    return {
      valid: true,
      discount: Math.min(raw, coupon.maxDiscount, itemTotal),
      freeDelivery: false,
      reason: null,
    };
  }
  return { valid: false, discount: 0, freeDelivery: false, reason: 'Invalid coupon configuration.' };
}

function calculateBill(items, couponsCatalog, couponCode, pricingContext = null) {
  const ctx =
    pricingContext ||
    buildRegularPricingContext({
      fulfillmentMethod: 'DELIVERY',
      timeTier: 'off_peak',
      demandTier: 'normal',
    });

  if (!items || items.length === 0) {
    return {
      itemCount: 0,
      itemTotal: 0,
      fulfillmentMethod: ctx.fulfillmentMethod,
      baseDeliveryFee: 0,
      distanceFee: 0,
      timeFee: 0,
      demandFee: 0,
      deliveryFee: 0,
      originalDeliveryFee: 0,
      platformFee: 0,
      gst: 0,
      discount: 0,
      toPay: 0,
      appliedCoupon: null,
      couponMessage: null,
      pricingFactors: ctx,
    };
  }

  const isPickup = ctx.fulfillmentMethod === 'PICKUP';
  const isDrop = ctx.fulfillmentMethod === 'DROP';
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const baseDeliveryFee = isPickup
    ? 0
    : isDrop
    ? ctx.baseDeliveryFee ?? 7
    : itemTotal >= REGULAR_FREE_DELIVERY_THRESHOLD
    ? 0
    : ctx.baseDeliveryFee ?? REGULAR_BASE_DELIVERY_FEE;
  const distanceFee = isPickup ? 0 : ctx.distanceFee || 0;
  const timeFee = isPickup ? 0 : ctx.timeFee || 0;
  const demandFee = isPickup ? 0 : ctx.demandFee || 0;
  const dynamicSurcharges = distanceFee + timeFee + demandFee;
  const platformFee = ctx.platformFee ?? (isDrop ? 0 : REGULAR_PLATFORM_FEE);
  const gst = Math.round(itemTotal * (ctx.gstRate ?? GST_RATE));

  let appliedCoupon = null;
  let discount = 0;
  let deliveryFee = baseDeliveryFee;
  let couponMessage = null;

  if (couponCode) {
    const normalized = String(couponCode).trim().toUpperCase();
    const coupon = couponsCatalog.find((c) => c.code === normalized);
    const result = evaluateCoupon(coupon, itemTotal, baseDeliveryFee);
    if (result.valid) {
      appliedCoupon = {
        code: coupon.code,
        title: coupon.title,
        discount: result.discount,
      };
      if (result.freeDelivery) {
        deliveryFee = 0;
        discount = baseDeliveryFee;
      } else {
        discount = result.discount;
      }
    } else {
      couponMessage = result.reason;
    }
  }

  const rawTotal = itemTotal + baseDeliveryFee + dynamicSurcharges + platformFee + gst - discount;
  const toPay = Math.max(0, Math.round(rawTotal));

  return {
    itemCount,
    itemTotal,
    fulfillmentMethod: ctx.fulfillmentMethod,
    baseDeliveryFee,
    distanceFee,
    timeFee,
    demandFee,
    deliveryFee,
    originalDeliveryFee: baseDeliveryFee,
    totalDeliveryCharges: deliveryFee + dynamicSurcharges,
    platformFee,
    gst,
    discount,
    toPay,
    appliedCoupon,
    couponMessage,
    pricingFactors: ctx,
  };
}

module.exports = {
  evaluateCoupon,
  calculateBill,
};
