const REGULAR_BASE_DELIVERY_FEE = 39;
const REGULAR_FREE_DELIVERY_THRESHOLD = 499;
const REGULAR_PLATFORM_FEE = 6;
const GST_RATE = 0.05;

const CAMPUS_BASE_DROP_FEE = 7;

const OUTER_AREA_KEYWORDS = [
  'whitefield',
  'powai',
  'saket',
  'madhapur',
  'baner',
  'viman nagar',
  'gachibowli',
  'hsr layout',
  'electronic city',
  'cyberhub',
  'marathahalli',
];

const TIME_TIERS = {
  off_peak: { label: 'Off-Peak', regularFee: 0, campusFee: 0 },
  peak: { label: 'Peak Hour', regularFee: 10, campusFee: 5 },
  late_night: { label: 'Late Night', regularFee: 15, campusFee: 8 },
};

const DEMAND_TIERS = {
  normal: { label: 'Normal Demand', regularFee: 0, campusFee: 0 },
  high: { label: 'High Demand', regularFee: 12, campusFee: 6 },
  surge: { label: 'Peak Surge', regularFee: 22, campusFee: 12 },
};

const HOSTEL_CLUSTER_FEES = {
  'North Cluster': 0,
  'East Cluster': 3,
  'South Cluster': 5,
};

const FULFILLMENT_META = {
  PICKUP: {
    key: 'PICKUP',
    label: 'Self-pickup',
    shortLabel: 'Self-pickup',
    howItWorks: 'Collect directly from the kitchen or nearby approved pickup point.',
    affordabilityLogic: 'Removes last-mile delivery charges completely.',
  },
  DROP: {
    key: 'DROP',
    label: 'Scheduled campus / PG drop',
    shortLabel: 'Campus / PG Drop',
    howItWorks: 'Orders close at a published cut-off; meals are prepared and dropped together in one window.',
    affordabilityLogic: 'Spreads the route cost across multiple meals at one drop point.',
  },
  DELIVERY: {
    key: 'DELIVERY',
    label: 'Individual delivery',
    shortLabel: 'Individual Delivery',
    howItWorks: 'Direct solo delivery straight to your address.',
    affordabilityLogic: 'Most convenient, only shown within budget when the real total meets the cap.',
  },
};

function normalizeFulfillment(raw, flow = 'regular') {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'PICKUP' || val === 'SELF_PICKUP' || val === 'SELF-PICKUP') {
    return 'PICKUP';
  }
  if (val === 'DROP' || val === 'CAMPUS_DROP' || val === 'HOSTEL_DROP' || val === 'SCHEDULED') {
    return 'DROP';
  }
  if (val === 'DELIVERY' || val === 'INDIVIDUAL_DELIVERY' || val === 'SOLO') {
    return 'DELIVERY';
  }
  return flow === 'campus' ? 'DROP' : 'DELIVERY';
}

function resolveTimeTier(override = 'auto', now = new Date()) {
  const key = String(override || 'auto').trim().toLowerCase();
  if (key === 'off_peak' || key === 'peak' || key === 'late_night') {
    return { tier: key, source: 'simulated', ...TIME_TIERS[key] };
  }
  const hour = now.getHours();
  let detected = 'off_peak';
  if ((hour >= 12 && hour < 15) || (hour >= 19 && hour < 23)) {
    detected = 'peak';
  } else if (hour >= 23 || hour < 6) {
    detected = 'late_night';
  }
  return { tier: detected, source: 'clock', ...TIME_TIERS[detected] };
}

function resolveDemandTier(override = 'auto', meta = {}) {
  const key = String(override || 'auto').trim().toLowerCase();
  if (key === 'normal' || key === 'high' || key === 'surge') {
    return { tier: key, source: 'simulated', ...DEMAND_TIERS[key] };
  }
  if (typeof meta.slotOrderCount === 'number') {
    let detected = 'normal';
    if (meta.slotOrderCount >= 10) detected = 'surge';
    else if (meta.slotOrderCount >= 6) detected = 'high';
    return { tier: detected, source: 'slot_load', ...DEMAND_TIERS[detected] };
  }
  let detected = 'normal';
  if (meta.timeTier === 'peak' && meta.restaurantRating && meta.restaurantRating >= 4.5) {
    detected = 'high';
  } else if (meta.timeTier === 'late_night') {
    detected = 'high';
  }
  return { tier: detected, source: 'restaurant_load', ...DEMAND_TIERS[detected] };
}

