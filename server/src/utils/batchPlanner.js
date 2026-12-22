const { calculateContributionModel } = require('./campusBilling');

const MAX_BAGS_PER_TRIP = 10;

// Thermal classes informed by food-delivery shelf-life & temperature-abuse research
const THERMAL_META = {
  INSULATED_HOT: {
    label: 'Hot Hold (Insulated Bag)',
    maxTransitMins: 40,
    packPriority: 1, // pack first, sealed thermal sleeve
  },
  CRISP_SENSITIVE: {
    label: 'Crisp-Sensitive (Pack Last)',
    maxTransitMins: 22,
    packPriority: 3, // pack last in vented foil box to prevent sogginess
  },
  AMBIENT_STABLE: {
    label: 'Stable / Warm',
    maxTransitMins: 45,
    packPriority: 2,
  },
};

function subtractMinsFromTimeLabel(timeLabel, minusMins) {
  // e.g. "8:10 PM" - 18 => "7:52 PM"
  const match = String(timeLabel || '').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return timeLabel;
  let hours = Number(match[1]) % 12;
  const mins = Number(match[2]);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM') hours += 12;
  let total = hours * 60 + mins - minusMins;
  total = ((total % 1440) + 1440) % 1440;
  const outH24 = Math.floor(total / 60);
  const outM = total % 60;
  const outAmPm = outH24 >= 12 ? 'PM' : 'AM';
  const outH12 = outH24 % 12 === 0 ? 12 : outH24 % 12;
  return `${outH12}:${String(outM).padStart(2, '0')} ${outAmPm}`;
}

function getItemThermalMeta(item, allItemsMap) {
  const catalog = allItemsMap.get(item.itemId);
  const cls =
    item.thermalClass ||
    catalog?.thermalClass ||
    (/dosa|roll|fries|vada|samosa/i.test(item.name) ? 'CRISP_SENSITIVE' : 'INSULATED_HOT');
  return { thermalClass: cls, ...(THERMAL_META[cls] || THERMAL_META.INSULATED_HOT) };
}

/**
 * Spatial-temporal batch consolidation planner:
 * - Clusters orders by Slot + Hostel Cluster (minimizes detour & rider idle time)
 * - Auto-splits trips when total bags > MAX_BAGS_PER_TRIP (prevents crushing/delays)
 * - Generates one consolidated kitchen batch ticket per partner with staggered start-cook times
 * - Flags CRISP_SENSITIVE items to be packed last for thermal/texture preservation
 */
