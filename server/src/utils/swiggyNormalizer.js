/**
 * Defensive normalizer for live Swiggy Food MCP responses (`https://mcp.swiggy.com/food`).
 * Handles both Swiggy's compact MCP schema (`restaurant`, `categories`, `totalCategories`, `page`, `hasMore`)
 * and classic nested `.info` / `.card.info` / text-only shapes.
 */

function toRupees(val, explicitRupee = false) {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'string') {
    const cleaned = Number(val.replace(/[^\d.]/g, ''));
    if (Number.isNaN(cleaned) || cleaned <= 0) return 0;
    val = cleaned;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    // Swiggy stores internal integer prices in paise (e.g. 24900 => ₹249)
    if (!explicitRupee && val >= 1000) return Math.round(val / 100);
    return Math.round(val);
  }
  return 0;
}

function extractItemPrice(item) {
  if (!item || typeof item !== 'object') return 0;
  const rupeeKeys = ['price_in_rupees', 'priceInRupees', 'priceRs', 'price_rs', 'displayPrice', 'display_price'];
  for (const k of rupeeKeys) {
    const p = toRupees(item[k], true);
    if (p > 0) return p;
  }
  const generalKeys = [
    'finalPrice',
    'final_price',
    'discountedPrice',
    'discounted_price',
    'itemPrice',
    'item_price',
    'price',
    'defaultPrice',
    'default_price',
    'basePrice',
    'base_price',
    'cost',
    'mrp',
    'amount',
    'sellingPrice',
    'selling_price',
  ];
  for (const k of generalKeys) {
    const p = toRupees(item[k], false);
    if (p > 0) return p;
  }
  if (typeof item.priceInfo === 'object' && item.priceInfo) {
    return extractItemPrice(item.priceInfo);
  }
  if (Array.isArray(item.variants) && item.variants.length > 0) {
    return extractItemPrice(item.variants[0]);
  }
  if (Array.isArray(item.variantsV2?.pricingModels) && item.variantsV2.pricingModels.length > 0) {
    return extractItemPrice(item.variantsV2.pricingModels[0]);
  }
  return 0;
}

function resolveImage(obj, width = 400) {
  if (!obj || typeof obj !== 'object') return '';
  const direct = obj.imageUrl || obj.image_url || obj.img_url || obj.image || '';
  if (typeof direct === 'string' && /^https?:\/\//i.test(direct)) return direct;
  const cid = obj.cloudinaryImageId || obj.cloudinary_image_id || obj.imageId || obj.image_id || '';
  if (typeof cid === 'string' && cid.length > 3) {
    return `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_${width}/${cid}`;
  }
  return '';
}

function isVegItem(obj) {
  if (!obj || typeof obj !== 'object') return true;
  if (obj.isVeg === 1 || obj.isVeg === true || obj.is_veg === 1 || obj.is_veg === true || obj.veg === true) {
    return true;
  }
  if (obj.isVeg === 0 || obj.isVeg === false || obj.is_veg === 0 || obj.is_veg === false || obj.veg === false) {
    return false;
  }
  const classifier = String(
    obj.itemAttribute?.vegClassifier || obj.vegClassifier || obj.dietary_info || obj.diet || obj.foodType || ''
  ).toUpperCase();
  if (classifier === 'NONVEG' || classifier === 'NON_VEG' || classifier === 'NON-VEG') return false;
  if (classifier === 'VEG') return true;
  const name = String(obj.name || obj.itemName || obj.item_name || '');
  return !/\b(chicken|mutton|fish|prawn|egg|beef|pork|keema|kebab|tandoori chicken|biryani.*chicken)\b/i.test(name);
}

function collectObjects(node, predicate, out = [], seen = new Set(), depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14 || seen.has(node)) return out;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const el of node) collectObjects(el, predicate, out, seen, depth + 1);
    return out;
  }
  const candidate = node.info && typeof node.info === 'object' ? node.info : node;
  if (predicate(candidate)) {
    out.push(candidate);
    return out;
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectObjects(val, predicate, out, seen, depth + 1);
  }
  return out;
}