function resolveAddressDistance(address, restaurant) {
  if (!address) {
    return { distanceFee: 0, zone: 'Nearby estimate', reason: null };
  }
  const addrCity = String(address.city || '').trim().toLowerCase();
  const restCity = String(restaurant?.city || '').trim().toLowerCase();

  if (addrCity && restCity && addrCity !== restCity) {
    return {
      distanceFee: 18,
      zone: 'Extended zone (cross-city)',
      reason: `Extended distance (${address.city}) +₹18`,
    };
  }

  const streetLower = `${address.street || ''} ${address.landmark || ''}`.toLowerCase();
  const restAreaLower = String(restaurant?.area || '').trim().toLowerCase();
  if (restAreaLower && streetLower.includes(restAreaLower)) {
    return { distanceFee: 0, zone: `Same area (${restaurant.area})`, reason: null };
  }

  const isOuterArea = OUTER_AREA_KEYWORDS.some((kw) => streetLower.includes(kw));
  if (isOuterArea) {
    return {
      distanceFee: 10,
      zone: 'Outer locality',
      reason: `Distance surcharge (${address.label || 'Address'} outer area) +₹10`,
    };
  }

  const pin = String(address.pincode || '').trim();
  const lastDigit = pin.length === 6 ? Number(pin[5]) : NaN;
  if (!Number.isNaN(lastDigit)) {
    if (lastDigit >= 8) {
      return {
        distanceFee: 14,
        zone: 'Long-distance zone',
        reason: `Distance surcharge (pincode ${pin}) +₹14`,
      };
    }
    if (lastDigit >= 5) {
      return {
        distanceFee: 8,
        zone: 'Mid-distance zone',
        reason: `Distance surcharge (pincode ${pin}) +₹8`,
      };
    }
  }

  return { distanceFee: 0, zone: 'Nearby zone', reason: null };
}

function resolveHostelDistance(hostel) {
  if (!hostel) {
    return { distanceFee: 0, zone: 'North Cluster', reason: null };
  }
  const fee = HOSTEL_CLUSTER_FEES[hostel.cluster] ?? 0;
  return {
    distanceFee: fee,
    zone: hostel.cluster || 'Campus Gate',
    reason: fee > 0 ? `Gate distance (${hostel.cluster}) +₹${fee}` : null,
  };
}

