const { UNIT_ECONOMICS_ASSUMPTIONS } = require('../data/campusSeed');
const { buildCampusPricingContext } = require('./pricingContext');

/**
 * Supports either numeric studentFee (backwards compatible) or a full campusPricingContext object.
 */
function computeAllInItemPrice(mealPrice, studentFeeOrCtx = 7, gstRate = 0.05) {
  if (studentFeeOrCtx && typeof studentFeeOrCtx === 'object') {
    const ctx = studentFeeOrCtx;
    const isPickup = ctx.fulfillmentMethod === 'PICKUP';
    const baseDropFee = isPickup ? 0 : ctx.baseDropFee ?? ctx.studentFee ?? 7;
    const distanceFee = isPickup ? 0 : ctx.distanceFee || 0;
    const timeFee = isPickup ? 0 : ctx.timeFee || 0;
    const demandFee = isPickup ? 0 : ctx.demandFee || 0;
    const platformFee = ctx.platformFee || 0;
    const feeTotal = baseDropFee + distanceFee + timeFee + demandFee + platformFee;
    const effectiveGstRate = ctx.gstRate ?? gstRate;
    const gst = Math.round(mealPrice * effectiveGstRate);
    return {
      mealPrice,
      fulfillmentMethod: ctx.fulfillmentMethod,
      studentFee: baseDropFee,
      distanceFee,
      timeFee,
      demandFee,
      platformFee,
      feeTotal,
      gst,
      mandatoryCharges: feeTotal + gst,
      allInTotal: mealPrice + feeTotal + gst,
      reasons: ctx.reasons || [],
    };
  }

  const studentFee = Number(studentFeeOrCtx ?? 7);
  const gst = Math.round(mealPrice * gstRate);
  return {
    mealPrice,
    fulfillmentMethod: 'DROP',
    studentFee,
    distanceFee: 0,
    timeFee: 0,
    demandFee: 0,
    feeTotal: studentFee,
    gst,
    allInTotal: mealPrice + studentFee + gst,
    reasons: [],
  };
}

function calculateSlotBill(items, slot, pricingContext = null) {
  const ctx =
    pricingContext ||
    buildCampusPricingContext({
      fulfillmentMethod: 'DROP',
      slot,
      timeTier: 'off_peak',
      demandTier: 'normal',
    });

  if (!items || items.length === 0) {
    return {
      itemCount: 0,
      itemTotal: 0,
      fulfillmentMethod: ctx.fulfillmentMethod,
      studentFee: 0,
      distanceFee: 0,
      timeFee: 0,
      demandFee: 0,
      totalDropCharges: 0,
      gst: 0,
      toPay: 0,
      soloEstimate: 0,
      studentSavings: 0,
      pricingFactors: ctx,
    };
  }

  const isPickup = ctx.fulfillmentMethod === 'PICKUP';
  const baseDropFee = isPickup ? 0 : ctx.baseDropFee ?? slot?.studentFee ?? UNIT_ECONOMICS_ASSUMPTIONS.studentFee;
  const distanceFee = isPickup ? 0 : ctx.distanceFee || 0;
  const timeFee = isPickup ? 0 : ctx.timeFee || 0;
  const demandFee = isPickup ? 0 : ctx.demandFee || 0;
  const platformFee = ctx.platformFee || 0;
  const totalDropCharges = baseDropFee + distanceFee + timeFee + demandFee + platformFee;
  const soloFee = slot?.soloDeliveryRef ?? UNIT_ECONOMICS_ASSUMPTIONS.soloDeliveryFee;
  const gstRate = ctx.gstRate ?? slot?.gstRate ?? 0.05;

  const itemCount = items.reduce((s, i) => s + i.quantity, 0);
  const itemTotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const gst = Math.round(itemTotal * gstRate);
  const toPay = itemTotal + totalDropCharges + gst;
  const soloEstimate = itemTotal + soloFee + gst;
  const studentSavings = Math.max(0, soloEstimate - toPay);

  return {
    itemCount,
    itemTotal,
    fulfillmentMethod: ctx.fulfillmentMethod,
    studentFee: baseDropFee,
    distanceFee,
    timeFee,
    demandFee,
    platformFee,
    totalDropCharges,
    gst,
    toPay,
    soloEstimate,
    studentSavings,
    pricingFactors: ctx,
  };
}

/**
 * Exact unit economics formula from Page 3 of Campus Drop PDF:
 * Swiggy contribution per order = (meal * commission%) + studentFee - otherVariableCost - (riderCostPerTrip / ordersPerTrip)
 */
function calculateContributionModel(params = {}) {
  const mealPrice = Number(params.mealPrice ?? UNIT_ECONOMICS_ASSUMPTIONS.mealPrice);
  const commissionPct = Number(params.commissionPct ?? UNIT_ECONOMICS_ASSUMPTIONS.commissionPct);
  const studentFee = Number(params.studentFee ?? UNIT_ECONOMICS_ASSUMPTIONS.studentFee);
  const otherVariableCost = Number(params.otherVariableCost ?? UNIT_ECONOMICS_ASSUMPTIONS.otherVariableCost);
  const riderCostPerTrip = Number(params.riderCostPerTrip ?? UNIT_ECONOMICS_ASSUMPTIONS.riderCostPerTrip);
  const foodCost = Number(params.foodCost ?? UNIT_ECONOMICS_ASSUMPTIONS.foodCost);
  const packagingCost = Number(params.packagingCost ?? UNIT_ECONOMICS_ASSUMPTIONS.packagingCost);
  const ordersPerTrip = Math.max(1, Number(params.ordersPerTrip ?? UNIT_ECONOMICS_ASSUMPTIONS.launchGateOrdersPerTrip));
  const discountType = params.discountType || 'none'; // 'none' | 'restaurant_10' | 'swiggy_15'

  const restaurantDiscount = discountType === 'restaurant_10' ? Math.round(mealPrice * 0.1) : 0;
  const swiggyDiscount = discountType === 'swiggy_15' ? Math.round(mealPrice * 0.15) : 0;

  const netMealPrice = mealPrice - restaurantDiscount;
  const commission = Math.round((netMealPrice * commissionPct) / 100);
  const riderPerOrder = riderCostPerTrip / ordersPerTrip;

  const swiggyContribution = commission + studentFee - otherVariableCost - riderPerOrder - swiggyDiscount;
  const studentPays = mealPrice - restaurantDiscount - swiggyDiscount + studentFee;
  const soloPays = mealPrice + UNIT_ECONOMICS_ASSUMPTIONS.soloDeliveryFee;
  const restaurantKeeps = netMealPrice - commission - foodCost - packagingCost;

  const netUnitMarginBeforeRider = commission + studentFee - otherVariableCost - swiggyDiscount;
  const breakEvenOrders =
    netUnitMarginBeforeRider > 0 ? riderCostPerTrip / netUnitMarginBeforeRider : Infinity;

  return {
    mealPrice,
    commission,
    studentFee,
    riderPerOrder: Number(riderPerOrder.toFixed(1)),
    swiggyDiscount,
    restaurantDiscount,
    swiggyContribution: Number(swiggyContribution.toFixed(1)),
    studentPays,
    soloPays,
    restaurantKeeps,
    breakEvenOrders: Number.isFinite(breakEvenOrders) ? Number(breakEvenOrders.toFixed(1)) : null,
  };
}

module.exports = {
  computeAllInItemPrice,
  calculateSlotBill,
  calculateContributionModel,
};
