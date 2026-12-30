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
    const {
      prompt = '',
      targetServings = 4,
      recipes = [],
      usedRecipeIds = [],
      discardedRecipeIds = []
    } = req.body || {};

    const compactRecipes = recipes
      .filter(r => !discardedRecipeIds.includes(r.id))
      .map(r => ({
        id: r.id,
        title: r.title,
        category: r.category,
        mealTypes: r.mealTypes,
        tags: r.tags,
        time: r.time
      }));

    const systemInstruction = `Sos el Chef IA de Buen Plato, especializado en comidas familiares, saludables y prácticas en Argentina.
Reglas obligatorias:
- Calculá el plan semanal (lunes a domingo: desayuno, almuerzo, cena) para ${targetServings} personas.
- Usá ÚNICAMENTE IDs presentes en la lista de recetas disponibles.
- NUNCA incluyas IDs que estén en discardedRecipeIds.
- Evitá repetir los IDs de usedRecipeIds salvo que no haya suficientes alternativas.
- Respetá todas las restricciones que pida el usuario (ej: sin pescado, vegetariano, rápido, económico).
- Respondé SOLO en JSON válido con esta estructura exacta:
{
  "reply": "Mensaje corto y amigable en español rioplatense explicando el criterio elegido",
  "targetServings": ${targetServings},
  "mealPlan": {
    "lun": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "mar": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "mie": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "jue": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "vie": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "sab": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "dom": { "desayuno": "id", "almuerzo": "id", "cena": "id" }
  }
}`;

    const userContent = JSON.stringify({
      pedido: prompt,
      porcionesPorPlato: targetServings,
      recetasDisponibles: compactRecipes,
      usadasRecientemente: usedRecipeIds,
      descartadas: discardedRecipeIds
    });

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userContent }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errTxt = await geminiRes.text();
      return res.status(502).json({ error: 'Error al consultar Gemini API', detail: errTxt });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Error interno en /api/chef', detail: String(err) });
  }
}
