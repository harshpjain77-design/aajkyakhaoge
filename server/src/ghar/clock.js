// Slot times are Indian wall-clock times wherever the server runs.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const clock = {
  now: () => Date.now(), // replaced in tests
  today: () => clock.dateOf(clock.now()),
  dateOf: (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10),
  addDays: (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10),
  at: (date, hhmm) => Date.parse(`${date}T${hhmm}:00+05:30`),
  iso: () => new Date(clock.now()).toISOString(),
};

module.exports = clock;
