// Consulta precios en vivo desde el servidor en Vercel (evita bloqueos del navegador).
// Cadenas incluidas (7 supermercados de Argentina / AMBA):
// - VTEX: Carrefour, Disco, Jumbo, Vea, Día y ChangoMás (Más Online)
// - Coto Digital: vía Constructor.io si definís COTO_CONSTRUCTOR_KEY en Vercel

const VTEX_STORES = [
  { key: 'carrefour', name: 'Carrefour', baseUrl: 'https://www.carrefour.com.ar' },
  { key: 'disco', name: 'Disco', baseUrl: 'https://www.disco.com.ar' },
  { key: 'jumbo', name: 'Jumbo', baseUrl: 'https://www.jumbo.com.ar' },
  { key: 'vea', name: 'Vea', baseUrl: 'https://www.vea.com.ar' },
  { key: 'dia', name: 'Día', baseUrl: 'https://diaonline.supermercadosdia.com.ar' },
  { key: 'changomas', name: 'ChangoMás', baseUrl: 'https://www.masonline.com.ar' }
];

async function searchVtex(store, query) {
  try {
    const endpoint = `${store.baseUrl}/api/catalog_system/pub/products/search/${encodeURIComponent(query)}?_from=0&_to=2`;
    const r = await fetch(endpoint, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; BuenPlato/1.0)',
        'Accept': 'application/json'
      }
    });
    if (!r.ok) return { key: store.key, error: `HTTP ${r.status}`, match: null };
    const items = await r.json();
    if (!Array.isArray(items) || !items.length) return { key: store.key, match: null };
    const first = items[0];
    const offer = first?.items?.[0]?.sellers?.[0]?.commertialOffer;
    // En Jumbo, Disco y Vea PriceWithoutDiscount viene siempre en pesos
    const price = offer?.Price || offer?.PriceWithoutDiscount || null;
    if (!price || price <= 0) return { key: store.key, match: null };
    return {
      key: store.key,
      match: {
        price: Math.round(price),
        name: first.productName,
        brand: first.brand || '',
        ean: first?.items?.[0]?.ean || '',
        link: first.link || store.baseUrl
      }
    };
  } catch (err) {
    return { key: store.key, error: String(err), match: null };
  }
}

async function searchCoto(query) {
  const constructorKey = process.env.COTO_CONSTRUCTOR_KEY;
  const storeId = process.env.COTO_STORE_ID || '200';
  if (!constructorKey) {
    return {
      key: 'coto',
      note: 'Configurá COTO_CONSTRUCTOR_KEY en Vercel para consultar Coto Digital.',
      match: null
    };
  }

  try {
    const url = `https://ac.cnstrc.com/search/${encodeURIComponent(query)}?key=${encodeURIComponent(constructorKey)}&num_results_per_page=3`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BuenPlato/1.0)' }
    });
    if (!r.ok) return { key: 'coto', error: `HTTP ${r.status}`, match: null };
    const data = await r.json();
    const first = data?.response?.results?.[0];
    if (!first) return { key: 'coto', match: null };
    const d = first.data || {};
    const storePrice = d?.[`precio_lista_${storeId}`] ?? d?.price ?? d?.listPrice ?? null;
    const price = Number(storePrice);
    if (!price || price <= 0) return { key: 'coto', match: null };
    return {
      key: 'coto',
      match: {
        price: Math.round(price),
        name: first.value || d.name || query,
        link: d.url ? `https://www.cotodigital.com.ar${d.url}` : 'https://www.cotodigital.com.ar'
      }
    };
  } catch (err) {
    return { key: 'coto', error: String(err), match: null };
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.status(400).json({ error: 'Pasá el parámetro ?q=producto' });
  }

  // Cache 1 hora en Vercel Edge para respuestas rápidas
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');

  const results = await Promise.all([
    ...VTEX_STORES.map(store => searchVtex(store, q)),
    searchCoto(q)
  ]);

  const prices = {};
  const matches = {};
  const errors = {};

  results.forEach(r => {
    prices[r.key] = r.match?.price ?? null;
    matches[r.key] = r.match ?? null;
    if (r.error) errors[r.key] = r.error;
    if (r.note) errors[r.key] = r.note;
  });

  return res.status(200).json({
    query: q,
    prices,
    matches,
    ...(Object.keys(errors).length ? { notes: errors } : {})
  });
}
