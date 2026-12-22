const { nodeEnv, isProd } = require('../config/env');

// Demo mode shows one-time codes on screen, enables demo logins and auto-publishes a sample kitchen.
// It is off in production unless someone turns it on deliberately.
const demoMode = process.env.GHAR_DEMO_MODE ? process.env.GHAR_DEMO_MODE === 'true' : !isProd;

// Every number here is a prototype setting from the feature guide, not confirmed policy.
const SETTINGS = {
  // How a meal reaches the student, and what it costs on top of the food.
  fees: { DROP: Number(process.env.GHAR_FEE ?? 7), PICKUP: 0, DELIVERY: 30 },
  commissionPct: 20,
  minVoters: 5,
  minRankedItems: 3,
  voteHalfLifeDays: 45,
  lateNightFrom: '21:00',
  holdMinutes: 5,
  gateWaitMinutes: 15,
  publishAheadDays: 2,
  maxItemsPerMenu: 8,
  nearbyKm: 5,
  badges: [[1, 'First taste'], [5, 'Regular'], [15, 'Food guide']],
};

const ALL_SLOTS = [
  { id: 'breakfast', label: 'Breakfast', cutoff: '07:30', drop: '08:30' },
  { id: 'lunch', label: 'Lunch', cutoff: '11:30', drop: '12:30' },
  { id: 'dinner', label: 'Dinner', cutoff: '19:30', drop: '20:30' },
  { id: 'late-night', label: 'Late night', cutoff: '21:15', drop: '22:00' },
];
// Set GHAR_SLOTS=dinner to run the narrow first pilot the guide recommends.
const enabled = (process.env.GHAR_SLOTS || ALL_SLOTS.map((s) => s.id).join(',')).split(',').map((s) => s.trim());
const SLOT_TYPES = ALL_SLOTS.filter((s) => enabled.includes(s.id));

module.exports = {
  nodeEnv,
  demoMode,
  SETTINGS,
  SLOT_TYPES,
  opsPasscode: process.env.OPS_PASSCODE || (demoMode ? 'ops-demo' : ''),
};
