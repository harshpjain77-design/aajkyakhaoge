const { computeAllInItemPrice } = require('./campusBilling');

const STOP_WORDS = new Set([
  'i', 'want', 'need', 'me', 'a', 'an', 'the', 'for', 'under', 'below', 'less', 'than',
  'within', 'max', 'rs', 'inr', 'rupees', 'rupee', 'budget', 'meal', 'dinner', 'lunch',
  'food', 'eat', 'something', 'with', 'in', 'my', 'show', 'give', 'suggest', 'find',
  'and', 'or', 'of', 'to', 'please', 'pls', 'any',
]);

function parseBudgetQuery(rawQuery = '') {
  const text = String(rawQuery || '').toLowerCase();
  let diet = 'any';

  if (/\b(non[- ]?veg|chicken|egg|mutton|meat)\b/.test(text)) {
    diet = 'non-veg';
  } else if (/\b(veg|vegetarian|pure veg|paneer|dal|rajma|dosa|idli)\b/.test(text)) {
    diet = 'veg';
  }

  let budget = null;
  const priceMatch = text.match(/(?:under|below|<=|less than|within|max|upto|up to)?\s*₹?\s*(\d{2,4})/);
  if (priceMatch) {
    const val = Number(priceMatch[1]);
    if (val >= 50 && val <= 1000) budget = val;
  }

  const wantsHighProtein = /\b(protein|gym|chicken|egg|paneer|fit)\b/.test(text);
  const wantsLight = /\b(light|mild|easy|quick|snack)\b/.test(text);
  const wantsFilling = /\b(filling|heavy|combo|biryani|meal|hungry|thali)\b/.test(text);

  const keywords = text
    .replace(/₹|\d+|<=|>=/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && w !== 'veg' && w !== 'non');

  return {
    diet,
    budget,
    wantsHighProtein,
    wantsLight,
    wantsFilling,
    keywords,
  };
}

/**
 * Deterministic 4-step Budget Buddy logic (matches Page 5 of Campus Drop PDF):
 * 1. Apply hard filters first: diet, open slot, stock, all-in price within budget.
 * 2. Rank by student preference, value, and on-time record.
 * 3. Return top 3 options with an honest one-line reason.
 * 4. NEVER invent price/availability and NEVER auto-add to cart.
 */
