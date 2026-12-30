function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18000);
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido. Usá POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'Falta la variable de entorno GEMINI_API_KEY en Vercel.'
    });
  }

  try {
    const { text = '', url = '' } = req.body || {};
    let sourceText = text;

    if (url && /^https?:\/\//i.test(url)) {
      const pageRes = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BuenPlatoBot/1.0)' }
      });
      if (!pageRes.ok) {
        return res.status(400).json({
          error: 'No se pudo descargar el link de Términos y Condiciones. Probá pegar el texto directamente.'
        });
      }
      const html = await pageRes.text();
      sourceText = `${text}\n\n${stripHtml(html)}`.trim();
    }

    if (!sourceText) {
      return res.status(400).json({ error: 'Enviá un link o el texto de las promociones.' });
    }

    const systemInstruction = `Sos el asistente de promociones de Buen Plato (con humor sutil y tono cercano argentino).
Analizá los términos y condiciones o texto de promociones bancarias/supermercados y devolvé ÚNICAMENTE JSON válido con esta estructura:
{
  "rules": [
    {
      "storeKey": "dia | carrefour | coto | disco | otro",
      "storeName": "Nombre del súper",
      "dayKey": "lun | mar | mie | jue | vie | sab | dom | any",
      "dayLabel": "Lunes | Martes | Miércoles | Jueves | Viernes | Sábado | Domingo | Cualquier día",
      "dayOrder": 1,
      "pct": 25,
      "cap": 15000,
      "payment": "Banco / Billetera / Tarjeta",
      "exclusions": ["carnes", "vinos", "electro"],
      "expiresAt": "YYYY-MM-DD o null",
      "summary": "Resumen claro y simpático en 1 línea"
    }
  ]
}`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: sourceText }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errTxt = await geminiRes.text();
      return res.status(502).json({ error: 'Error al consultar Gemini API', detail: errTxt });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{"rules":[]}';
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Error interno en /api/promos', detail: String(err) });
  }
}