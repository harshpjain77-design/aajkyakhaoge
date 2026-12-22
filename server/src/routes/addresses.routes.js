const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const store = require('../db/store');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const addressSchema = z.object({
  label: z.enum(['Home', 'Work', 'Other']).default('Home'),
  flatNo: z.string().trim().min(2, 'Enter flat / house number.').max(120),
  street: z.string().trim().min(3, 'Enter street / locality.').max(180),
  landmark: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2, 'Enter city name.').max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be exactly 6 digits.'),
});

router.get('/', (req, res) => {
  const addresses = store.getData().addresses.filter((a) => a.userId === req.user.id);
  res.json({ addresses });
});

router.post('/', (req, res, next) => {
  try {
    const parsed = addressSchema.parse(req.body);
    const data = store.getData();
    const address = {
      id: `addr-${crypto.randomUUID()}`,
      userId: req.user.id,
      ...parsed,
      createdAt: new Date().toISOString(),
    };
    data.addresses.unshift(address);
    store.persist();
    return res.status(201).json({ address });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', (req, res, next) => {
  try {
    const parsed = addressSchema.parse(req.body);
    const data = store.getData();
    const address = data.addresses.find(
      (a) => a.id === req.params.id && a.userId === req.user.id
    );
    if (!address) {
      return res.status(404).json({ error: 'Address not found.' });
    }
    Object.assign(address, parsed);
    store.persist();
    return res.json({ address });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', (req, res) => {
  const data = store.getData();
  const idx = data.addresses.findIndex(
    (a) => a.id === req.params.id && a.userId === req.user.id
  );
  if (idx === -1) {
    return res.status(404).json({ error: 'Address not found.' });
  }
  data.addresses.splice(idx, 1);
  store.persist();
  return res.json({ success: true });
});

module.exports = router;
