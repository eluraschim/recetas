// Consulta precios y promociones de góndola en vivo desde el servidor en Vercel.
// Cadenas incluidas (7 supermercados de Argentina / AMBA):
// - VTEX: Carrefour, Disco, Jumbo, Vea, Día y ChangoMás (Más Online)
// - Coto Digital: vía Constructor.io si definís COTO_CONSTRUCTOR_KEY en Vercel
// Incluye:
// - Filtro por stock disponible (?inStock=1 por defecto; ?inStock=0 muestra todo)
// - Detección de promociones de góndola (3x2, 2x1, 4x3, 2da al X%, % dto.)
// - Cálculo de precio efectivo por unidad y $/kg o $/L (lista y promocional)
// - Agrupación por EAN o nombre normalizado

const VTEX_STORES = [
  { key: 'carrefour', name: 'Carrefour', baseUrl: 'https://www.carrefour.com.ar' },
  { key: 'disco', name: 'Disco', baseUrl: 'https://www.disco.com.ar' },
  { key: 'jumbo', name: 'Jumbo', baseUrl: 'https://www.jumbo.com.ar' },
  { key: 'vea', name: 'Vea', baseUrl: 'https://www.vea.com.ar' },
  { key: 'dia', name: 'Día', baseUrl: 'https://diaonline.supermercadosdia.com.ar' },
  { key: 'changomas', name: 'ChangoMás', baseUrl: 'https://www.masonline.com.ar' }
];

function extractUnitInfo(name, price) {
  if (!name || !price) return { unitPrice: null, unitLabel: null, amountLabel: null, factor: null };
  const s = String(name).toLowerCase().replace(',', '.');
  const m = s.match(/(\d+(?:\.\d+)?)\s*(ml|cc|l|lt|lts|litro|litros|kg|kilo|kilos|g|gr|grs|gramos)\b/i);
  if (!m) return { unitPrice: null, unitLabel: null, amountLabel: null, factor: null };
  const val = parseFloat(m[1]);
  const rawUnit = m[2].toLowerCase();
  if (!val || val <= 0) return { unitPrice: null, unitLabel: null, amountLabel: null, factor: null };

  if (['ml', 'cc'].includes(rawUnit)) {
    const liters = val / 1000;
    return { unitPrice: Math.round(price / liters), unitLabel: 'L', amountLabel: `${val} ml`, factor: liters };
  }
  if (['l', 'lt', 'lts', 'litro', 'litros'].includes(rawUnit)) {
    return { unitPrice: Math.round(price / val), unitLabel: 'L', amountLabel: `${val} L`, factor: val };
  }
  if (['g', 'gr', 'grs', 'gramos'].includes(rawUnit)) {
    const kg = val / 1000;
    return { unitPrice: Math.round(price / kg), unitLabel: 'kg', amountLabel: `${val} g`, factor: kg };
  }
  if (['kg', 'kilo', 'kilos'].includes(rawUnit)) {
    return { unitPrice: Math.round(price / val), unitLabel: 'kg', amountLabel: `${val} kg`, factor: val };
  }
  return { unitPrice: null, unitLabel: null, amountLabel: null, factor: null };
}

function parsePromoFromText(rawText, basePrice, unitFactor) {
  if (!rawText || !basePrice || basePrice <= 0) return null;
  const text = String(rawText)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  let best = null;
  const consider = (label, minQty, effectivePrice) => {
    if (!effectivePrice || effectivePrice <= 0 || effectivePrice >= basePrice) return;
    if (!best || effectivePrice < best.effectivePrice) {
      best = {
        label,
        raw: String(rawText).slice(0, 90),
        minQty,
        effectivePrice: Math.round(effectivePrice),
        promoUnitPrice: unitFactor ? Math.round(effectivePrice / unitFactor) : null
      };
    }
  };

  // 1) NxM: 3x2, 2x1, 4x3, 6x4, 3 x 2, etc.
  const nxm = text.match(/\b([2-9]|1[0-2])\s*x\s*([1-9]|1[0-1])\b/);
  if (nxm) {
    const buyQty = parseInt(nxm[1], 10);
    const payQty = parseInt(nxm[2], 10);
    if (payQty < buyQty && payQty > 0) {
      consider(`${buyQty}x${payQty}`, buyQty, (basePrice * payQty) / buyQty);
    }
  }

  // 2) "2da al 50%", "2da unidad al 70%", "segunda al 80%"
  const second = text.match(/(?:2da|2º|2°|segunda)\s*(?:unidad\s*)?(?:al\s*)?(\d{1,2})\s*%/);
  if (second) {
    const pct = parseInt(second[1], 10);
    if (pct > 0 && pct <= 100) {
      const eff = (basePrice + basePrice * (1 - pct / 100)) / 2;
      consider(`2da al ${pct}%`, 2, eff);
    }
  }

  // 3) "% llevando N" o "% dto"
  const pctMatch = text.match(/(\d{1,2})\s*%\s*(?:de\s*)?(?:dto|desc|descuento|off)?/);
  if (!best && pctMatch) {
    const pct = parseInt(pctMatch[1], 10);
    if (pct >= 5 && pct <= 75) {
      const qtyMatch = text.match(/llevando\s*(\d{1,2})|(\d{1,2})\s*unid/);
      const minQty = qtyMatch ? parseInt(qtyMatch[1] || qtyMatch[2], 10) : 1;
      consider(`-${pct}%${minQty > 1 ? ` llev. ${minQty}` : ''}`, minQty || 1, basePrice * (1 - pct / 100));
    }
  }

  return best;
}

