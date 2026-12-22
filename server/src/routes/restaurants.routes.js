const express = require('express');
const store = require('../db/store');
const { HOSTELS } = require('../data/campusSeed');
const {
  buildRegularPricingContext,
  computeRegularAllInPrice,
  buildThreeWayAllowance,
  parseMaxTotal,
  normalizeFulfillment,
} = require('../utils/pricingContext');

const router = express.Router();

function resolveQueryContext(req) {
  const data = store.getData();
  const fulfillmentMethod = normalizeFulfillment(req.query.fulfillment, 'regular');
  const timeTier = req.query.timeTier || 'auto';
  const demandTier = req.query.demandTier || 'auto';
  const maxTotal = parseMaxTotal(req.query.maxTotal);
  const addressId = req.query.addressId ? String(req.query.addressId) : '';
  const address = addressId
    ? data.addresses.find((a) => a.id === addressId && a.guestId === req.guestId) || null
    : null;
  const hostelId = req.query.hostelId ? String(req.query.hostelId) : '';
  const hostel = hostelId ? HOSTELS.find((h) => h.id === hostelId) || HOSTELS[0] : HOSTELS[0];

  return { fulfillmentMethod, timeTier, demandTier, maxTotal, address, hostel };
}

function summarizeRestaurantWithPricing(r, queryCtx) {
  const pricingContext = buildRegularPricingContext({
    fulfillmentMethod: queryCtx.fulfillmentMethod,
    address: queryCtx.address,
    restaurant: r,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });

  const pricedItems = r.menu.map((item) => {
    const allIn = computeRegularAllInPrice(item.price, pricingContext);
    const allowance = buildThreeWayAllowance({
      itemPrice: item.price,
      maxTotal: queryCtx.maxTotal,
      activeMethod: queryCtx.fulfillmentMethod,
      flow: 'regular',
      address: queryCtx.address,
      restaurant: r,
      hostel: queryCtx.hostel,
      timeTier: queryCtx.timeTier,
      demandTier: queryCtx.demandTier,
    });
    return { item, allIn, allowance };
  });

  const sortedByAllIn = [...pricedItems].sort((a, b) => a.allIn.allInTotal - b.allIn.allInTotal);
  const cheapest = sortedByAllIn[0] || null;
  const matching =
    queryCtx.maxTotal !== null
      ? pricedItems.filter((p) => p.allIn.allInTotal <= queryCtx.maxTotal)
      : pricedItems;

  const { menu, ...summary } = r;
  return {
    ...summary,
    menuCount: menu.length,
    allInSummary: {
      fulfillmentMethod: pricingContext.fulfillmentMethod,
      minAllIn: cheapest ? cheapest.allIn.allInTotal : null,
      cheapestDishName: cheapest ? cheapest.item.name : null,
      cheapestDishPrice: cheapest ? cheapest.item.price : null,
      cheapestAllowance: cheapest ? cheapest.allowance : null,
      matchingCount: matching.length,
      totalDishes: menu.length,
      maxTotal: queryCtx.maxTotal,
      withinLimit: queryCtx.maxTotal === null ? true : matching.length > 0,
      pricingFactors: pricingContext,
    },
  };
}

router.get('/meta/cities', (_req, res) => {
  res.json({ cities: store.getData().cities });
});

router.get('/meta/cuisines', (_req, res) => {
  res.json({ cuisines: store.getData().cuisineCarousel });
});

router.get('/meta/coupons', (_req, res) => {
  res.json({ coupons: store.getData().coupons });
});

