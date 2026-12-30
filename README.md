# Buen Plato — Listo para subir a Vercel

Este paquete contiene tu aplicación **Buen Plato** junto con los 3 endpoints serverless preparados para **Vercel** usando **una sola clave de Gemini API**.

## Estructura de archivos
```text
buen-plato-vercel/
├── public/
│   └── index.html        # Tu app web Buen Plato
├── api/
│   ├── chef.js           # Chef IA (Gemini) para armar el plan semanal
│   ├── promos.js         # Lector de Términos y Condiciones (link o texto) con Gemini
│   └── precios.js        # Buscador de precios (Carrefour, Disco, Día + hook para Coto)
├── vercel.json
├── package.json
├── .env.example
└── README.md
```

## Paso a paso para subirlo a Vercel

### 1. Conseguí tu clave de Gemini API
1. Entrá a [Google AI Studio](https://aistudio.google.com/apikey).
2. Hacé clic en **Create API key** y copiala.

### 2. Subí la carpeta a GitHub
1. Creá un repositorio nuevo en GitHub (por ejemplo `buen-plato`).
2. Descomprimí `buen-plato-vercel.zip` y subí todo su contenido (respetando las carpetas `public/` y `api/`).

### 3. Conectá el repositorio en Vercel
1. Entrá a [vercel.com](https://vercel.com) e iniciá sesión con GitHub.
2. Tocá **Add New → Project** y elegí tu repositorio `buen-plato`.
3. En **Framework Preset**, dejá **Other**.
4. En **Environment Variables**, agregá:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** tu clave copiada de Google AI Studio.
5. Hacé clic en **Deploy**.

### 4. Probar los endpoints una vez desplegado
- `https://TU-APP.vercel.app/` → Abre **Buen Plato**.
- `https://TU-APP.vercel.app/api/precios?q=leche` → Devuelve precios reales en JSON.
- `POST https://TU-APP.vercel.app/api/chef` → Genera el plan semanal con Gemini.
- `POST https://TU-APP.vercel.app/api/promos` → Lee links o texto de Términos y Condiciones con Gemini.

## Qué podés ajustar después en el código
- En `api/chef.js` y `api/promos.js`, si querés cambiar el modelo de Gemini, modificá `gemini-2.5-flash` por otro modelo disponible.
- En `api/precios.js`, ya están configuradas las consultas públicas de **Carrefour**, **Disco** y **Día**. Para **Coto Digital**, el campo queda listo en `null` para que sumes un parser/scraper o mantengas el precio editable en la app.
- El archivo `public/index.html` actual funciona con modo local integrado (no rompe nada si todavía no configuraste la API key). Cuando quieras, solo reemplazás las funciones `generateAIPlan` y `parsePromoText` por un `fetch('/api/chef', ...)` y `fetch('/api/promos', ...)`.