function buildRegularPricingContext({
  fulfillmentMethod = 'DELIVERY',
  address = null,
  restaurant = null,
  hostel = null,
  timeTier = 'auto',
  demandTier = 'auto',
  now = new Date(),
} = {}) {
  const method = normalizeFulfillment(fulfillmentMethod, 'regular');
  const timeInfo = resolveTimeTier(timeTier, now);
  const demandInfo = resolveDemandTier(demandTier, {
    timeTier: timeInfo.tier,
    restaurantRating: restaurant?.rating,
  });

  if (method === 'PICKUP') {
    return {
      fulfillmentMethod: 'PICKUP',
      fulfillmentLabel: FULFILLMENT_META.PICKUP.label,
      baseDeliveryFee: 0,
      distanceFee: 0,
      timeFee: 0,
      demandFee: 0,
      platformFee: REGULAR_PLATFORM_FEE,
      gstRate: GST_RATE,
      addressLabel: address ? `${address.label} · ${address.city}` : null,
      addressZone: 'Self-pickup at provider',
      timeTier: timeInfo.tier,
      timeOverride: timeTier || 'auto',
      timeLabel: timeInfo.label,
      timeSource: timeInfo.source,
      demandTier: demandInfo.tier,
      demandOverride: demandTier || 'auto',
      demandLabel: demandInfo.label,
      demandSource: demandInfo.source,
      reasons: ['Self-pickup selected — delivery, distance, time & demand fees waived'],
      quotedAt: now.toISOString(),
    };
  }

  if (method === 'DROP') {
    const distInfo = resolveHostelDistance(hostel);
    const reasons = ['Scheduled campus / PG drop — batched route cuts delivery fee to ₹7'];
    if (distInfo.reason) reasons.push(distInfo.reason);
    if (timeInfo.campusFee > 0) reasons.push(`${timeInfo.label} fee +₹${timeInfo.campusFee}`);
    if (demandInfo.campusFee > 0) reasons.push(`${demandInfo.label} surge +₹${demandInfo.campusFee}`);

    return {
      fulfillmentMethod: 'DROP',
      fulfillmentLabel: FULFILLMENT_META.DROP.label,
      baseDeliveryFee: CAMPUS_BASE_DROP_FEE,
      baseDropFee: CAMPUS_BASE_DROP_FEE,
      distanceFee: distInfo.distanceFee,
      timeFee: timeInfo.campusFee,
      demandFee: demandInfo.campusFee,
      platformFee: 0,
      gstRate: GST_RATE,
      addressLabel: hostel ? hostel.name : 'Common Campus / PG Gate',
      addressZone: distInfo.zone,
      timeTier: timeInfo.tier,
      timeOverride: timeTier || 'auto',
      timeLabel: timeInfo.label,
      timeSource: timeInfo.source,
      demandTier: demandInfo.tier,
      demandOverride: demandTier || 'auto',
      demandLabel: demandInfo.label,
      demandSource: demandInfo.source,
      reasons,
      quotedAt: now.toISOString(),
    };
  }

  const distInfo = resolveAddressDistance(address, restaurant);
  const reasons = [];
  if (distInfo.reason) reasons.push(distInfo.reason);
  if (timeInfo.regularFee > 0) reasons.push(`${timeInfo.label} fee +₹${timeInfo.regularFee}`);
  if (demandInfo.regularFee > 0) reasons.push(`${demandInfo.label} surge +₹${demandInfo.regularFee}`);

  return {
    fulfillmentMethod: 'DELIVERY',
    fulfillmentLabel: FULFILLMENT_META.DELIVERY.label,
    baseDeliveryFee: REGULAR_BASE_DELIVERY_FEE,
    distanceFee: distInfo.distanceFee,
    timeFee: timeInfo.regularFee,
    demandFee: demandInfo.regularFee,
    platformFee: REGULAR_PLATFORM_FEE,
    gstRate: GST_RATE,
    addressLabel: address ? `${address.label} · ${address.city}` : null,
    addressZone: distInfo.zone,
    timeTier: timeInfo.tier,
    timeOverride: timeTier || 'auto',
    timeLabel: timeInfo.label,
    timeSource: timeInfo.source,
    demandTier: demandInfo.tier,
    demandOverride: demandTier || 'auto',
    demandLabel: demandInfo.label,
    demandSource: demandInfo.source,
    reasons,
    quotedAt: now.toISOString(),
  };
}