router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const city = String(req.query.city || '').trim().toLowerCase();
  const { restaurants } = store.getData();
  const queryCtx = resolveQueryContext(req);

  if (!q) {
    return res.json({ restaurants: [], dishes: [], overBudgetDishes: [], pricingMeta: queryCtx });
  }

  const scoped =
    city && city !== 'all' && city !== 'all cities'
      ? restaurants.filter((r) => r.city.toLowerCase() === city)
      : restaurants;

  const allMatchedRestaurants = scoped
    .filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.area.toLowerCase().includes(q) ||
        r.cuisines.some((c) => c.toLowerCase().includes(q))
    )
    .map((r) => summarizeRestaurantWithPricing(r, queryCtx));

  const matchedRestaurants =
    queryCtx.maxTotal !== null
      ? allMatchedRestaurants.filter((r) => r.allInSummary.withinLimit)
      : allMatchedRestaurants;

  const matchedDishes = [];
  const overBudgetDishes = [];

  for (const r of scoped) {
    const pricingContext = buildRegularPricingContext({
      fulfillmentMethod: queryCtx.fulfillmentMethod,
      address: queryCtx.address,
      restaurant: r,
      hostel: queryCtx.hostel,
      timeTier: queryCtx.timeTier,
      demandTier: queryCtx.demandTier,
    });

    for (const item of r.menu) {
      if (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      ) {
        const allInBreakdown = computeRegularAllInPrice(item.price, pricingContext);
        const allowance = buildThreeWayAllowance({
          itemPrice: item.price,
          maxTotal: queryCtx.maxTotal,
          activeMethod: queryCtx.fulfillmentMethod,
          flow: 'regular',
          address: queryCtx.address,
          restaurant: r,
          hostel: queryCtx.hostel,
          timeTier: queryCtx.timeTier,
          demandTier: queryCtx.demandTier,
        });
        const enriched = {
          ...item,
          allInBreakdown,
          allowance,
          restaurant: {
            id: r.id,
            slug: r.slug,
            name: r.name,
            city: r.city,
            area: r.area,
            rating: r.rating,
            deliveryTime: r.deliveryTime,
          },
        };
        if (queryCtx.maxTotal !== null && allInBreakdown.allInTotal > queryCtx.maxTotal) {
          overBudgetDishes.push(enriched);
          continue;
        }
        matchedDishes.push(enriched);
      }
    }
  }

  overBudgetDishes.sort((a, b) => a.allowance.overBy - b.allowance.overBy);

  const baseMeta = buildRegularPricingContext({
    fulfillmentMethod: queryCtx.fulfillmentMethod,
    address: queryCtx.address,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });

  return res.json({
    restaurants: matchedRestaurants,
    dishes: matchedDishes,
    overBudgetDishes: overBudgetDishes.slice(0, 12),
    pricingMeta: {
      maxTotal: queryCtx.maxTotal,
      ...baseMeta,
    },
  });
});

router.get('/', (req, res) => {
  const {
    city = '',
    q = '',
    cuisine = '',
    veg = '',
    rating = '',
    fastDelivery = '',
    hasOffers = '',
    sort = 'relevance',
  } = req.query;

  const queryCtx = resolveQueryContext(req);
  let list = [...store.getData().restaurants];

  const cityNorm = String(city).trim().toLowerCase();
  if (cityNorm && cityNorm !== 'all' && cityNorm !== 'all cities') {
    list = list.filter((r) => r.city.toLowerCase() === cityNorm);
  }

  const qNorm = String(q).trim().toLowerCase();
  if (qNorm) {
    list = list.filter(
      (r) =>
        r.name.toLowerCase().includes(qNorm) ||
        r.cuisines.some((c) => c.toLowerCase().includes(qNorm)) ||
        r.area.toLowerCase().includes(qNorm) ||
        r.menu.some((m) => m.name.toLowerCase().includes(qNorm))
    );
  }

  const cuisineNorm = String(cuisine).trim().toLowerCase();
  if (cuisineNorm) {
    list = list.filter((r) => r.cuisines.some((c) => c.toLowerCase().includes(cuisineNorm)));
  }

  if (veg === 'true') {
    list = list.filter((r) => r.vegOnly);
  }

  const minRating = Number(rating);
  if (!Number.isNaN(minRating) && minRating > 0) {
    list = list.filter((r) => r.rating >= minRating);
  }

  if (fastDelivery === 'true') {
    list = list.filter((r) => r.deliveryTime <= 25);
  }

  if (hasOffers === 'true') {
    list = list.filter((r) => Boolean(r.offerText));
  }

  const allSummarized = list.map((r) => summarizeRestaurantWithPricing(r, queryCtx));
  const summarized = allSummarized.filter((r) =>
    queryCtx.maxTotal === null ? true : r.allInSummary.withinLimit
  );
  const overBudgetRestaurants =
    queryCtx.maxTotal !== null
      ? allSummarized
          .filter((r) => !r.allInSummary.withinLimit)
          .sort((a, b) => (a.allInSummary.minAllIn ?? 9999) - (b.allInSummary.minAllIn ?? 9999))
      : [];

  switch (sort) {
    case 'rating':
      summarized.sort((a, b) => b.rating - a.rating);
      break;
    case 'deliveryTime':
      summarized.sort((a, b) => a.deliveryTime - b.deliveryTime);
      break;
    case 'costLow':
      summarized.sort((a, b) => (a.allInSummary.minAllIn ?? a.costForTwo) - (b.allInSummary.minAllIn ?? b.costForTwo));
      break;
    case 'costHigh':
      summarized.sort((a, b) => b.costForTwo - a.costForTwo);
      break;
    default:
      summarized.sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating);
  }

  const baseMeta = buildRegularPricingContext({
    fulfillmentMethod: queryCtx.fulfillmentMethod,
    address: queryCtx.address,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });

  res.json({
    restaurants: summarized,
    overBudgetRestaurants,
    total: summarized.length,
    totalBeforeBudgetFilter: list.length,
    pricingMeta: {
      maxTotal: queryCtx.maxTotal,
      ...baseMeta,
    },
  });
});