function recommendBudgetMeals({
  items,
  slot,
  query = '',
  dietOverride,
  budgetOverride,
  mood = 'any',
  stockOverrides = {},
  itemRatings = {},
  pricingContext = null,
}) {
  const parsed = parseBudgetQuery(query);
  const diet = dietOverride && dietOverride !== 'auto' ? dietOverride : parsed.diet;
  const maxBudget =
    budgetOverride !== undefined && budgetOverride !== null && Number(budgetOverride) > 0
      ? Number(budgetOverride)
      : parsed.budget || 150;

  const studentFee = slot?.studentFee ?? 7;
  const soloFee = slot?.soloDeliveryRef ?? 30;
  const gstRate = slot?.gstRate ?? 0.05;
  const isPickup = pricingContext?.fulfillmentMethod === 'PICKUP';
  const slotIsOpen = isPickup ? true : Boolean(slot?.isOpen);

  if (!slotIsOpen) {
    return {
      parsedQuery: { diet, maxBudget, mood, keywords: parsed.keywords },
      slotOpen: false,
      totalMatches: 0,
      fewOptionsUnderBudget: true,
      filterStats: {
        totalChecked: items.length,
        outOfStock: 0,
        filteredByDiet: 0,
        overBudget: 0,
        matched: 0,
      },
      suggestions: [],
      allSuggestions: [],
      closestAlternatives: [],
      message: isPickup
        ? 'No meals available right now.'
        : 'This drop slot is locked. Switch to an open slot, pick Self-pickup, or enable Demo Open Mode.',
    };
  }

  // Step 1: Hard filters ONLY — real prices, real stock, real diet, live fulfilment + surcharges
  const hardFiltered = [];
  const overBudgetEligible = [];
  const filterStats = {
    totalChecked: items.length,
    outOfStock: 0,
    filteredByDiet: 0,
    overBudget: 0,
    matched: 0,
  };

  for (const item of items) {
    const remainingStock =
      stockOverrides[item.id] !== undefined ? stockOverrides[item.id] : item.stock;
    if (remainingStock <= 0) {
      filterStats.outOfStock += 1;
      continue;
    }

    if (diet === 'veg' && !item.veg) {
      filterStats.filteredByDiet += 1;
      continue;
    }
    if (diet === 'non-veg' && item.veg) {
      filterStats.filteredByDiet += 1;
      continue;
    }

    const priceBreakdown = pricingContext
      ? computeAllInItemPrice(item.price, pricingContext, gstRate)
      : computeAllInItemPrice(item.price, studentFee, gstRate);
    const soloAllIn = computeAllInItemPrice(item.price, soloFee, gstRate).allInTotal;
    priceBreakdown.soloAllInTotal = soloAllIn;
    priceBreakdown.dropSavings = Math.max(0, soloAllIn - priceBreakdown.allInTotal);

    if (priceBreakdown.allInTotal <= maxBudget) {
      hardFiltered.push({ item, remainingStock, priceBreakdown });
    } else {
      filterStats.overBudget += 1;
      overBudgetEligible.push({ item, remainingStock, priceBreakdown });
    }
  }
  filterStats.matched = hardFiltered.length;

  // Step 2: Score & rank by preference match + value-for-money + verified ratings + on-time record
  const scored = hardFiltered.map(({ item, remainingStock, priceBreakdown }) => {
    let score = 0;
    const reasons = [];

    const haystack = `${item.name} ${item.category} ${item.description} ${(item.tags || []).join(' ')} ${item.restaurantCuisine}`.toLowerCase();
    const matchedKeywords = parsed.keywords.filter((kw) => haystack.includes(kw));
    if (matchedKeywords.length > 0) {
      score += matchedKeywords.length * 14;
      reasons.push(`matches "${matchedKeywords[0]}"`);
    }

    if ((parsed.wantsHighProtein || mood === 'protein') && item.protein === 'High') {
      score += 22;
      reasons.push('high-protein pick');
    }
    if ((parsed.wantsLight || mood === 'light') && (item.tags || []).includes('light')) {
      score += 20;
      reasons.push('light & easy meal');
    }
    if ((parsed.wantsFilling || mood === 'filling') && (item.tags || []).includes('filling')) {
      score += 18;
      reasons.push('filling campus favorite');
    }
    if (mood === 'fastest') {
      score += Math.round((item.onTimeRate - 80) * 2.2);
      if (item.onTimeRate >= 93) reasons.unshift(`${item.onTimeRate}% on-time`);
    }

    // Value headroom on tight budgets vs surfacing fuller meals when the student raises their budget
    const saved = maxBudget - priceBreakdown.allInTotal;
    if (maxBudget <= 150) {
      score += Math.min(18, Math.round(saved * 0.35));
      if (saved >= 20) {
        reasons.push(`saves ₹${saved} under budget`);
      }
    } else {
      const budgetRatio = maxBudget > 0 ? priceBreakdown.allInTotal / maxBudget : 0;
      score += Math.round(budgetRatio * 28);
      if (priceBreakdown.allInTotal > 150) {
        reasons.unshift(`unlocked under ₹${maxBudget}`);
      } else if (saved >= 20) {
        reasons.push(`saves ₹${saved} under budget`);
      }
    }

    // On-time reliability
    score += Math.round((item.onTimeRate - 85) * 1.2);
    if (item.onTimeRate >= 96 && reasons.length < 2) {
      reasons.push(`${item.onTimeRate}% on-time kitchen`);
    }

    // Verified student order rating boost
    const ratingInfo = itemRatings[item.id];
    if (ratingInfo && ratingInfo.count > 0) {
      score += Math.min(12, ratingInfo.count);
      if (reasons.length < 2) {
        reasons.push(`${ratingInfo.count} verified drop orders`);
      }
    }

    const reasonText =
      reasons.length > 0
        ? `₹${priceBreakdown.allInTotal} all-in — ${reasons.slice(0, 2).join(', ')}.`
        : `₹${priceBreakdown.allInTotal} all-in from ${item.restaurantName} (${item.onTimeRate}% on-time).`;

    return {
      id: item.id,
      partnerId: item.partnerId,
      restaurantName: item.restaurantName,
      name: item.name,
      category: item.category,
      veg: item.veg,
      protein: item.protein,
      spice: item.spice,
      image: item.image,
      description: item.description,
      onTimeRate: item.onTimeRate,
      remainingStock,
      priceBreakdown,
      score,
      reason: reasonText,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return maxBudget > 150
      ? b.priceBreakdown.allInTotal - a.priceBreakdown.allInTotal
      : a.priceBreakdown.allInTotal - b.priceBreakdown.allInTotal;
  });

  // Step 3: Return strictly top 3 options (never invent unavailable dishes!)
  const top3 = scored.slice(0, 3);
  const fewOptionsUnderBudget = top3.length < 3;

  // Main risk mitigation: if fewer than 3 options fit under budget, show closest in-stock diet-matching alternatives clearly marked.
  const closestNeeded = Math.max(0, 3 - top3.length);
  const closestAlternatives =
    closestNeeded > 0
      ? overBudgetEligible
          .map(({ item, remainingStock, priceBreakdown }) => {
            const overBudgetBy = priceBreakdown.allInTotal - maxBudget;
            return {
              id: item.id,
              partnerId: item.partnerId,
              restaurantName: item.restaurantName,
              name: item.name,
              category: item.category,
              veg: item.veg,
              protein: item.protein,
              spice: item.spice,
              image: item.image,
              description: item.description,
              onTimeRate: item.onTimeRate,
              remainingStock,
              priceBreakdown,
              score: 0,
              isClosestAlternative: true,
              overBudgetBy,
              reason: `₹${priceBreakdown.allInTotal} all-in — ₹${overBudgetBy} over your ₹${maxBudget} budget (closest in-stock match from ${item.restaurantName}).`,
            };
          })
          .sort((a, b) => a.overBudgetBy - b.overBudgetBy || b.onTimeRate - a.onTimeRate)
          .slice(0, closestNeeded)
      : [];

  let message;
  if (top3.length >= 3) {
    message = `Found ${scored.length} in-stock match${scored.length === 1 ? '' : 'es'} under ₹${maxBudget} all-in (food + ₹${studentFee} drop fee + GST). Tap Confirm & Add — nothing is ordered without a tap.`;
  } else if (top3.length > 0) {
    message = `Only ${top3.length} in-stock ${diet === 'any' ? '' : diet + ' '}option${top3.length === 1 ? '' : 's'} fit within ₹${maxBudget} all-in. Showing ${closestAlternatives.length} closest option${closestAlternatives.length === 1 ? '' : 's'} clearly marked above budget below.`;
  } else if (closestAlternatives.length > 0) {
    message = `No ${diet === 'any' ? '' : diet + ' '}options fit within ₹${maxBudget} all-in right now. Here are the ${closestAlternatives.length} closest in-stock options (clearly marked over budget).`;
  } else {
    message = `No ${diet === 'any' ? '' : diet + ' '}meals currently available for this slot.`;
  }

  const fulfillmentText = isPickup
    ? 'Self-pickup (₹0 drop fee + GST)'
    : pricingContext?.fulfillmentMethod === 'DELIVERY'
    ? `Individual delivery (₹${(pricingContext.baseDropFee || 39) + (pricingContext.distanceFee || 0) + (pricingContext.timeFee || 0) + (pricingContext.demandFee || 0) + (pricingContext.platformFee || 6)} charges + GST)`
    : pricingContext
    ? `${pricingContext.hostelName || 'Scheduled campus / PG drop'} (₹${(pricingContext.baseDropFee || 0) + (pricingContext.distanceFee || 0) + (pricingContext.timeFee || 0) + (pricingContext.demandFee || 0)} charges + GST)`
    : `₹${studentFee} drop fee + GST`;

  if (top3.length >= 3) {
    message = `Found ${scored.length} in-stock match${scored.length === 1 ? '' : 'es'} under ₹${maxBudget} all-in (${fulfillmentText}). Tap Confirm & Add — nothing is ordered without a tap.`;
  } else if (top3.length > 0) {
    message = `Only ${top3.length} in-stock ${diet === 'any' ? '' : diet + ' '}option${top3.length === 1 ? '' : 's'} fit within ₹${maxBudget} all-in (${fulfillmentText}). Showing ${closestAlternatives.length} closest option${closestAlternatives.length === 1 ? '' : 's'} clearly marked above budget below.`;
  } else if (closestAlternatives.length > 0) {
    message = `No ${diet === 'any' ? '' : diet + ' '}options fit within ₹${maxBudget} all-in (${fulfillmentText}). Here are the ${closestAlternatives.length} closest in-stock options (clearly marked over budget).`;
  } else {
    message = `No ${diet === 'any' ? '' : diet + ' '}meals currently available for this slot.`;
  }

  return {
    parsedQuery: { diet, maxBudget, mood, keywords: parsed.keywords },
    slotOpen: true,
    totalMatches: scored.length,
    pricingFactors: pricingContext || null,
    fewOptionsUnderBudget,
    filterStats,
    suggestions: top3,
    allSuggestions: scored,
    closestAlternatives,
    message,
  };
}

module.exports = {
  parseBudgetQuery,
  recommendBudgetMeals,
};