function buildCampusPricingContext({
  fulfillmentMethod = 'DROP',
  hostel = null,
  slot = null,
  timeTier = 'auto',
  demandTier = 'auto',
  now = new Date(),
} = {}) {
  const method = normalizeFulfillment(fulfillmentMethod, 'campus');
  const timeInfo = resolveTimeTier(timeTier, now);
  const demandInfo = resolveDemandTier(demandTier, {
    slotOrderCount: typeof slot?.currentOrders === 'number' ? slot.currentOrders : 0,
  });
  const gstRate = slot?.gstRate ?? GST_RATE;
  const baseDropFee = slot?.studentFee ?? CAMPUS_BASE_DROP_FEE;

  if (method === 'PICKUP') {
    return {
      fulfillmentMethod: 'PICKUP',
      fulfillmentLabel: FULFILLMENT_META.PICKUP.label,
      studentFee: 0,
      baseDropFee: 0,
      distanceFee: 0,
      timeFee: 0,
      demandFee: 0,
      platformFee: 0,
      gstRate,
      hostelName: hostel?.name || null,
      addressZone: 'Kitchen Self-Pickup',
      timeTier: timeInfo.tier,
      timeOverride: timeTier || 'auto',
      timeLabel: timeInfo.label,
      timeSource: timeInfo.source,
      demandTier: demandInfo.tier,
      demandOverride: demandTier || 'auto',
      demandLabel: demandInfo.label,
      demandSource: demandInfo.source,
      reasons: ['Self-pickup selected — drop, gate distance, time & demand fees waived'],
      quotedAt: now.toISOString(),
    };
  }

  if (method === 'DELIVERY') {
    const distInfo = resolveHostelDistance(hostel);
    const reasons = ['Individual solo delivery — ₹39 base delivery + ₹6 platform fee'];
    if (distInfo.reason) reasons.push(distInfo.reason);
    if (timeInfo.regularFee > 0) reasons.push(`${timeInfo.label} fee +₹${timeInfo.regularFee}`);
    if (demandInfo.regularFee > 0) reasons.push(`${demandInfo.label} surge +₹${demandInfo.regularFee}`);

    return {
      fulfillmentMethod: 'DELIVERY',
      fulfillmentLabel: FULFILLMENT_META.DELIVERY.label,
      studentFee: REGULAR_BASE_DELIVERY_FEE,
      baseDropFee: REGULAR_BASE_DELIVERY_FEE,
      distanceFee: distInfo.distanceFee,
      timeFee: timeInfo.regularFee,
      demandFee: demandInfo.regularFee,
      platformFee: REGULAR_PLATFORM_FEE,
      gstRate,
      hostelName: hostel?.name || null,
      addressZone: 'Direct individual delivery',
      timeTier: timeInfo.tier,
      timeOverride: timeTier || 'auto',
      timeLabel: timeInfo.label,
      timeSource: timeInfo.source,
      demandTier: demandInfo.tier,
      demandOverride: demandTier || 'auto',
      demandLabel: demandInfo.label,
      demandSource: demandInfo.source,
      reasons,
      quotedAt: now.toISOString(),
    };
  }

  const distInfo = resolveHostelDistance(hostel);
  const reasons = [];
  if (distInfo.reason) reasons.push(distInfo.reason);
  if (timeInfo.campusFee > 0) reasons.push(`${timeInfo.label} fee +₹${timeInfo.campusFee}`);
  if (demandInfo.campusFee > 0) reasons.push(`${demandInfo.label} surge +₹${demandInfo.campusFee}`);

  return {
    fulfillmentMethod: 'DROP',
    fulfillmentLabel: FULFILLMENT_META.DROP.label,
    studentFee: baseDropFee,
    baseDropFee,
    distanceFee: distInfo.distanceFee,
    timeFee: timeInfo.campusFee,
    demandFee: demandInfo.campusFee,
    platformFee: 0,
    gstRate,
    hostelName: hostel?.name || null,
    addressZone: distInfo.zone,
    timeTier: timeInfo.tier,
    timeOverride: timeTier || 'auto',
    timeLabel: timeInfo.label,
    timeSource: timeInfo.source,
    demandTier: demandInfo.tier,
    demandOverride: demandTier || 'auto',
    demandLabel: demandInfo.label,
    demandSource: demandInfo.source,
    reasons,
    quotedAt: now.toISOString(),
  };
}

function computeRegularAllInPrice(itemPrice, pricingContext = null) {
  const ctx = pricingContext || buildRegularPricingContext();
  const isPickup = ctx.fulfillmentMethod === 'PICKUP';
  const isDrop = ctx.fulfillmentMethod === 'DROP';
  const baseDeliveryFee = isPickup
    ? 0
    : isDrop
    ? ctx.baseDeliveryFee ?? CAMPUS_BASE_DROP_FEE
    : itemPrice >= REGULAR_FREE_DELIVERY_THRESHOLD
    ? 0
    : ctx.baseDeliveryFee;
  const distanceFee = isPickup ? 0 : ctx.distanceFee || 0;
  const timeFee = isPickup ? 0 : ctx.timeFee || 0;
  const demandFee = isPickup ? 0 : ctx.demandFee || 0;
  const deliveryTotal = baseDeliveryFee + distanceFee + timeFee + demandFee;
  const platformFee = ctx.platformFee ?? (isDrop ? 0 : REGULAR_PLATFORM_FEE);
  const gst = Math.round(itemPrice * (ctx.gstRate ?? GST_RATE));
  const mandatoryCharges = deliveryTotal + platformFee + gst;
  const allInTotal = itemPrice + mandatoryCharges;

  return {
    itemPrice,
    fulfillmentMethod: ctx.fulfillmentMethod,
    baseDeliveryFee,
    distanceFee,
    timeFee,
    demandFee,
    deliveryTotal,
    platformFee,
    gst,
    mandatoryCharges,
    allInTotal,
    reasons: ctx.reasons || [],
  };
}

/**
 * 6.2 & 6.5 Side-by-side comparison across all 3 fulfilment choices + remaining charge allowance math.
 */
