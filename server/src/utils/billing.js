const BASE_DELIVERY_FEE = 39;
const FREE_DELIVERY_THRESHOLD = 499;
const PLATFORM_FEE = 6;
const GST_RATE = 0.05;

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

function calculateBill(items, couponsCatalog, couponCode) {
  if (!items || items.length === 0) {
    return {
      itemCount: 0,
      itemTotal: 0,
      deliveryFee: 0,
      platformFee: 0,
      gst: 0,
      discount: 0,
      toPay: 0,
      appliedCoupon: null,
      couponMessage: null,
    };
  }

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const baseDeliveryFee = itemTotal >= FREE_DELIVERY_THRESHOLD ? 0 : BASE_DELIVERY_FEE;
  const platformFee = PLATFORM_FEE;
  const gst = Math.round(itemTotal * GST_RATE);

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

  const rawTotal = itemTotal + baseDeliveryFee + platformFee + gst - discount;
  const toPay = Math.max(0, Math.round(rawTotal));

  return {
    itemCount,
    itemTotal,
    deliveryFee,
    originalDeliveryFee: baseDeliveryFee,
    platformFee,
    gst,
    discount,
    toPay,
    appliedCoupon,
    couponMessage,
  };
}

module.exports = {
  evaluateCoupon,
  calculateBill,
};
