// Publicador de Muebles Ideal: lee cola/*.json y publica en Instagram y Facebook a la hora programada.
// Lo ejecuta GitHub Actions (.github/workflows/publicar.yml) desde la raíz del repositorio. No necesita paquetes extra (Node 20).
import fs from "node:fs/promises";

const V = process.env.META_VERSION || "v25.0";
const TOKEN = (process.env.META_TOKEN || "").trim();
const IG = (process.env.IG_ID || "").trim();
const FB = (process.env.FB_PAGE_ID || "").trim();
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || "/").split("/");
const RAMA = process.env.GITHUB_REF_NAME || "main";
const PAGES = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${RAMA}/`;
const dormir = ms => new Promise(r => setTimeout(r, ms));
let BASE = PAGES;

async function g(metodo, ruta, params = {}) {
  const url = new URL(`https://graph.facebook.com/${V}/${ruta}`);
  const op = { method: metodo };
  if (metodo === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set("access_token", TOKEN);
  } else {
    const b = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) b.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    b.set("access_token", TOKEN);
    op.body = b;
  }
  const r = await fetch(url, op);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    throw new Error(e.error_user_msg || e.message || `HTTP ${r.status}`);
  }
  return j;
}
const u = a => BASE + a.ruta;

/* Los archivos se suben al repositorio justo antes; GitHub Pages tarda ~1 minuto en publicarlos. */
async function asegurarMedios(p) {
  const rutas = p.archivos.map(a => a.ruta).concat(p.portada ? [p.portada] : []);
  for (let i = 0; i < 24; i++) {
    let ok = true;
    for (const r of rutas) {
      const res = await fetch(PAGES + r, { method: "HEAD" }).catch(() => null);
      if (!res || !res.ok) { ok = false; break; }
    }
    if (ok) { BASE = PAGES; return; }
    await dormir(10000);
  }
  console.log("GitHub Pages aún no tiene los archivos; uso raw.githubusercontent.com");
  BASE = RAW;
}

