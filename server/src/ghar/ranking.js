const METRIC = { budget: 'worth', filling: 'filling', lateNight: 'reorder' };
const QUESTIONS = ['worth', 'filling', 'reorder'];

/**
 * votes: [{ dishId, worth, filling, reorder, weight }], already limited to one campus and one vote per student.
 * Percentages shown to students are plain counts. Weights (recent votes count more) only affect the order.
 */
function aggregateVotes(votes) {
  const byDish = new Map();
  for (const v of votes) {
    if (!byDish.has(v.dishId)) {
      byDish.set(v.dishId, { voters: 0, ...Object.fromEntries(QUESTIONS.map((q) => [q, { yes: 0, total: 0, yesW: 0, totalW: 0 }])) });
    }
    const agg = byDish.get(v.dishId);
    const w = v.weight ?? 1;
    agg.voters += 1;
    for (const q of QUESTIONS) {
      if (typeof v[q] !== 'boolean') continue; // a skipped question counts for nothing
      agg[q].total += 1;
      agg[q].totalW += w;
      if (v[q]) {
        agg[q].yes += 1;
        agg[q].yesW += w;
      }
    }
  }
  return byDish;
}

const share = (m) => (m.totalW ? Number((m.yesW / m.totalW).toFixed(6)) : 0);
const percent = (m) => (m.total ? Math.round((m.yes / m.total) * 100) : null);

/** Ties: would-reorder share, then number of voters, then a stable id. */
function rankDishes(dishes, stats, list, minVoters) {
  const metric = METRIC[list];
  return dishes
    .filter((d) => stats.has(d.dishId) && stats.get(d.dishId)[metric].total >= minVoters)
    .sort((a, b) => {
      const A = stats.get(a.dishId);
      const B = stats.get(b.dishId);
      return share(B[metric]) - share(A[metric])
        || share(B.reorder) - share(A.reorder)
        || B[metric].total - A[metric].total
        || a.dishId.localeCompare(b.dishId);
    })
    .map((d) => ({ ...d, metric, percent: percent(stats.get(d.dishId)[metric]), voters: stats.get(d.dishId)[metric].total }));
}

module.exports = { aggregateVotes, rankDishes, percent, QUESTIONS };