function buildBatchPlan({ slots, hostels, partners, seedBatches = [], liveOrders = [], maxBagsPerTrip = MAX_BAGS_PER_TRIP }) {
  const allItemsMap = new Map();
  const partnerMap = new Map();
  for (const p of partners) {
    partnerMap.set(p.id, p);
    for (const item of p.items) {
      allItemsMap.set(item.id, { ...item, partnerId: p.id, restaurantName: p.name, prepLeadMins: p.prepLeadMins });
    }
  }
  const hostelMap = new Map(hostels.map((h) => [h.id, h]));

  // Normalize synthetic seeded batches + real live orders into unified demand units
  const demandRecords = [];

  for (const sb of seedBatches) {
    const partner = partnerMap.get(sb.restaurantId);
    const hostel = hostelMap.get(sb.hostelId);
    if (!partner || !hostel) continue;
    const sampleItem = partner.items[0];
    for (let i = 0; i < sb.orderCount; i += 1) {
      demandRecords.push({
        orderId: `${sb.id}-${i + 1}`,
        slotId: sb.slotId,
        hostelId: hostel.id,
        hostelName: hostel.name,
        cluster: hostel.cluster,
        partnerId: partner.id,
        restaurantName: partner.name,
        prepLeadMins: partner.prepLeadMins,
        bagCount: 1,
        items: [{ itemId: sampleItem.id, name: sampleItem.name, quantity: 1, thermalClass: sampleItem.thermalClass }],
        isSeeded: true,
      });
    }
  }

  for (const o of liveOrders) {
    if (o.status === 'CANCELLED') continue;
    const hostel = hostelMap.get(o.hostel.id) || o.hostel;
    const partnerIds = [...new Set((o.items || []).map((i) => i.partnerId || 'cp-haldirams'))];
    const maxPrep = Math.max(
      14,
      ...partnerIds.map((pid) => partnerMap.get(pid)?.prepLeadMins || 18)
    );
    demandRecords.push({
      orderId: o.id,
      slotId: o.slotId,
      hostelId: hostel.id,
      hostelName: hostel.name,
      cluster: hostel.cluster || 'North Cluster',
      partnerId: partnerIds[0],
      restaurantName: (o.restaurants || []).join(', '),
      prepLeadMins: maxPrep,
      bagCount: Math.max(1, (o.items || []).reduce((s, i) => s + i.quantity, 0)),
      items: o.items || [],
      bagCode: o.bagCode,
      isSeeded: false,
    });
  }

  const trips = [];
  const kitchenTickets = [];
  const slotClusterSummary = [];

  for (const slot of slots) {
    const slotOrders = demandRecords.filter((d) => d.slotId === slot.id);
    const clusters = [...new Set(slotOrders.map((d) => d.cluster))];

    // Kitchen Batch Tickets for this slot (1 consolidated ticket per partner kitchen!)
    const partnerAgg = new Map();
    for (const ord of slotOrders) {
      for (const item of ord.items) {
        const meta = getItemThermalMeta(item, allItemsMap);
        const catalog = allItemsMap.get(item.itemId);
        const pid = item.partnerId || catalog?.partnerId || ord.partnerId;
        const pInfo = partnerMap.get(pid);
        if (!partnerAgg.has(pid)) {
          partnerAgg.set(pid, {
            slotId: slot.id,
            slotLabel: slot.label,
            partnerId: pid,
            restaurantName: pInfo?.name || ord.restaurantName,
            prepLeadMins: pInfo?.prepLeadMins || 18,
            startCookingAt: subtractMinsFromTimeLabel(slot.dispatchTime, (pInfo?.prepLeadMins || 18) + 6),
            packBy: subtractMinsFromTimeLabel(slot.dispatchTime, 4),
            totalUnits: 0,
            itemsMap: new Map(),
            hasCrispSensitive: false,
          });
        }
        const ticket = partnerAgg.get(pid);
        const qty = item.quantity || 1;
        ticket.totalUnits += qty;
        if (meta.thermalClass === 'CRISP_SENSITIVE') ticket.hasCrispSensitive = true;
        const curr = ticket.itemsMap.get(item.name) || {
          name: item.name,
          quantity: 0,
          thermalClass: meta.thermalClass,
          packPriority: meta.packPriority,
          packInstruction: meta.label,
        };
        curr.quantity += qty;
        ticket.itemsMap.set(item.name, curr);
      }
    }

    for (const ticket of partnerAgg.values()) {
      kitchenTickets.push({
        slotId: ticket.slotId,
        slotLabel: ticket.slotLabel,
        partnerId: ticket.partnerId,
        restaurantName: ticket.restaurantName,
        prepLeadMins: ticket.prepLeadMins,
        startCookingAt: ticket.startCookingAt,
        packBy: ticket.packBy,
        totalUnits: ticket.totalUnits,
        hasCrispSensitive: ticket.hasCrispSensitive,
        items: Array.from(ticket.itemsMap.values()).sort((a, b) => a.packPriority - b.packPriority),
      });
    }

    // Cluster grouping + auto-splitting trips above MAX_BAGS_PER_TRIP
    for (const cluster of clusters) {
      const clusterOrders = slotOrders.filter((d) => d.cluster === cluster);
      const chunks = [];
      let currentChunk = [];
      let currentBags = 0;

      for (const ord of clusterOrders) {
        if (currentChunk.length > 0 && currentBags + ord.bagCount > maxBagsPerTrip) {
          chunks.push({ orders: currentChunk, bagCount: currentBags });
          currentChunk = [];
          currentBags = 0;
        }
        currentChunk.push(ord);
        currentBags += ord.bagCount;
      }
      if (currentChunk.length > 0) {
        chunks.push({ orders: currentChunk, bagCount: currentBags });
      }

      const totalOrders = clusterOrders.length;
      const splitCount = chunks.length;

      slotClusterSummary.push({
        slotId: slot.id,
        slotLabel: slot.label,
        cluster,
        totalOrders,
        tripCount: splitCount,
        splitRequired: splitCount > 1,
        hotKitchenIds: [...new Set(clusterOrders.map((o) => o.partnerId))],
        status: totalOrders >= 5 ? 'LAUNCH_GATE_MET' : totalOrders >= 3 ? 'BREAK_EVEN_MET' : 'BUILDING_BATCH',
        contributionPerOrder: calculateContributionModel({ ordersPerTrip: Math.max(1, totalOrders) }).swiggyContribution,
      });

      chunks.forEach((chunk, idx) => {
        const pickupKitchens = [...new Set(chunk.orders.map((o) => o.restaurantName))];
        const dropGates = [...new Set(chunk.orders.map((o) => o.hostelName))];
        const hasCrisp = chunk.orders.some((o) =>
          o.items.some((i) => getItemThermalMeta(i, allItemsMap).thermalClass === 'CRISP_SENSITIVE')
        );
        const estTransitMins = 12 + pickupKitchens.length * 4 + (dropGates.length - 1) * 4;
        const thermalRisk =
          hasCrisp && estTransitMins > 22
            ? 'WATCH_CRISP'
            : estTransitMins > 35
            ? 'SPLIT_RECOMMENDED'
            : 'THERMAL_SAFE';

        trips.push({
          tripId: `TRIP-${slot.mealType.slice(0, 1)}-${cluster.slice(0, 1).toUpperCase()}${idx + 1}`,
          slotId: slot.id,
          slotLabel: slot.label,
          cluster,
          tripIndex: idx + 1,
          totalTripsInCluster: splitCount,
          orderCount: chunk.orders.length,
          bagCount: chunk.bagCount,
          maxBags: maxBagsPerTrip,
          dispatchTime: slot.dispatchTime,
          dropTime: slot.dropTime,
          pickupSequence: pickupKitchens,
          dropSequence: dropGates,
          estTransitMins,
          thermalRisk,
          hasCrispSensitive: hasCrisp,
          contributionPerOrder: calculateContributionModel({ ordersPerTrip: Math.max(1, chunk.orders.length) }).swiggyContribution,
        });
      });
    }
  }

  return {
    maxBagsPerTrip,
    trips,
    kitchenTickets: kitchenTickets.sort((a, b) => b.prepLeadMins - a.prepLeadMins),
    slotClusterSummary,
  };
}