async function esperar(id) {
  for (let i = 0; i < 60; i++) {
    const s = await g("GET", id, { fields: "status_code,status" });
    if (!s.status_code || s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error("Instagram no pudo procesar el archivo (" + (s.status || s.status_code) + ")");
    await dormir(10000);
  }
  throw new Error("Instagram tardó demasiado procesando el video");
}

async function igPublicar(p) {
  const a0 = p.archivos[0];
  let cont;
  if (p.tipo === "foto") {
    cont = await g("POST", `${IG}/media`, { image_url: u(a0), caption: p.texto });
  } else if (p.tipo === "carrusel") {
    const hijos = [];
    for (const a of p.archivos.slice(0, 10)) {
      const h = a.tipo === "vid"
        ? await g("POST", `${IG}/media`, { media_type: "VIDEO", video_url: u(a), is_carousel_item: true })
        : await g("POST", `${IG}/media`, { image_url: u(a), is_carousel_item: true });
      await esperar(h.id);
      hijos.push(h.id);
    }
    cont = await g("POST", `${IG}/media`, { media_type: "CAROUSEL", children: hijos.join(","), caption: p.texto });
  } else if (p.tipo === "reel") {
    const o = { media_type: "REELS", video_url: u(a0), caption: p.texto, share_to_feed: true };
    if (p.portada) o.cover_url = BASE + p.portada;
    cont = await g("POST", `${IG}/media`, o);
  } else if (p.tipo === "historia") {
    cont = await g("POST", `${IG}/media`, a0.tipo === "vid" ? { media_type: "STORIES", video_url: u(a0) } : { media_type: "STORIES", image_url: u(a0) });
  } else throw new Error("Tipo desconocido: " + p.tipo);
  await esperar(cont.id);
  const pub = await g("POST", `${IG}/media_publish`, { creation_id: cont.id });
  let permalink = "";
  try { permalink = (await g("GET", pub.id, { fields: "permalink" })).permalink || ""; } catch (e) {}
  return { id: pub.id, permalink };
}

async function fbPublicar(p) {
  const msg = p.textoFb || p.texto;
  const a0 = p.archivos[0];
  if (p.tipo === "foto") {
    const r = await g("POST", `${FB}/photos`, { url: u(a0), caption: msg });
    return { id: r.post_id || r.id };
  }
  if (p.tipo === "carrusel") {
    const ids = [];
    for (const a of p.archivos.filter(x => x.tipo !== "vid")) {
      const r = await g("POST", `${FB}/photos`, { url: u(a), published: false });
      ids.push({ media_fbid: r.id });
    }
    if (!ids.length) return { omitido: "sin fotos" };
    const r = await g("POST", `${FB}/feed`, { message: msg, attached_media: ids });
    return { id: r.id };
  }
  if (p.tipo === "reel") {
    const r = await g("POST", `${FB}/videos`, { file_url: u(a0), description: msg });
    return { id: r.id };
  }
  if (p.tipo === "historia") {
    if (a0.tipo !== "img") return { omitido: "Facebook: las historias de video se publican solo en Instagram" };
    const ph = await g("POST", `${FB}/photos`, { url: u(a0), published: false });
    const r = await g("POST", `${FB}/photo_stories`, { photo_id: ph.id });
    return { id: r.post_id || ph.id };
  }
  throw new Error("Tipo desconocido: " + p.tipo);
}

async function estadoMeta() {
  let nuevo;
  try {
    if (!TOKEN || !IG) throw new Error("Faltan los secretos META_TOKEN o IG_ID en el repositorio");
    const c = await g("GET", IG, { fields: "username,followers_count,follows_count,media_count,biography,profile_picture_url" });
    let fb = null;
    if (FB) { try { fb = (await g("GET", FB, { fields: "name" })).name || "ok"; } catch (e) { fb = "error: " + e.message; } }
    nuevo = { ok: true, usuario: c.username || "", seguidores: c.followers_count || 0, seguidos: c.follows_count || 0, publicaciones: c.media_count || 0, bio: c.biography || "", foto: c.profile_picture_url || "", facebook: fb };
  } catch (e) { nuevo = { ok: false, error: e.message }; }
  let viejo = null;
  try { viejo = JSON.parse(await fs.readFile("estado/meta.json", "utf8")); } catch (e) {}
  const igual = viejo && viejo.ok === nuevo.ok && viejo.usuario === nuevo.usuario && viejo.error === nuevo.error && viejo.facebook === nuevo.facebook;
  const viejoMs = viejo ? Date.parse(viejo.revisado || 0) : 0;
  if (!igual || Date.now() - viejoMs > 12 * 3600e3) {
    await fs.mkdir("estado", { recursive: true });
    await fs.writeFile("estado/meta.json", JSON.stringify({ ...nuevo, revisado: new Date().toISOString() }, null, 2));
  }
  return nuevo.ok;
}

async function main() {
  const listo = await estadoMeta();
  let archivos = [];
  try { archivos = (await fs.readdir("cola")).filter(f => f.endsWith(".json")); } catch (e) {}
  const ahora = Date.now();
  for (const f of archivos) {
    const ruta = "cola/" + f;
    let p;
    try { p = JSON.parse(await fs.readFile(ruta, "utf8")); } catch (e) { console.log("No pude leer", ruta); continue; }
    if (p.estado !== "programado") continue;
    if (Date.parse(p.fecha) > ahora + 60e3) continue;
    if (!listo) { console.log("Meta no está conectado; no publico", p.id); continue; }
    console.log(`Publicando ${p.id} (${p.tipo}) programado para ${p.fecha}`);
    p.resultado = p.resultado || {};
    const errores = [];
    try {
      await asegurarMedios(p);
      if (p.destinos && p.destinos.ig && !p.resultado.ig) p.resultado.ig = await igPublicar(p);
    } catch (e) { errores.push("Instagram: " + e.message); }
    try {
      if (p.destinos && p.destinos.fb && !p.resultado.fb) {
        p.resultado.fb = FB ? await fbPublicar(p) : { omitido: "Falta el secreto FB_PAGE_ID" };
      }
    } catch (e) { errores.push("Facebook: " + e.message); }
    p.intentos = (p.intentos || 0) + 1;
    p.ultimoIntento = new Date().toISOString();
    if (!errores.length) { p.estado = "publicado"; p.publicadoEn = new Date().toISOString(); delete p.error; }
    else { p.error = errores.join(" · "); if (p.intentos >= 3) p.estado = "error"; }
    console.log(p.estado, p.error || "", JSON.stringify(p.resultado));
    await fs.writeFile(ruta, JSON.stringify(p, null, 2));
  }
}
main().catch(e => { console.error(e); process.exit(1); });
