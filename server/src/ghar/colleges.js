const crypto = require('crypto');
const store = require('../db/store');
const LISTED = require('./colleges.json');
const { fail } = require('./errors');
const { demoMode } = require('./config');

const db = () => store.getData().ghar;
const allColleges = () => [...LISTED, ...db().colleges.filter((c) => c.status === 'APPROVED')];
const findCollege = (id) => allColleges().find((c) => c.id === id) || null;

/** How the place reads everywhere in the app, in the order Swiggy addresses use: name, area, city. */
const placeName = (c) => `${c.name}, ${c.area}`;

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function collegeForEmail(email) {
  const domain = String(email).toLowerCase().split('@')[1] || '';
  const matches = allColleges().flatMap((c) => [...c.emailDomains, ...(demoMode ? [`${c.id}.example`] : [])]
    .filter((d) => domain === d || domain.endsWith(`.${d}`))
    .map((d) => ({ c, length: d.length })));
  // The longest match wins, so goa.bits-pilani.ac.in is Goa rather than Pilani.
  return matches.sort((a, b) => b.length - a.length)[0]?.c || null;
}

/** Finds the college a written address belongs to, for example a saved Swiggy address. */
function collegeInAddress(text) {
  const words = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const has = (s) => words.includes(` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `);
  return allColleges().find((c) => has(c.name) || c.aliases.some((a) => a.length > 2 && has(a)))
    || allColleges().find((c) => has(c.pincode) && has(c.area)) || null;
}

const publicCollege = ({ id, name, area, city, pincode, lat, lng, aliases }) => ({ id, name, area, city, pincode, lat, lng, aliases });

function requestCollege(input) {
  if (allColleges().some((c) => c.emailDomains.includes(input.emailDomain))) fail(409, 'A college with this email domain is already listed.');
  if (db().colleges.filter((c) => c.status === 'PENDING').length >= 200) fail(429, 'Too many requests are waiting. Try again later.');
  db().colleges.push({
    id: `college-${crypto.randomBytes(4).toString('hex')}`,
    name: input.name, area: input.area, city: input.city, pincode: input.pincode,
    lat: input.lat, lng: input.lng, emailDomains: [input.emailDomain], aliases: [], status: 'PENDING',
  });
  store.persist();
}

function reviewCollege(id, status) {
  const c = db().colleges.find((x) => x.id === id) || fail(404, 'College request not found.');
  c.status = status;
  store.persist();
}

module.exports = {
  allColleges, findCollege, placeName, distanceKm, collegeForEmail, collegeInAddress, publicCollege, requestCollege, reviewCollege,
};