const HOSTEL_DROP_MITIGATIONS = [
  {
    failureMode: 'Hostel basement cell-signal dead zones kill OTP loading',
    solution: 'Offline-ready cached Bag Code pass stored locally in the student browser + deterministic QR SVG pass.',
    impact: 'Zero gate stalls during poor network.',
  },
  {
    failureMode: 'Soggy dosa / cold food from multi-kitchen wait mismatch',
    solution: 'Staggered kitchen Start-Cooking timestamps + pack-last rule for CRISP_SENSITIVE items.',
    impact: 'Protects texture and 60°C+ hot-hold window.',
  },
  {
    failureMode: 'Rigid electronic lockers jam with odd bags or power cuts',
    solution: 'Manned hostel-gate drop desk with labeled shelf racks (Rack A/B/C) & tamper-evident bag seals.',
    impact: 'Handles any box shape with zero IoT downtime.',
  },
  {
    failureMode: 'Over-batching slows rider & crushes meals past safe transit',
    solution: 'Auto-split engine caps trips at 10 bags/rider and monitors thermal-transit risk per trip.',
    impact: 'Prevents late-drop refunds & rating collapse.',
  },
  {
    failureMode: 'Student stuck in lab/class misses the 10-min gate window',
    solution: 'Shareable 1-time Proxy Pickup PIN for a roommate + structured Missed-Pickup support ticket flow.',
    impact: 'Lower waste & higher handover completion.',
  },
];

module.exports = {
  MAX_BAGS_PER_TRIP,
  THERMAL_META,
  subtractMinsFromTimeLabel,
  buildBatchPlan,
  HOSTEL_DROP_MITIGATIONS,
};
