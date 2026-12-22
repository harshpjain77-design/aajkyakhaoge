const express = require('express');
const store = require('../db/store');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const data = store.getData();
  const ids = data.favorites[req.user.id] || [];
  const restaurants = ids
    .map((id) => data.restaurants.find((r) => r.id === id))
    .filter(Boolean)
    .map(({ menu, ...summary }) => ({ ...summary, menuCount: menu.length }));
  res.json({ favoriteIds: ids, restaurants });
});

router.post('/:restaurantId', (req, res) => {
  const data = store.getData();
  const restaurant = data.restaurants.find((r) => r.id === req.params.restaurantId);
  if (!restaurant) {
    return res.status(404).json({ error: 'Restaurant not found.' });
  }
  const current = data.favorites[req.user.id] || [];
  const exists = current.includes(restaurant.id);
  const updated = exists
    ? current.filter((id) => id !== restaurant.id)
    : [...current, restaurant.id];

  data.favorites[req.user.id] = updated;
  store.persist();
  return res.json({ favoriteIds: updated, favorited: !exists });
});

module.exports = router;
