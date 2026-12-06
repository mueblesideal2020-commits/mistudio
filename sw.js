/* MISTUDIO: guarda la app para abrir rápido. Nunca guarda las fotos, videos ni la cola de publicaciones. */
const VERSION = "mistudio-v6";
const ARCHIVOS = ["./", "index.html", "app.js", "taller.js", "recorte.js", "gemini.js", "bandeja.js", "logo-completo.png", "manifest.webmanifest", "icono-192.png", "icono-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || /\/(media|cola|estado|publicador)\//.test(u.pathname)) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(k => k.put(r, c)); } return res; }).catch(() => caches.match(r).then(x => x || caches.match("./"))));
});
