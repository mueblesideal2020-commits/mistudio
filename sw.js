/* MISTUDIO: guarda la app para abrir rápido. Nunca guarda las fotos, videos ni la cola de publicaciones. */
const VERSION = "mistudio-v10";
const ARCHIVOS = ["./", "index.html", "app.js", "taller.js", "recorte.js", "gemini.js", "bandeja.js", "avisos.js", "nacl.min.js", "logo-completo.png", "manifest.webmanifest", "icono-192.png", "icono-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || /\/(media|cola|estado|publicador)\//.test(u.pathname)) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(k => k.put(r, c)); } return res; }).catch(() => caches.match(r).then(x => x || caches.match("./"))));
});

/* Avisos: mensaje o comentario nuevo de un cliente */
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { titulo: "MISTUDIO", texto: e.data ? e.data.text() : "" }; }
  const tareas = [self.registration.showNotification(d.titulo || "MISTUDIO", { body: d.texto || "Tienes algo nuevo en la Bandeja.", icon: "icono-192.png", badge: "icono-192.png", tag: d.tag || "bandeja", renotify: true, data: { url: d.url || "./#bandeja" } })];
  if (d.n && self.navigator && self.navigator.setAppBadge) tareas.push(self.navigator.setAppBadge(d.n).catch(() => {}));
  e.waitUntil(Promise.all(tareas));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./#bandeja";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) if ("focus" in w) { w.postMessage({ ir: "bandeja" }); return w.focus(); }
    return clients.openWindow(url);
  }));
});
