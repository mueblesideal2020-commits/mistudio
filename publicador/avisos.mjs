/* =====================================================================
   MISTUDIO · Avisos al teléfono
   Corre en GitHub Actions cada 5 minutos: mira si hay mensajes o comentarios
   nuevos de clientes y manda una notificación a los teléfonos activados.
   OJO: el repositorio es público y sus registros también. Aquí NUNCA se imprime
   el contenido de un mensaje ni un nombre: solo números.
   ===================================================================== */
import crypto from "node:crypto";
import fs from "node:fs";

const { META_TOKEN, IG_ID, FB_PAGE_ID, VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SUBS, PRUEBA } = process.env;
const GV = "https://graph.facebook.com/v25.0/";
const ESTADO = ".avisos/estado.json";
const URL_APP = process.env.URL_APP || "./#bandeja";

/* ---------- utilidades ---------- */
const b64u = b => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = s => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
const ms = t => { const x = Date.parse(String(t).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")); return isNaN(x) ? 0 : x; };
const corto = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/* ---------- Web Push (RFC 8291 + VAPID RFC 8292), sin librerías ---------- */
export function cifrar(sub, texto, salt = crypto.randomBytes(16), ecdh = null) {
  const uaPub = deB64u(sub.keys.p256dh), auth = deB64u(sub.keys.auth);
  const as = ecdh || crypto.createECDH("prime256v1"); if (!ecdh) as.generateKeys();
  const asPub = as.getPublicKey(), compartido = as.computeSecret(uaPub);
  const prkKey = hmac(auth, compartido);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const cuerpo = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto, "utf8"), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, cuerpo]);
}
export function vapidJWT(endpoint, pubB64u, privB64u, ahora = Date.now()) {
  const pub = deB64u(pubB64u);
  const jwk = { kty: "EC", crv: "P-256", d: privB64u, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) };
  const key = crypto.createPrivateKey({ key: jwk, format: "jwk" });
  const h = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const p = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(ahora / 1000) + 12 * 3600, sub: "mailto:mueblesideal2020@gmail.com" }));
  const firma = crypto.sign("sha256", Buffer.from(h + "." + p), { key, dsaEncoding: "ieee-p1363" });
  return h + "." + p + "." + b64u(firma);
}
async function empujar(sub, datos) {
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high",
      Authorization: `vapid t=${vapidJWT(sub.endpoint, VAPID_PUBLIC, VAPID_PRIVATE)}, k=${VAPID_PUBLIC}` },
    body: cifrar(sub, JSON.stringify(datos))
  });
  return r.status;
}