function normalizeMenuItem(raw, fallbackCategory = '', idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw.card?.info || raw.info || raw.item || raw;
  const name = obj.name || obj.item_name || obj.itemName || obj.dishName || obj.title;
  if (!name || typeof name !== 'string') return null;

  const id = String(obj.id ?? obj.item_id ?? obj.itemId ?? `${fallbackCategory}-${name}-${idx}`).trim();
  const price = extractItemPrice(obj);
  const ratingRaw =
    obj.rating ??
    obj.avgRating ??
    obj.ratings?.aggregatedRating?.rating ??
    obj.itemRating ??
    null;

  return {
    id,
    name: name.trim(),
    description: obj.description || obj.desc || obj.shortDescription || '',
    price,
    veg: isVegItem(obj),
    bestseller: Boolean(obj.isBestseller || obj.bestseller || obj.ribbon?.text),
    rating: ratingRaw && !Number.isNaN(Number(ratingRaw)) ? Number(ratingRaw) : null,
    category: obj.category || obj.categoryName || fallbackCategory || 'Menu',
    image: resolveImage(obj, 320),
    inStock: obj.inStock !== false && obj.in_stock !== false && obj.available !== false,
  };
}

function extractCategoriesFromMenu(data) {
  if (!data || typeof data !== 'object') return [];
  const rawCats =
    (Array.isArray(data.categories) && data.categories) ||
    (Array.isArray(data.data?.categories) && data.data.categories) ||
    (Array.isArray(data.menu?.categories) && data.menu.categories) ||
    [];

  const normalized = [];

  for (const cat of rawCats) {
    if (!cat || typeof cat !== 'object') continue;
    const catName = cat.name || cat.title || cat.category || cat.categoryName || 'Menu';
    const rawItems =
      (Array.isArray(cat.items) && cat.items) ||
      (Array.isArray(cat.dishes) && cat.dishes) ||
      (Array.isArray(cat.itemCards) && cat.itemCards) ||
      (Array.isArray(cat.menuItems) && cat.menuItems) ||
      (Array.isArray(cat.menu_items) && cat.menu_items) ||
      [];

    const items = rawItems
      .map((it, idx) => normalizeMenuItem(it, catName, idx))
      .filter(Boolean);

    if (items.length > 0) {
      normalized.push({ name: catName, items });
    }

    // Handle nested subCategories if present
    const subs = cat.subCategories || cat.sub_categories || cat.categories || [];
    if (Array.isArray(subs)) {
      for (const sub of subs) {
        const subName = sub.name || sub.title || catName;
        const subRaw = sub.items || sub.dishes || sub.itemCards || sub.menuItems || [];
        const subItems = Array.isArray(subRaw)
          ? subRaw.map((it, idx) => normalizeMenuItem(it, subName, idx)).filter(Boolean)
          : [];
        if (subItems.length > 0) {
          normalized.push({ name: subName, items: subItems });
        }
      }
    }
  }

  return normalized;
}

