const { UNIT_ECONOMICS_ASSUMPTIONS } = require('../data/campusSeed');

function computeAllInItemPrice(mealPrice, studentFee = 7, gstRate = 0.05) {
  const gst = Math.round(mealPrice * gstRate);
  return {
    mealPrice,
    studentFee,
    gst,
    allInTotal: mealPrice + studentFee + gst,
  };
}

function calculateSlotBill(items, slot) {
  if (!items || items.length === 0) {
    return {
      itemCount: 0,
      itemTotal: 0,
      studentFee: 0,
      gst: 0,
      toPay: 0,
      soloEstimate: 0,
      studentSavings: 0,
    };
  }
  const studentFee = slot?.studentFee ?? UNIT_ECONOMICS_ASSUMPTIONS.studentFee;
  const soloFee = slot?.soloDeliveryRef ?? UNIT_ECONOMICS_ASSUMPTIONS.soloDeliveryFee;
  const gstRate = slot?.gstRate ?? 0.05;

  const itemCount = items.reduce((s, i) => s + i.quantity, 0);
  const itemTotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const gst = Math.round(itemTotal * gstRate);
  const toPay = itemTotal + studentFee + gst;
  const soloEstimate = itemTotal + soloFee + gst;
  const studentSavings = Math.max(0, soloEstimate - toPay);

  return {
    itemCount,
    itemTotal,
    studentFee,
    gst,
    toPay,
    soloEstimate,
    studentSavings,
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