/* ---------- Meta ---------- */
async function g(ruta, params) {
  const u = new URL(GV + ruta);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", META_TOKEN);
  const r = await fetch(u); const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error("Meta " + r.status + " código " + ((j.error && j.error.code) || "?")); e.codigo = j.error && j.error.code; throw e; }
  return j;
}
async function nuevos(desde) {
  const items = [], fallas = [];
  for (const plat of ["instagram", "messenger"]) {
    try {
      const j = await g(`${FB_PAGE_ID}/conversations`, { platform: plat, fields: "updated_time,messages.limit(5){message,from,created_time}", limit: 15 });
      for (const c of j.data || []) {
        if (ms(c.updated_time) <= desde) continue;
        for (const m of (c.messages && c.messages.data) || []) {
          const de = m.from || {};
          if (ms(m.created_time) <= desde || de.id === IG_ID || de.id === FB_PAGE_ID) continue;
          items.push({ tipo: "mensaje", plat, t: ms(m.created_time), nombre: de.username || de.name || "Un cliente", texto: m.message || "📎 Te mandó una foto o archivo" });
        }
      }
    } catch (e) { fallas.push(plat + ": " + e.message); }
  }
  try {
    const j = await g(`${IG_ID}/media`, { fields: "comments.limit(20){text,username,timestamp,from}", limit: 8 });
    for (const p of j.data || []) for (const c of (p.comments && p.comments.data) || []) {
      if (ms(c.timestamp) <= desde || (c.from && c.from.id === IG_ID)) continue;
      items.push({ tipo: "comentario", plat: "instagram", t: ms(c.timestamp), nombre: c.username || "Alguien", texto: c.text || "" });
    }
  } catch (e) { fallas.push("comentarios IG: " + e.message); }
  try {
    const j = await g(`${FB_PAGE_ID}/posts`, { fields: "comments.limit(20).order(reverse_chronological){message,from,created_time}", limit: 8 });
    for (const p of j.data || []) for (const c of (p.comments && p.comments.data) || []) {
      if (ms(c.created_time) <= desde || (c.from && c.from.id === FB_PAGE_ID)) continue;
      items.push({ tipo: "comentario", plat: "facebook", t: ms(c.created_time), nombre: (c.from && c.from.name) || "Alguien", texto: c.message || "" });
    }
  } catch (e) { fallas.push("comentarios FB: " + e.message); }
  items.sort((a, b) => a.t - b.t);
  return { items, fallas };
}
const lugar = p => p === "instagram" ? "Instagram" : p === "facebook" ? "Facebook" : "Messenger";
export function armar(items) {
  if (items.length <= 3) return items.map((x, i) => ({
    titulo: x.tipo === "mensaje" ? `💬 ${x.nombre} · ${lugar(x.plat)}` : `💭 ${x.nombre} comentó en ${lugar(x.plat)}`,
    texto: corto(x.texto, 140), tag: "mi-" + x.t + "-" + i, url: URL_APP, n: items.length
  }));
  const nm = items.filter(x => x.tipo === "mensaje").length, nc = items.length - nm;
  const quien = [...new Set(items.map(x => x.nombre))];
  return [{ titulo: `📥 ${[nm ? nm + (nm === 1 ? " mensaje" : " mensajes") : "", nc ? nc + (nc === 1 ? " comentario" : " comentarios") : ""].filter(Boolean).join(" y ")} nuevos`,
    texto: corto("De " + quien.slice(0, 4).join(", ") + (quien.length > 4 ? ` y ${quien.length - 4} más` : ""), 140), tag: "mi-resumen", url: URL_APP, n: items.length }];
}

/* ---------- Principal ---------- */
async function main() {
  let subs = [];
  try { subs = JSON.parse(PUSH_SUBS || "[]"); } catch (e) { subs = []; }
  if (!subs.length || !VAPID_PUBLIC || !VAPID_PRIVATE) { console.log("No hay teléfonos con avisos activados. Actívalos en MISTUDIO → Ajustes."); return; }
  let enviar = [];
  if (PRUEBA === "true") {
    enviar = [{ titulo: "🔔 Avisos de MISTUDIO activados", texto: "Así te va a llegar cada mensaje o comentario nuevo de tus clientes.", tag: "mi-prueba", url: URL_APP, n: 0 }];
  } else {
    if (!META_TOKEN || !IG_ID || !FB_PAGE_ID) { console.log("Faltan los secretos de Meta."); return; }
    let est = {}; try { est = JSON.parse(fs.readFileSync(ESTADO, "utf8")); } catch (e) {}
    const desde = est.ultimo || Date.now() - 15 * 60e3;
    const { items, fallas } = await nuevos(desde);
    if (fallas.length) console.log("Avisos: Meta no dejó revisar " + fallas.length + " fuente(s): " + fallas.join(" | "));
    const ultimo = items.reduce((m, x) => Math.max(m, x.t), desde);
    fs.mkdirSync(".avisos", { recursive: true });
    fs.writeFileSync(ESTADO, JSON.stringify({ ultimo, revisado: Date.now() }));
    console.log("Nuevos: " + items.length);
    enviar = armar(items);
  }
  let ok = 0, vencidos = 0, mal = 0;
  for (const d of enviar) for (const s of subs) {
    try { const st = await empujar(s, d); if (st >= 200 && st < 300) ok++; else if (st === 404 || st === 410) vencidos++; else mal++; }
    catch (e) { mal++; }
  }
  console.log(`Avisos enviados: ${ok}` + (vencidos ? ` · teléfonos que ya no reciben: ${vencidos} (vuelve a activarlos en Ajustes)` : "") + (mal ? ` · fallidos: ${mal}` : ""));
}
if (process.argv[1] && process.argv[1].endsWith("avisos.mjs")) main().catch(e => { console.log("Error: " + e.message); process.exitCode = 1; });
