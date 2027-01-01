// Chef IA conversacional de Buen Plato (Vercel Serverless Function)
// - Charla de verdad con Gemini 2.5 Flash usando el historial reciente.
// - Puede responder preguntas/ajustes SIN tocar el plan (mealPlan: null)
//   o proponer un plan semanal nuevo/actualizado combinando recetas guardadas
//   con recetas NUEVAS (newRecipes) que se guardan recién cuando el usuario confirma el plan.

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    });
  }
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
      history = [],
      targetServings = 4,
      startDate = '',
      recipes = [],
      currentPlan = null,
      usedRecipeIds = [],
      discardedRecipeIds = [],
      lockedSlots = []
    } = req.body || {};

    const compactRecipes = (Array.isArray(recipes) ? recipes : [])
      .filter(r => r && r.id && !discardedRecipeIds.includes(r.id))
      .slice(0, 60)
      .map(r => ({
        id: r.id,
        title: r.title,
        category: r.category,
        mealTypes: r.mealTypes,
        tags: r.tags,
        time: r.time
      }));

    const compactHistory = (Array.isArray(history) ? history : [])
      .slice(-10)
      .map(m => ({
        role: m.role === 'user' ? 'usuario' : 'chef',
        text: String(m.text || '').slice(0, 500)
      }));

    const validImages = [
      'pasta', 'chicken', 'salad', 'fish', 'beef', 'soup',
      'veggie', 'breakfast', 'tacos', 'rice', 'pizza', 'dessert'
    ];

    const systemInstruction = `Sos el Chef IA de Buen Plato, un chef argentino cálido, práctico y creativo especializado en comidas familiares y saludables.
Hablás en español rioplatense natural (voseo: "te armé", "probá", "podés"), con respuestas concretas, amables y conversacionales.

Cómo decidir tu respuesta:
1. Si el usuario solo hace una pregunta, pide un consejo, saluda o charla (sin pedir armar ni cambiar el plan), devolvé "mealPlan": null y "newRecipes": [] y respondé conversando en "reply".
2. Si el usuario pide armar un plan semanal, cambiar días/comidas o ajustar restricciones (ej: sin pescado, vegetariano, rápido, económico, para X personas), devolvé "mealPlan" completo (lun..dom con desayuno/almuerzo/cena) y opcionalmente "newRecipes" con recetas NUEVAS reales, variadas y ricas.
3. Podés combinar IDs existentes de recetasGuardadas con IDs nuevos que definas en "newRecipes" (usá IDs tipo "new_1", "new_2", etc. y que coincidan exactamente con los usados en "mealPlan").
4. Para mantener variedad, priorizá inventar recetas nuevas acordes a lo que pidió el usuario y evitar repetir IDs de usadasRecientemente. NUNCA uses IDs de descartadas.
5. Si el usuario solo pide cambiar 1 comida o 1 día sobre planActual, conservá el resto del planActual y modificá únicamente lo pedido.
5b. COMIDAS FIJADAS (comidasFijadas): son casilleros BLOQUEADOS por el usuario. Mantené EXACTAMENTE su mismo "id" en su día y comida dentro de "mealPlan". Además, tené en cuenta sus títulos, categorías e ingredientes principales para NO repetir esas comidas (ni platos muy parecidos) en los demás casilleros y lograr una semana bien variada.
6. Todas las recetas nuevas deben tener ingredientes claros con cantidades numéricas para ${targetServings} personas y pasos simples.
7. En "image" de cada receta nueva usá ÚNICAMENTE uno de estos valores: ${validImages.join(', ')}.
8. En "category" usá uno de: Desayunos, Carnes, Aves, Pescados, Pastas, Arroces, Ensaladas, Sopas, Vegetarianas, Rápidas.
9. En "aisle" de cada ingrediente usá uno de: Verdulería, Carnes y pescados, Lácteos, Almacén, Panadería, Bebidas, Otros.
10. Si el usuario menciona un local o negocio donde compra algo (ej: "la carne la compro en Res", "compro fruta en Lo de Pepe", "el pan en La Panera"), incluilo en "newStores" con su nombre limpio y el emoji de rubro adecuado: 🥩 (carnicería/pescadería), 🥦 (verdulería/frutería), 🥖 (panadería), 🌾 (dietética), 🏪 (almacén/mercado/otros). Si no menciona ningún local nuevo, devolvé "newStores": [].

Respondé SOLO en JSON válido con esta estructura exacta:
{
  "reply": "Respuesta conversacional en español rioplatense (2 a 4 oraciones).",
  "targetServings": ${Number(targetServings) || 4},
  "mealPlan": null | {
    "lun": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "mar": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "mie": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "jue": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "vie": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "sab": { "desayuno": "id", "almuerzo": "id", "cena": "id" },
    "dom": { "desayuno": "id", "almuerzo": "id", "cena": "id" }
  },
  "newStores": [
    { "name": "Res", "icon": "🥩" }
  ],
  "newRecipes": [
    {
      "id": "new_1",
      "title": "Nombre atractivo del plato",
      "description": "Breve descripción de 1 línea",
      "category": "Aves",
      "mealTypes": ["almuerzo", "cena"],
      "difficulty": "Fácil",
      "time": 25,
      "calories": 480,
      "servings": ${Number(targetServings) || 4},
      "image": "chicken",
      "tags": ["Saludable", "Familiar"],
      "ingredients": [
        { "name": "Pechuga de pollo", "qty": 600, "unit": "g", "aisle": "Carnes y pescados" }
      ],
      "steps": ["Paso 1...", "Paso 2..."]
    }
  ]
}`;

    const userContent = JSON.stringify({
      mensajeActual: prompt,
      historialReciente: compactHistory,
      fechaInicioSemana: startDate || null,
      porcionesPorPlato: Number(targetServings) || 4,
      planActual: currentPlan,
      recetasGuardadas: compactRecipes,
      comidasFijadas: Array.isArray(lockedSlots) ? lockedSlots : [],
      usadasRecientemente: usedRecipeIds,
      descartadas: discardedRecipeIds
    });

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userContent }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.85
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errTxt = await geminiRes.text();
      return res.status(502).json({ error: 'Error al consultar Gemini API', detail: errTxt });
    }

    const data = await geminiRes.json();
    const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsed = {};
    try {
      parsed = JSON.parse(cleaned || '{}');
    } catch {
      parsed = { reply: rawText || 'No pude interpretar la respuesta de Gemini. Probá reformular tu mensaje.', mealPlan: null, newRecipes: [] };
    }

    return res.status(200).json({
      reply: parsed.reply || '¡Listo! Revisá la propuesta del plan y avisame si querés ajustar algo.',
      targetServings: Number(parsed.targetServings) || Number(targetServings) || 4,
      mealPlan: parsed.mealPlan && typeof parsed.mealPlan === 'object' ? parsed.mealPlan : null,
      newRecipes: Array.isArray(parsed.newRecipes) ? parsed.newRecipes : [],
      newStores: Array.isArray(parsed.newStores) ? parsed.newStores : []
    });
  } catch (err) {
    return res.status(500).json({ error: 'Error interno en /api/chef', detail: String(err) });
  }
}