/**
 * Turns text read from a menu photo into an editable draft.
 * It never guesses: anything uncertain comes back flagged, and an unclear price comes back empty.
 */
const SECTION = /^\W*(?:today'?s?\s+)?(breakfast|lunch|dinner|late[ -]?night|snacks?|nashta)\b\W*(menu|specials?|time)?\W*$/i;
const SLOT_OF = { snacks: 'breakfast', snack: 'breakfast', nashta: 'breakfast' };
const NOISE = /^\W*(today'?s?|aaj ka|menu|special|date|day|thank you|welcome|price|items?|rate)\b[^0-9]*$/i;
// "80", "₹80", "Rs. 80/-", "80 rs" at the end of the line
const PRICE = /(₹|rs\.?|inr|[^\w\s.,)/-])?\s*(\d{1,5})(?:\.00?)?\s*(\/-|\/=|rs\.?|₹|only)?\s*$/i;
const TWO_PRICES = /\d{2,4}\s*(?:\/|\||,|-|–|\s)\s*(?:rs\.?|₹)?\s*\d{2,4}\s*(\/-)?\s*$/i;

const LOW_CONFIDENCE = 75;
const MIN_PRICE = 10;
const MAX_PRICE = 400;

function cleanName(raw) {
  return raw
    .replace(/^[\s\-–—•*·.>)]+/, '')
    .replace(/^\d{1,2}\s*[.)]\s+/, '')
    .replace(/[\s\-–—:=._~|@₹]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLine({ text, confidence = 100, priceConfidence = confidence }) {
  const flags = [];
  const two = TWO_PRICES.test(text);
  const m = text.match(PRICE);
  let price = null;
  let name = text;

  if (two) {
    name = text.replace(/[\s₹]*(rs\.?)?\s*\d{2,4}\s*(\/|\||,|-|–|\s).*$/i, '');
    flags.push('More than one price found. Enter the right one.');
  } else if (m && m.index > 0) {
    name = text.slice(0, m.index);
    const value = Number(m[2]);
    const symbolSeen = /₹|rs|inr/i.test(m[1] || '') || Boolean(m[3]);
    if (value < MIN_PRICE || value > MAX_PRICE) {
      flags.push(`Price was read as ${value}, which looks wrong. Enter it again.`);
    } else {
      price = value;
      // OCR often reads a handwritten ₹ as a 2, 3 or 7 stuck to the front of the price.
      if (!symbolSeen && /^[237]\d{2}$/.test(m[2])) {
        flags.push(`Check the price: ₹${value} could be ₹${m[2].slice(1)}.`);
      }
      if (priceConfidence < LOW_CONFIDENCE) flags.push('The price was hard to read. Please check it.');
    }
  } else {
    flags.push('No price found. Enter one.');
  }

  name = cleanName(name);
  if (confidence < LOW_CONFIDENCE) flags.push('The name was hard to read. Please check it.');
  return { name, price, flags };
}

function parseMenuLines(lines) {
  const items = [];
  let section = null;
  for (const line of lines) {
    for (const part of String(line.text || '').split(/[;\n]/)) {
      const text = part.trim();
      if (!text) continue;
      const heading = text.match(SECTION);
      if (heading) {
        section = heading[1].toLowerCase().replace(/\s/, '-');
        section = SLOT_OF[section] || section;
        continue;
      }
      if (NOISE.test(text)) continue;
      const item = parseLine({ ...line, text });
      if ((item.name.match(/\p{L}/gu) || []).length < 3) continue;
      items.push({ ...item, section });
    }
  }
  // Lines above the first heading with no price are the kitchen's own name or a greeting.
  const firstHeading = items.findIndex((i) => i.section);
  return firstHeading > 0 ? items.filter((i, n) => n >= firstHeading || i.price) : items;
}

module.exports = { parseMenuLines };
