// Service Worker de Rinde Agro.
//
// Objetivo doble:
//  1) Hacer que Chrome/Edge/Safari ofrezcan "Instalar app" (PWA).
//  2) Resolver el problema de cache de GitHub Pages: el index.html se sirve con
//     Cache-Control max-age=600, así que después de cada deploy los usuarios
//     veían hasta 10 min la versión vieja — y no sabían que había que hacer
//     Ctrl+F5. Ahora el SW intercepta las requests de navegación con
//     estrategia network-first: siempre pide a GitHub Pages la última versión,
//     y si no hay red cae a la copia en cache como fallback.
//
// Para TODO lo demás (assets, Supabase, fetches de app) el SW no hace nada:
// pasa a la red directo con el comportamiento default del browser.

const CACHE_HTML = 'ra-html-v1'
const HTML_FALLBACK_PATHS = ['/', '/index.html']

self.addEventListener('install', function(event) {
  // Activar inmediatamente la versión nueva del SW sin esperar a que se cierren
  // las tabs viejas. Combinado con clients.claim() del activate + el listener
  // de controllerchange del index.html, un deploy del sw.js se traduce en una
  // recarga silenciosa de todas las tabs abiertas con la versión nueva de app.
  self.skipWaiting()
})

self.addEventListener('activate', function(event) {
  event.waitUntil((async function(){
    // Limpieza de caches viejos por si cambiamos la versión.
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k !== CACHE_HTML).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

// Estrategia: network-first para requests de navegación (document HTML) y para
// /index.html. Siempre fuerza un fetch sin cache del browser (cache:'no-store')
// para saltear el max-age=600 de GitHub Pages. Si la red falla (offline, DNS),
// cae a la última versión en cache del SW. Todo lo demás (assets, Supabase,
// imágenes externas, etc.) pasa directo a la red con el comportamiento default.
self.addEventListener('fetch', function(event) {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  // Solo nos importa el HTML del mismo origen.
  if (url.origin !== self.location.origin) return

  const isNav = req.mode === 'navigate' || HTML_FALLBACK_PATHS.includes(url.pathname) ||
                url.pathname.endsWith('.html')
  if (!isNav) return

  event.respondWith((async function(){
    try {
      // cache:'no-store' evita que el browser sirva la copia cacheada por el
      // header de GitHub Pages — forzamos siempre leer de origen.
      const fresh = await fetch(req, { cache: 'no-store' })
      if (fresh && fresh.ok) {
        try {
          const cache = await caches.open(CACHE_HTML)
          cache.put(req, fresh.clone())
        } catch(e) {}
      }
      return fresh
    } catch(e) {
      // Offline o error de red: servimos lo último que teníamos cacheado.
      const cached = await caches.match(req) || await caches.match('/index.html') ||
                     await caches.match('/')
      if (cached) return cached
      throw e
    }
  })())
})