router.get('/:idOrSlug', (req, res) => {
  const key = req.params.idOrSlug;
  const { restaurants, coupons } = store.getData();
  const restaurant = restaurants.find((r) => r.id === key || r.slug === key);

  if (!restaurant) {
    return res.status(404).json({ error: 'Restaurant not found.' });
  }

  const queryCtx = resolveQueryContext(req);
  const pricingContext = buildRegularPricingContext({
    fulfillmentMethod: queryCtx.fulfillmentMethod,
    address: queryCtx.address,
    restaurant,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });

  const categories = [];
  const categoryMap = new Map();
  let matchingMenuCount = 0;

  const pickupContext = buildRegularPricingContext({
    fulfillmentMethod: 'PICKUP',
    address: queryCtx.address,
    restaurant,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });
  const dropContext = buildRegularPricingContext({
    fulfillmentMethod: 'DROP',
    address: queryCtx.address,
    restaurant,
    hostel: queryCtx.hostel,
    timeTier: queryCtx.timeTier,
    demandTier: queryCtx.demandTier,
  });
  let pickupMatchingCount = 0;
  let dropMatchingCount = 0;

  const enrichedMenu = [];
  const overBudgetItems = [];

  for (const item of restaurant.menu) {
    const allInBreakdown = computeRegularAllInPrice(item.price, pricingContext);
    const pickupBreakdown = computeRegularAllInPrice(item.price, pickupContext);
    const dropBreakdown = computeRegularAllInPrice(item.price, dropContext);
    const allowance = buildThreeWayAllowance({
      itemPrice: item.price,
      maxTotal: queryCtx.maxTotal,
      activeMethod: queryCtx.fulfillmentMethod,
      flow: 'regular',
      address: queryCtx.address,
      restaurant,
      hostel: queryCtx.hostel,
      timeTier: queryCtx.timeTier,
      demandTier: queryCtx.demandTier,
    });

    if (queryCtx.maxTotal === null || pickupBreakdown.allInTotal <= queryCtx.maxTotal) {
      pickupMatchingCount += 1;
    }
    if (queryCtx.maxTotal === null || dropBreakdown.allInTotal <= queryCtx.maxTotal) {
      dropMatchingCount += 1;
    }

    const enriched = { ...item, allInBreakdown, allowance };
    enrichedMenu.push(enriched);

    if (queryCtx.maxTotal !== null && allInBreakdown.allInTotal > queryCtx.maxTotal) {
      overBudgetItems.push(enriched);
      continue;
    }
    matchingMenuCount += 1;

    if (!categoryMap.has(item.category)) {
      const group = { name: item.category, items: [] };
      categoryMap.set(item.category, group);
      categories.push(group);
    }
    categoryMap.get(item.category).items.push(enriched);
  }

  overBudgetItems.sort((a, b) => a.allowance.overBy - b.allowance.overBy);

  return res.json({
    restaurant: {
      ...restaurant,
      menu: enrichedMenu,
      categories,
      overBudgetItems,
      totalMenuCount: restaurant.menu.length,
      filteredMenuCount: matchingMenuCount,
      pickupMatchingCount,
      dropMatchingCount,
      pricingFactors: pricingContext,
    },
    offers: coupons,
    pricingMeta: {
      maxTotal: queryCtx.maxTotal,
      ...pricingContext,
    },
  });
});

module.exports = router;