function normalizeMenuPayload(result) {
  const data = result?.data || result?.raw || null;
  let categories = extractCategoriesFromMenu(data);
  const seen = new Set();
  let flatItems = [];

  for (const cat of categories) {
    for (const item of cat.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      flatItems.push(item);
    }
  }

  // Fallback: deep recursive scan if Swiggy used a different container key
  if (flatItems.length === 0 && data) {
    const found = collectObjects(data, (o) => {
      const name = o.name || o.item_name || o.itemName || o.dishName;
      if (!name || typeof name !== 'string') return false;
      const isRest = 'cuisines' in o || 'avgRatingString' in o || 'sla' in o;
      if (isRest) return false;
      return extractItemPrice(o) > 0;
    });
    const catMap = new Map();
    found.forEach((raw, idx) => {
      const item = normalizeMenuItem(raw, raw.category || 'Recommended', idx);
      if (!item || seen.has(item.id)) return;
      seen.add(item.id);
      flatItems.push(item);
      if (!catMap.has(item.category)) catMap.set(item.category, []);
      catMap.get(item.category).push(item);
    });
    categories = Array.from(catMap.entries()).map(([name, items]) => ({ name, items }));
  }

  // Markdown / plain-text fallback
  if (flatItems.length === 0 && result?.text) {
    const lines = result.text.split(/\r?\n/);
    const catItems = [];
    lines.forEach((line, idx) => {
      const match = line.match(/[-*•]?\s*\*?\*?([A-Za-z0-9()&,'\- ]{3,70}?)\*?\*?\s*[—\-:|]\s*(?:₹|Rs\.?\s*)(\d{2,4})/);
      if (match) {
        const name = match[1].trim();
        const price = Number(match[2]);
        if (name && price > 0 && !seen.has(name)) {
          seen.add(name);
          const item = {
            id: `txt-${idx}`,
            name,
            description: '',
            price,
            veg: isVegItem({ name }),
            bestseller: false,
            rating: null,
            category: 'Menu',
            image: '',
            inStock: true,
          };
          catItems.push(item);
          flatItems.push(item);
        }
      }
    });
    if (catItems.length > 0) categories = [{ name: 'Menu', items: catItems }];
  }

  return {
    restaurant: data?.restaurant || null,
    categories,
    items: flatItems,
    totalItems: flatItems.length,
    page: Number(data?.page || 1),
    totalCategories: Number(data?.totalCategories || categories.length),
    hasMore: Boolean(data?.hasMore),
  };
}

function normalizeRestaurantsPayload(result) {
  const data = result?.data || result?.raw || null;
  if (!data) return [];
  const rawList =
    (Array.isArray(data.restaurants) && data.restaurants) ||
    (Array.isArray(data.data?.restaurants) && data.data.restaurants) ||
    collectObjects(data, (o) => {
      const name = o.name || o.restaurant_name || o.restaurantName;
      if (!name || typeof name !== 'string') return false;
      const hasRestSignal =
        'cuisines' in o ||
        'avgRating' in o ||
        'avg_rating' in o ||
        'cloudinaryImageId' in o ||
        'restaurant_id' in o ||
        'restaurantId' in o ||
        'sla' in o ||
        'costForTwo' in o ||
        'areaName' in o;
      const looksLikeDish = 'price' in o && !('cuisines' in o) && !('sla' in o);
      return hasRestSignal && !looksLikeDish;
    });

  const dedup = new Map();
  for (const entry of rawList) {
    const r = entry.info || entry;
    const id = String(r.restaurant_id ?? r.restaurantId ?? r.id ?? r.name).trim();
    if (!id || dedup.has(id)) continue;
    dedup.set(id, {
      id,
      name: r.name || r.restaurant_name || r.restaurantName || 'Restaurant',
      rating: r.avgRating ?? r.avg_rating ?? r.rating ?? null,
      cuisines: Array.isArray(r.cuisines)
        ? r.cuisines.join(', ')
        : typeof r.cuisines === 'string'
        ? r.cuisines
        : '',
      deliveryTime: r.sla?.deliveryTime
        ? `${r.sla.deliveryTime} mins`
        : r.sla?.slaString || r.delivery_time || r.slaString || r.deliveryTime || '',
      costForTwo: r.costForTwo || r.cost_for_two || '',
      area: r.areaName ?? r.area ?? r.locality ?? '',
      image: resolveImage(r, 660),
    });
  }
  return Array.from(dedup.values());
}

function normalizeAddressesPayload(result) {
  const data = result?.data || result?.raw || null;
  const list = [];
  const seen = new Set();

  const addEntry = (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const id =
      raw.address_id ??
      raw.addressId ??
      raw.id ??
      raw._id ??
      null;
    if (!id || raw.cuisines || raw.avgRating) return;
    const sid = String(id).trim();
    if (!sid || seen.has(sid)) return;
    seen.add(sid);
    const label = raw.annotation || raw.label || raw.tag || raw.address_type || raw.addressType || 'Saved Address';
    const text =
      raw.formatted_address ||
      raw.formattedAddress ||
      raw.fullAddress ||
      raw.full_address ||
      raw.address ||
      raw.address_line ||
      raw.addressLine ||
      [raw.flat_no, raw.flatNo, raw.houseNo, raw.street, raw.landmark, raw.area, raw.city, raw.pincode]
        .filter(Boolean)
        .join(', ') ||
      sid;
    list.push({ id: sid, label, text });
  };

  if (data) {
    const direct =
      (Array.isArray(data) && data) ||
      (Array.isArray(data.addresses) && data.addresses) ||
      (Array.isArray(data.data?.addresses) && data.data.addresses) ||
      (Array.isArray(data.items) && data.items) ||
      null;

    if (direct) {
      direct.forEach(addEntry);
    }
    if (list.length === 0) {
      const found = collectObjects(
        data,
        (o) =>
          Boolean(o.address_id || o.addressId || o.id) &&
          !('cuisines' in o) &&
          !('avgRating' in o) &&
          !('price' in o)
      );
      found.forEach(addEntry);
    }
  }

  if (list.length === 0 && result?.text) {
    const regex = /address[_]?id["']?\s*[:=]\s*["']?([A-Za-z0-9_-]{4,64})/gi;
    let match;
    while ((match = regex.exec(result.text)) !== null) {
      const sid = match[1];
      if (!seen.has(sid)) {
        seen.add(sid);
        list.push({ id: sid, label: 'Address', text: sid });
      }
    }
  }

  return list;
}

module.exports = {
  extractItemPrice,
  normalizeAddressesPayload,
  normalizeMenuPayload,
  normalizeRestaurantsPayload,
};