function extractVtexPromo(offer, basePrice, unitFactor) {
  const candidates = [];
  const pushTeasers = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach(t => {
      if (!t) return;
      const n = t.name || t.Name || t['<Name>k__BackingField'] || '';
      if (n) candidates.push(String(n));
    });
  };
  pushTeasers(offer?.Teasers);
  pushTeasers(offer?.PromotionTeasers);

  // También chequear si el ListPrice es mayor que Price (oferta directa sin teaser)
  const listPrice = Number(offer?.ListPrice || 0);
  let best = null;
  for (const txt of candidates) {
    const parsed = parsePromoFromText(txt, basePrice, unitFactor);
    if (parsed && (!best || parsed.effectivePrice < best.effectivePrice)) {
      best = parsed;
    }
  }
  if (!best && listPrice > basePrice && (listPrice - basePrice) / listPrice >= 0.05) {
    const pct = Math.round(((listPrice - basePrice) / listPrice) * 100);
    best = {
      label: `-${pct}%`,
      raw: `Antes $${Math.round(listPrice)}`,
      minQty: 1,
      effectivePrice: basePrice,
      listPrice: Math.round(listPrice),
      promoUnitPrice: unitFactor ? Math.round(basePrice / unitFactor) : null
    };
  }
  return best;
}

function normalizeNameKey(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 5)
    .join(' ');
}

async function searchVtex(store, query) {
  try {
    const endpoint = `${store.baseUrl}/api/catalog_system/pub/products/search/${encodeURIComponent(query)}?_from=0&_to=11`;
    const r = await fetch(endpoint, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; BuenPlato/1.0)',
        'Accept': 'application/json'
      }
    });
    if (!r.ok) return { key: store.key, name: store.name, error: `HTTP ${r.status}`, items: [] };
    const items = await r.json();
    if (!Array.isArray(items) || !items.length) return { key: store.key, name: store.name, items: [] };

    const parsed = items.map(prod => {
      const sku = prod?.items?.[0];
      const offer = sku?.sellers?.[0]?.commertialOffer;
      const isAvailable = offer?.IsAvailable !== false && (offer?.AvailableQuantity ?? 0) > 0;
      const rawPrice = offer?.Price || offer?.PriceWithoutDiscount || 0;
      const price = rawPrice > 0 ? Math.round(rawPrice) : null;
      if (!price) return null;
      const pName = prod.productName || '';
      const unitInfo = extractUnitInfo(pName, price);
      const promo = extractVtexPromo(offer, price, unitInfo.factor);
      return {
        storeKey: store.key,
        storeName: store.name,
        name: pName,
        brand: prod.brand || '',
        ean: sku?.ean ? String(sku.ean).trim() : '',
        price,
        effectivePrice: promo ? promo.effectivePrice : price,
        promo,
        unitPrice: unitInfo.unitPrice,
        promoUnitPrice: promo ? promo.promoUnitPrice : unitInfo.unitPrice,
        unitLabel: unitInfo.unitLabel,
        amountLabel: unitInfo.amountLabel,
        available: isAvailable,
        link: prod.link || store.baseUrl
      };
    }).filter(Boolean);

    return { key: store.key, name: store.name, items: parsed };
  } catch (err) {
    return { key: store.key, name: store.name, error: String(err), items: [] };
  }
}