function buildThreeWayAllowance({
  itemPrice,
  maxTotal = null,
  activeMethod = 'DELIVERY',
  flow = 'regular',
  address = null,
  restaurant = null,
  hostel = null,
  slot = null,
  timeTier = 'auto',
  demandTier = 'auto',
  now = new Date(),
}) {
  const makeCtx = (method) =>
    flow === 'campus'
      ? buildCampusPricingContext({ fulfillmentMethod: method, hostel, slot, timeTier, demandTier, now })
      : buildRegularPricingContext({ fulfillmentMethod: method, address, restaurant, hostel, timeTier, demandTier, now });

  const calc = (method) => {
    const ctx = makeCtx(method);
    const isPickup = method === 'PICKUP';
    const isDrop = method === 'DROP';
    const baseFee = isPickup
      ? 0
      : isDrop
      ? ctx.baseDropFee ?? ctx.baseDeliveryFee ?? CAMPUS_BASE_DROP_FEE
      : flow === 'regular' && itemPrice >= REGULAR_FREE_DELIVERY_THRESHOLD
      ? 0
      : REGULAR_BASE_DELIVERY_FEE;
    const distanceFee = isPickup ? 0 : ctx.distanceFee || 0;
    const timeFee = isPickup ? 0 : ctx.timeFee || 0;
    const demandFee = isPickup ? 0 : ctx.demandFee || 0;
    const platformFee = ctx.platformFee ?? (method === 'DELIVERY' ? REGULAR_PLATFORM_FEE : (flow === 'regular' && method === 'PICKUP' ? REGULAR_PLATFORM_FEE : 0));
    const gst = Math.round(itemPrice * (ctx.gstRate ?? GST_RATE));
    const mandatoryCharges = baseFee + distanceFee + timeFee + demandFee + platformFee + gst;
    const allInTotal = itemPrice + mandatoryCharges;
    const qualifies = maxTotal === null || allInTotal <= maxTotal;

    return {
      method,
      label: FULFILLMENT_META[method].shortLabel,
      baseFee,
      distanceFee,
      timeFee,
      demandFee,
      platformFee,
      gst,
      mandatoryCharges,
      allInTotal,
      qualifies,
      overBy: maxTotal !== null && allInTotal > maxTotal ? allInTotal - maxTotal : 0,
    };
  };

  const pickup = calc('PICKUP');
  const drop = calc('DROP');
  const delivery = calc('DELIVERY');
  const options = { PICKUP: pickup, DROP: drop, DELIVERY: delivery };
  const current = options[normalizeFulfillment(activeMethod, flow)] || delivery;

  const remainingAllowance = maxTotal !== null ? Math.max(0, maxTotal - itemPrice) : null;
  const fallbackOptions = Object.values(options)
    .filter((o) => o.method !== current.method && o.qualifies)
    .sort((a, b) => a.allInTotal - b.allInTotal);

  return {
    cap: maxTotal,
    itemPrice,
    remainingAllowance,
    activeMethod: current.method,
    activeTotal: current.allInTotal,
    activeCharges: current.mandatoryCharges,
    chargesExceedAllowance:
      maxTotal !== null && current.mandatoryCharges > (maxTotal - itemPrice),
    overBy: current.overBy,
    qualifies: current.qualifies,
    options,
    fallbackOptions,
    anyOptionQualifies: Object.values(options).some((o) => o.qualifies),
  };
}

function parseMaxTotal(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (Number.isNaN(num) || num <= 0) return null;
  return Math.round(num);
}

function diffTotals(previousToPay, nextBill, maxTotal = null) {
  if (previousToPay === null || previousToPay === undefined) return null;
  const prev = Math.round(Number(previousToPay));
  const next = Math.round(Number(nextBill.toPay));
  if (Number.isNaN(prev) || prev === next) return null;
  const delta = next - prev;
  const reasons = nextBill.pricingFactors?.reasons || [];
  return {
    previousToPay: prev,
    newToPay: next,
    delta,
    increased: delta > 0,
    exceedsLimit: maxTotal !== null && next > maxTotal,
    maxTotal,
    reasons,
  };
}

module.exports = {
  REGULAR_BASE_DELIVERY_FEE,
  REGULAR_FREE_DELIVERY_THRESHOLD,
  REGULAR_PLATFORM_FEE,
  GST_RATE,
  CAMPUS_BASE_DROP_FEE,
  TIME_TIERS,
  DEMAND_TIERS,
  FULFILLMENT_META,
  normalizeFulfillment,
  resolveTimeTier,
  resolveDemandTier,
  resolveAddressDistance,
  resolveHostelDistance,
  buildRegularPricingContext,
  buildCampusPricingContext,
  computeRegularAllInPrice,
  buildThreeWayAllowance,
  parseMaxTotal,
  diffTotals,
};
