const IST = 'Asia/Kolkata';
export const time = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST }).toUpperCase();
const isoDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: IST });

export function day(date, now = Date.now()) {
  if (date === isoDay(now)) return 'Today';
  if (date === isoDay(now + 864e5)) return 'Tomorrow';
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: IST });
}

export function countdown(ms) {
  const m = Math.max(0, Math.floor(ms / 6e4));
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m >= 1 ? `${m} min` : 'under a minute';
}

export const DIET = { veg: 'Veg', egg: 'Contains egg', 'non-veg': 'Non-veg', unspecified: 'Diet not confirmed' };

export const STATUS = {
  PLACED: 'Placed', LOCKED: 'Locked in', PREPARING: 'Being prepared', READY: 'Ready', PICKED_UP: 'On the way', DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled', MISSED: 'Not collected', EXPIRED: 'Hold ended',
};