async function searchCoto(query) {
  const constructorKey = process.env.COTO_CONSTRUCTOR_KEY;
  const storeId = process.env.COTO_STORE_ID || '200';
  if (!constructorKey) {
    return {
      key: 'coto',
      name: 'Coto',
      note: 'Configurá COTO_CONSTRUCTOR_KEY en Vercel para consultar Coto Digital.',
      items: []
    };
  }

  try {
    const url = `https://ac.cnstrc.com/search/${encodeURIComponent(query)}?key=${encodeURIComponent(constructorKey)}&num_results_per_page=12`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BuenPlato/1.0)' }
    });
    if (!r.ok) return { key: 'coto', name: 'Coto', error: `HTTP ${r.status}`, items: [] };
    const data = await r.json();
    const results = data?.response?.results || [];

    const parsed = results.map(entry => {
      const d = entry.data || {};
      const storePrice = d?.[`precio_lista_${storeId}`] ?? d?.price ?? d?.listPrice ?? null;
      const price = Number(storePrice) > 0 ? Math.round(Number(storePrice)) : null;
      if (!price) return null;
      const stockField = d?.[`stock_${storeId}`];
      const isAvailable =
        d.in_stock !== false &&
        d.available !== false &&
        d.is_available !== false &&
        (stockField === undefined || Number(stockField) > 0);
      const pName = entry.value || d.name || query;
      const unitInfo = extractUnitInfo(pName, price);
      const promoText = d?.[`promo_${storeId}`] || d?.promo_text || d?.discount_text || '';
      const promo = promoText ? parsePromoFromText(promoText, price, unitInfo.factor) : null;
      return {
        storeKey: 'coto',
        storeName: 'Coto',
        name: pName,
        brand: d.brand || '',
        ean: d.ean ? String(d.ean).trim() : '',
        price,
        effectivePrice: promo ? promo.effectivePrice : price,
        promo,
        unitPrice: unitInfo.unitPrice,
        promoUnitPrice: promo ? promo.promoUnitPrice : unitInfo.unitPrice,
        unitLabel: unitInfo.unitLabel,
        amountLabel: unitInfo.amountLabel,
        available: isAvailable,
        link: d.url ? `https://www.cotodigital.com.ar${d.url}` : 'https://www.cotodigital.com.ar'
      };
    }).filter(Boolean);

    return { key: 'coto', name: 'Coto', items: parsed };
  } catch (err) {
    return { key: 'coto', name: 'Coto', error: String(err), items: [] };
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  const q = String(req.query.q || '').trim();
  const onlyInStock = String(req.query.inStock ?? '1') !== '0';
  if (!q) {
    return res.status(400).json({ error: 'Pasá el parámetro ?q=producto' });
  }

  // Cache 1 hora en Vercel Edge para respuestas rápidas y proteger cuotas de terceros
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');

  const results = await Promise.all([
    ...VTEX_STORES.map(store => searchVtex(store, q)),
    searchCoto(q)
  ]);

  const prices = {};
  const matches = {};
  const notes = {};
  const groupMap = new Map();

  results.forEach(resStore => {
    const visibleItems = onlyInStock
      ? resStore.items.filter(it => it.available)
      : resStore.items;
    const first = visibleItems[0] || null;
    prices[resStore.key] = first?.price ?? null;
    matches[resStore.key] = first;
    if (resStore.error) notes[resStore.key] = resStore.error;
    if (resStore.note) notes[resStore.key] = resStore.note;

    visibleItems.forEach(it => {
      const groupId = it.ean ? `ean:${it.ean}` : `name:${normalizeNameKey(it.name)}`;
      if (!groupMap.has(groupId)) {
        groupMap.set(groupId, {
          id: groupId,
          name: it.name,
          brand: it.brand || '',
          ean: it.ean || '',
          unitLabel: it.unitLabel || null,
          amountLabel: it.amountLabel || null,
          offersByStore: {}
        });
      }
      const g = groupMap.get(groupId);
      const prev = g.offersByStore[it.storeKey];
      if (!prev || it.effectivePrice < prev.effectivePrice) {
        g.offersByStore[it.storeKey] = {
          storeKey: it.storeKey,
          storeName: it.storeName,
          price: it.price,
          effectivePrice: it.effectivePrice,
          promo: it.promo || null,
          unitPrice: it.unitPrice,
          promoUnitPrice: it.promoUnitPrice,
          unitLabel: it.unitLabel,
          available: it.available,
          link: it.link
        };
      }
      if (!g.brand && it.brand) g.brand = it.brand;
      if (!g.unitLabel && it.unitLabel) g.unitLabel = it.unitLabel;
      if (!g.amountLabel && it.amountLabel) g.amountLabel = it.amountLabel;
    });
  });

  const groups = Array.from(groupMap.values()).map(g => {
    const offers = Object.values(g.offersByStore).sort((a, b) => a.effectivePrice - b.effectivePrice);
    const minPrice = offers.length ? Math.min(...offers.map(o => o.price)) : 0;
    const maxPrice = offers.length ? Math.max(...offers.map(o => o.price)) : minPrice;
    const minEffectivePrice = offers[0]?.effectivePrice ?? minPrice;
    const maxEffectivePrice = offers[offers.length - 1]?.effectivePrice ?? minEffectivePrice;
    const unitPrices = offers.map(o => o.unitPrice).filter(v => v && v > 0);
    const effUnitPrices = offers.map(o => o.promoUnitPrice || o.unitPrice).filter(v => v && v > 0);
    const minUnitPrice = unitPrices.length ? Math.min(...unitPrices) : null;
    const minEffectiveUnitPrice = effUnitPrices.length ? Math.min(...effUnitPrices) : minUnitPrice;
    const hasPromo = offers.some(o => Boolean(o.promo));
    return {
      id: g.id,
      name: g.name,
      brand: g.brand,
      ean: g.ean,
      unitLabel: g.unitLabel,
      amountLabel: g.amountLabel,
      hasPromo,
      minPrice,
      maxPrice,
      minEffectivePrice,
      savings: Math.max(0, maxEffectivePrice - minEffectivePrice),
      minUnitPrice,
      minEffectiveUnitPrice,
      offers
    };
  }).sort((a, b) => {
    if (b.offers.length !== a.offers.length) return b.offers.length - a.offers.length;
    return a.minEffectivePrice - b.minEffectivePrice;
  }).slice(0, 40);

  return res.status(200).json({
    query: q,
    prices,
    matches,
    groups,
    ...(Object.keys(notes).length ? { notes } : {})
  });
}