const express = require('express');
const store = require('../db/store');

const router = express.Router();

function summarizeRestaurant(r) {
  const { menu, ...summary } = r;
  return {
    ...summary,
    menuCount: menu.length,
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

  if (!q) {
    return res.json({ restaurants: [], dishes: [] });
  }

  const scoped =
    city && city !== 'all' && city !== 'all cities'
      ? restaurants.filter((r) => r.city.toLowerCase() === city)
      : restaurants;

  const matchedRestaurants = scoped
    .filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.area.toLowerCase().includes(q) ||
        r.cuisines.some((c) => c.toLowerCase().includes(q))
    )
    .map(summarizeRestaurant);

  const matchedDishes = [];
  for (const r of scoped) {
    for (const item of r.menu) {
      if (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      ) {
        matchedDishes.push({
          ...item,
          restaurant: {
            id: r.id,
            slug: r.slug,
            name: r.name,
            city: r.city,
            area: r.area,
            rating: r.rating,
            deliveryTime: r.deliveryTime,
          },
        });
      }
    }
  }

  return res.json({ restaurants: matchedRestaurants, dishes: matchedDishes });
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

  switch (sort) {
    case 'rating':
      list.sort((a, b) => b.rating - a.rating);
      break;
    case 'deliveryTime':
      list.sort((a, b) => a.deliveryTime - b.deliveryTime);
      break;
    case 'costLow':
      list.sort((a, b) => a.costForTwo - b.costForTwo);
      break;
    case 'costHigh':
      list.sort((a, b) => b.costForTwo - a.costForTwo);
      break;
    default:
      list.sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating);
  }

  res.json({
    restaurants: list.map(summarizeRestaurant),
    total: list.length,
  });
});

router.get('/:idOrSlug', (req, res) => {
  const key = req.params.idOrSlug;
  const { restaurants, coupons } = store.getData();
  const restaurant = restaurants.find((r) => r.id === key || r.slug === key);

  if (!restaurant) {
    return res.status(404).json({ error: 'Restaurant not found.' });
  }

  const categories = [];
  const categoryMap = new Map();
  for (const item of restaurant.menu) {
    if (!categoryMap.has(item.category)) {
      const group = { name: item.category, items: [] };
      categoryMap.set(item.category, group);
      categories.push(group);
    }
    categoryMap.get(item.category).items.push(item);
  }

  return res.json({
    restaurant: {
      ...restaurant,
      categories,
    },
    offers: coupons,
  });
});

module.exports = router;
