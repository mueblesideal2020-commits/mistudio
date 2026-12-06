firebase.initializeApp({
  apiKey: "AIzaSyBJXjU2TUQvCa7xxe1bEa8WchLrn8LDsyM",
  authDomain: "muebles-ideal-38af6.firebaseapp.com",
  projectId: "muebles-ideal-38af6",
  storageBucket: "muebles-ideal-38af6.firebasestorage.app",
  messagingSenderId: "971429499996",
  appId: "1:971429499996:web:ba6aabf7e61514e0e8c299"
});
const auth = firebase.auth(), db = firebase.firestore(), FV = firebase.firestore.FieldValue;
const DUENO = "mueblesideal2020@gmail.com";
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const toast = t => { const el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3600); };
const MODELO_DEF = "gemini-3.6-flash";
const TIPOS = { foto: { n: "Foto", ico: "🖼️" }, carrusel: { n: "Carrusel", ico: "🗂️" }, reel: { n: "Reel", ico: "🎬" }, historia: { n: "Historia", ico: "⭕" } };
const ESTADOS = { borrador: "Borrador", programado: "Programado", publicado: "Publicado", error: "Con error" };
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const PREF_DEF = { pagina: "https://mueblesideal2020-commits.github.io/muebles-ideal/", whatsapp: "584149442672", hashtags: "#mueblesideal #camastapizadas #camasamedida #mariara #carabobo #venezuela", hora: "18:15", textoLink: "Cotiza en el enlace de la bio" };

/* Estado */
let ROL = "", YO = "", G = null, PREF = Object.assign({}, PREF_DEF), META = null, CLAVE = null, MODELO = MODELO_DEF;
let POSTS = [], APORTES = [], TAB = "calendario", ED = null, guardando = false, verPasados = false;

async function cargarPosts(){
  try { const q = await db.collection("redes").orderBy("fechaMs").get(); POSTS = q.docs.map(d => Object.assign({ id: d.id }, d.data())); } catch (e) { console.warn("redes", e); POSTS = []; }
}
async function cargarAportes(){
  try { const q = await db.collection("redes_aportes").orderBy("fecha", "desc").limit(60).get(); APORTES = q.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(a => a.estado !== "subiendo"); } catch (e) { console.warn("aportes", e); APORTES = []; }
}

/* =====================================================================
   GitHub: guarda los archivos y la cola que lee el publicador automático
   ===================================================================== */
const b64utf8 = s => btoa(unescape(encodeURIComponent(s)));
const utf8b64 = s => decodeURIComponent(escape(atob(String(s).replace(/\s/g, ""))));
const blobB64 = b => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = mal; r.readAsDataURL(b); });
const GH = {
  rama: () => (G && G.rama) || "main",
  base: () => `https://api.github.com/repos/${G.owner}/${G.repo}/`,
  async api(ruta, op = {}){
    if (!G) throw new Error("Primero conecta GitHub en la pestaña Ajustes.");
    const r = await fetch(GH.base() + ruta, { method: op.method || "GET", headers: Object.assign({ Authorization: "Bearer " + G.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, op.body ? { "Content-Type": "application/json" } : {}), body: op.body ? JSON.stringify(op.body) : undefined });
    if (op.ok404 && r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 401 ? "GitHub rechazó el token. Revísalo en Ajustes." : r.status === 403 ? "El token de GitHub no tiene permiso para esto (revisa Contents, Workflows, Actions y Pages en lectura y escritura)." : r.status === 404 ? "No encuentro el repositorio en GitHub. Revisa el usuario y el nombre en Ajustes." : r.status === 409 && /empty/i.test(j.message || "") ? "El repositorio está vacío: créalo con un archivo README." : (j.message || "GitHub respondió " + r.status));
    return j;
  },
  /* Un solo commit con varios archivos: [{ ruta, b64 | texto | borrar }] */
  async commit(archivos, mensaje){
    for (let intento = 0; intento < 3; intento++) {
      const ref = await GH.api(`git/ref/heads/${GH.rama()}`);
      const base = await GH.api(`git/commits/${ref.object.sha}`);
      const tree = [];
      for (const a of archivos) {
        if (a.borrar) { tree.push({ path: a.ruta, mode: "100644", type: "blob", sha: null }); continue; }
        if (!a.sha) a.sha = (await GH.api("git/blobs", { method: "POST", body: { content: a.b64 != null ? a.b64 : b64utf8(a.texto), encoding: "base64" } })).sha;
        tree.push({ path: a.ruta, mode: "100644", type: "blob", sha: a.sha });
      }
      const t = await GH.api("git/trees", { method: "POST", body: { base_tree: base.tree.sha, tree } });
      const c = await GH.api("git/commits", { method: "POST", body: { message: mensaje, tree: t.sha, parents: [ref.object.sha] } });
      try { await GH.api(`git/refs/heads/${GH.rama()}`, { method: "PATCH", body: { sha: c.sha } }); return c.sha; }
      catch (e) { if (intento === 2) throw e; }
    }
  },
  async leer(ruta){ const j = await GH.api(`contents/${ruta}?ref=${GH.rama()}`, { ok404: true }); return j && j.content != null ? utf8b64(j.content) : null; },
  raw: ruta => `https://raw.githubusercontent.com/${G.owner}/${G.repo}/${GH.rama()}/${ruta}`
};
async function leerMeta(){
  if (!G) return;
  try { const t = await GH.leer("estado/meta.json"); META = t ? JSON.parse(t) : { nunca: true }; } catch (e) { META = { ok: false, error: e.message }; }
  const el = $("est-meta"); if (el) el.outerHTML = estadoMetaHTML();
  if (TAB === "ajustes") pintarContenido();
}
/* Trae de GitHub el resultado de lo que ya debía publicarse */
async function sincronizar(){
  if (!G) return;
  const pend = POSTS.filter(p => p.estado === "programado" && p.fechaMs <= Date.now());
  let cambio = false;
  for (const p of pend) {
    try {
      const t = await GH.leer(`cola/${p.id}.json`); if (!t) continue;
      const c = JSON.parse(t);
      if (c.estado !== p.estado || c.error !== p.error) {
        const upd = { estado: c.estado, error: c.error || "", resultado: c.resultado || {}, publicadoEn: c.publicadoEn || "" };
        await db.collection("redes").doc(p.id).update(upd); Object.assign(p, upd); cambio = true;
      }
    } catch (e) { console.warn("sincronizar", e); }
  }
  if (cambio && TAB === "calendario" && !ED) pintarContenido();
}

/* =====================================================================
   Entrada: inicio de sesión propio de la app
   ===================================================================== */
let VISTA_CAL = localStorage.getItem("rs-vista") || "mes", MES_VER = null, DIA_SEL = null, PREV_RED = "ig";
auth.onAuthStateChanged(async u => {
  if (!u) return pintarLogin();
  YO = (u.email || "").toLowerCase();
  if (YO === DUENO) ROL = "dueno";
  else { try { const d = await db.collection("equipo").doc(YO).get(); const x = d.exists ? d.data() : null; ROL = x && x.activo !== false && x.rol === "administrador" ? "admin" : ""; } catch (e) { ROL = ""; } }
  if (!ROL) { await auth.signOut(); return pintarLogin("Esta app es solo para el dueño y el administrador de Muebles Ideal."); }
  $("app").innerHTML = `<div class="cargando"><i></i></div>`;
  await Promise.all([
    db.collection("redes_config").doc("github").get().then(d => { if (d.exists && d.data().token) G = d.data(); }).catch(e => console.warn(e)),
    db.collection("redes_config").doc("preferencias").get().then(d => { if (d.exists) PREF = Object.assign({}, PREF_DEF, d.data()); }).catch(e => console.warn(e)),
    db.collection("ia").doc("clave").get().then(c => { const k = c.exists ? MiIA.deDoc(c.data()) : null; if (k) { CLAVE = k.clave; MODELO = k.modelo; } }).catch(e => console.warn(e)),
    cargarPosts(), cargarAportes(), cargarMeta()
  ]);
  if (/^#(taller|ajustes|calendario|cuadricula|bandeja)$/.test(location.hash)) TAB = location.hash.slice(1);
  pintar(); leerMeta(); sincronizar(); iniciarBandejaAuto();
});
function pintarLogin(error){
  $("app").innerHTML = `<div class="login">
    <div class="login-c">
      <div class="marca-g"><img src="logo-completo.png" alt="Muebles Ideal"></div>
      <h1 class="wm">MI<span>STUDIO</span></h1><p>Programa Instagram y Facebook de Muebles Ideal. Entra con el mismo correo y contraseña del panel.</p>
      <form id="f-login" autocomplete="on">
        <label class="f">Correo<input type="email" id="l-email" autocomplete="username" required></label>
        <label class="f">Contraseña<input type="password" id="l-pass" autocomplete="current-password" required></label>
        <button class="btn ancho" type="submit" id="l-ok">Entrar</button>
        <div id="l-msg">${error ? `<div class="msg err">${esc(error)}</div>` : ""}</div>
      </form></div></div>`;
  $("f-login").addEventListener("submit", async ev => {
    ev.preventDefault(); const b = $("l-ok"); b.disabled = true; b.textContent = "Entrando…";
    try { await auth.signInWithEmailAndPassword($("l-email").value.trim(), $("l-pass").value); }
    catch (e) { $("l-msg").innerHTML = `<div class="msg err">${/password|credential|user-not-found/i.test(e.code || e.message) ? "Correo o contraseña incorrectos." : esc(e.message)}</div>`; b.disabled = false; b.textContent = "Entrar"; }
  });
}

/* =====================================================================
   Estructura: barra lateral (computadora) y barra inferior (teléfono)
   ===================================================================== */
const ICO = {
  calendario: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  cuadricula: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  crear: '<path d="M12 5v14M5 12h14"/>',
  bandeja: '<path d="M21 12h-6l-2 3h-2l-2-3H3"/><path d="M5.5 5.1 3 12v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6l-2.5-6.9A2 2 0 0 0 16.6 4H7.4a2 2 0 0 0-1.9 1.1z"/>',
  taller: '<path d="M3 21h18M5 21V9l7-5 7 5v12"/><path d="M9 21v-6h6v6"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const svg = (d, t = 22) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const NAV = [["calendario", "Calendario"], ["bandeja", "Bandeja"], ["crear", "Crear"], ["cuadricula", "Cuadrícula"], ["taller", "Del taller"], ["ajustes", "Ajustes"]];
function estadoMetaHTML(){
  if (!G) return `<span class="estado" id="est-meta"><i></i>Sin conectar</span>`;
  if (!META) return `<span class="estado" id="est-meta"><i></i>Revisando…</span>`;
  if (META.nunca) return `<span class="estado" id="est-meta"><i></i>Esperando el primer arranque</span>`;
  if (META.ok) return `<span class="estado" id="est-meta"><i class="ok"></i>@${esc(META.usuario || "instagram")}${META.facebook && !/^error/.test(META.facebook) ? " + Facebook" : ""}</span>`;
  return `<span class="estado" id="est-meta"><i class="mal"></i>Instagram sin conectar</span>`;
}
const TITULOS = { bandeja: "Bandeja de entrada", calendario: "Calendario", cuadricula: "Así se verá tu perfil", taller: "Del taller", ajustes: "Ajustes" };
function pintar(){
  const nuevos = APORTES.filter(a => a.estado === "nuevo").length;
  const act = ED ? "crear" : TAB;
  const items = NAV.map(([k, n]) => `<button type="button" class="nv ${k === "crear" ? "nv-crear" : ""}" data-nav="${k}" aria-current="${act === k ? "page" : "false"}">${svg(ICO[k], k === "crear" ? 24 : 21)}<span>${n}</span>${k === "taller" && nuevos ? `<b class="bd">${nuevos}</b>` : ""}</button>`).join("");
  const nB = MT ? sinLeerConvs().length + sinResponderComs().length : 0;
  $("app").innerHTML = `
    <div class="shell">
      <aside class="lado">
        <div class="marca"><span class="logo-c"><img src="logo-completo.png" alt=""></span><div><b class="wm">MI<span>STUDIO</span></b><small>Muebles Ideal</small></div></div>
        <nav>${items}</nav>
        <div class="lado-pie">${estadoMetaHTML()}<small>${esc(YO)}</small><button type="button" class="link" id="b-salir">Cerrar sesión</button></div>
      </aside>
      <div class="cuerpo">
        <header class="tope"><h1>${ED ? (ED.nuevo ? "Nueva publicación" : "Publicación") : TITULOS[TAB]}</h1><span class="tope-est">${estadoMetaHTML().replace('id="est-meta"', 'id="est-meta2"')}</span>
          ${!ED && TAB === "calendario" ? `<button type="button" class="btn mini suave solo-movil" data-nav="cuadricula">${svg(ICO.cuadricula, 18)}</button>` : ""}
          ${!ED && TAB !== "ajustes" && TAB !== "bandeja" ? `<button type="button" class="btn mini tope-nueva" id="b-top-nueva">${svg(ICO.crear, 18)} Nueva</button>` : ""}</header>
        <main id="contenido"></main>
      </div>
      <nav class="abajo">${items.replace(/<button type="button" class="nv " data-nav="cuadricula"[\s\S]*?<\/button>/, "")}</nav>
    </div>`;
  document.querySelectorAll("[data-nav]").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.nav;
    if (k === "crear") { abrirEditor(null); return; }
    TAB = k; ED = null; history.replaceState(null, "", "#" + TAB); pintar(); window.scrollTo(0, 0);
  }));
  $("b-salir").addEventListener("click", () => auth.signOut());
  const bn = $("b-top-nueva"); if (bn) bn.addEventListener("click", () => abrirEditor(null));
  pintarContenido(); if (nB) actualizarBadgeBandeja();
}
function pintarContenido(){
  try { return pintarContenido2(); }
  catch (e) { console.error(e); $("contenido").innerHTML = `<div class="msg err">Algo falló al mostrar esta pantalla: ${esc(e.message)}. Cierra la app y ábrela de nuevo; si sigue, mándale una foto de este mensaje a quien te ayuda con MISTUDIO.</div>`; }
}
function pintarContenido2(){
  if (ED) return pintarEditor();
  if (TAB === "bandeja") return pintarBandeja();
  if (TAB === "taller") return pintarTaller();
  if (TAB === "ajustes") return pintarAjustes();
  if (TAB === "cuadricula") return pintarCuadricula();
  pintarCalendario();
}

/* =====================================================================
   Calendario: mes y agenda
   ===================================================================== */
const diaClave = ms => { const d = new Date(ms); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); };
const horaTxt = ms => new Date(ms).toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" });
function tarjetaPost(p){
  const t = TIPOS[p.tipo] || TIPOS.foto;
  const dest = [p.destinos && p.destinos.ig ? "IG" : "", p.destinos && p.destinos.fb ? "FB" : ""].filter(Boolean).join(" · ");
  const primera = (p.texto || "").split("\n").find(l => l.trim()) || "(sin texto)";
  const falta = !(p.archivos && p.archivos.length);
  return `<button type="button" class="post" data-post="${p.id}">
    <span class="pm ${p.tipo}" style="${p.mini ? `background-image:url('${p.mini}')` : ""}">${p.mini ? "" : `<em class="ico">${t.ico}</em>`}</span>
    <span class="pt"><span class="pt1"><b>${esc(p.tema || primera)}</b></span>
      <small>${horaTxt(p.fechaMs)} · ${t.n} · ${esc(dest || "sin destino")}</small>
      <span class="pt2"><span class="chip ${p.estado}">${ESTADOS[p.estado] || p.estado}</span>${falta && p.estado !== "publicado" ? `<span class="chip falta">Falta foto o video</span>` : ""}${p.estado === "error" ? `<small class="err-t">${esc(p.error || "")}</small>` : ""}</span></span>
    <span class="flecha">›</span></button>`;
}
function pintarCalendario(){
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  if (!MES_VER) MES_VER = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  const semana = POSTS.filter(p => p.fechaMs >= Date.now() && p.fechaMs < Date.now() + 7 * 864e5);
  const listas = semana.filter(p => p.estado === "programado").length;
  const faltan = POSTS.filter(p => p.fechaMs >= Date.now() && !(p.archivos && p.archivos.length)).length;
  const errores = POSTS.filter(p => p.estado === "error").length;
  const publicadas = POSTS.filter(p => p.estado === "publicado" && new Date(p.fechaMs).getMonth() === hoy.getMonth()).length;
  const dic = POSTS.some(p => { const d = new Date(p.fechaMs); return d.getFullYear() === 2026 && d.getMonth() === 11; });
  $("contenido").innerHTML = `
    ${!G ? `<div class="aviso-c"><b>Falta un paso para que publique solo.</b> Ya puedes crear y guardar borradores; para que salgan a su hora, conecta GitHub e Instagram en Ajustes. <button type="button" class="btn mini" data-ir="ajustes">Ir a Ajustes</button></div>` : ""}
    <div class="kpis">
      <div class="kpi"><span>Próximos 7 días</span><b>${semana.length}</b><small>${listas} lista${listas === 1 ? "" : "s"} para salir</small></div>
      <div class="kpi ${faltan ? "alerta" : ""}"><span>Sin foto o video</span><b>${faltan}</b><small>por completar</small></div>
      <div class="kpi"><span>Publicadas este mes</span><b>${publicadas}</b><small>en Instagram y Facebook</small></div>
      <div class="kpi ${errores ? "mal" : ""}"><span>Con error</span><b>${errores}</b><small>${errores ? "revísalas" : "todo bien"}</small></div>
    </div>
    ${!dic ? `<div class="aviso-c plan"><div><b>Plan de diciembre</b><br>17 publicaciones con su texto ya escrito. Tú solo les pones la foto o el video.</div><button type="button" class="btn mini" id="b-plan">Cargar el plan</button></div>` : ""}
    <div class="seg" role="tablist"><button type="button" data-vc="mes" aria-selected="${VISTA_CAL === "mes"}">Mes</button><button type="button" data-vc="agenda" aria-selected="${VISTA_CAL === "agenda"}">Agenda</button></div>
    <div id="cal"></div>`;
  document.querySelectorAll("[data-ir]").forEach(b => b.addEventListener("click", () => { TAB = b.dataset.ir; pintar(); }));
  document.querySelectorAll("[data-vc]").forEach(b => b.addEventListener("click", () => { VISTA_CAL = b.dataset.vc; localStorage.setItem("rs-vista", VISTA_CAL); pintarCalendario(); }));
  const bp = $("b-plan"); if (bp) bp.addEventListener("click", cargarPlan);
  VISTA_CAL === "mes" ? pintarMes() : pintarAgenda();
}
function pintarMes(){
  const m = MES_VER, y = m.getFullYear(), mo = m.getMonth();
  const ini = new Date(y, mo, 1), dias = new Date(y, mo + 1, 0).getDate();
  const off = (ini.getDay() + 6) % 7; // lunes primero
  const hoyK = diaClave(Date.now());
  if (!DIA_SEL || new Date(DIA_SEL).getMonth() !== mo) DIA_SEL = (new Date().getMonth() === mo && new Date().getFullYear() === y) ? Date.now() : ini.getTime();
  let celdas = "";
  for (let i = 0; i < off; i++) celdas += `<div class="cd vacia"></div>`;
  for (let d = 1; d <= dias; d++) {
    const ms = new Date(y, mo, d).getTime(), k = diaClave(ms);
    const ps = POSTS.filter(p => diaClave(p.fechaMs) === k);
    const con = ps.find(p => p.mini);
    celdas += `<button type="button" class="cd ${k === hoyK ? "hoy" : ""} ${k === diaClave(DIA_SEL) ? "sel" : ""} ${con ? "foto" : ""}" data-dia="${ms}" style="${con ? `--img:url('${con.mini}')` : ""}">
      <span class="n">${d}</span>${ps.length ? `<span class="pts">${ps.slice(0, 4).map(p => `<i class="${p.estado}${p.archivos && p.archivos.length ? "" : " falta"}"></i>`).join("")}</span>` : ""}${ps.length > 1 ? `<span class="cnt">${ps.length}</span>` : ""}</button>`;
  }
  const delDia = POSTS.filter(p => diaClave(p.fechaMs) === diaClave(DIA_SEL));
  const dd = new Date(DIA_SEL);
  $("cal").innerHTML = `
    <div class="mes-c">
      <div class="mes-top"><button type="button" class="ic" id="m-ant" aria-label="Mes anterior">‹</button><h2>${MESES[mo][0].toUpperCase() + MESES[mo].slice(1)} ${y}</h2><button type="button" class="ic" id="m-sig" aria-label="Mes siguiente">›</button></div>
      <div class="sem">${["L", "M", "M", "J", "V", "S", "D"].map(x => `<span>${x}</span>`).join("")}</div>
      <div class="grid-m">${celdas}</div>
      <div class="ley"><span><i class="programado"></i>Programada</span><span><i class="borrador"></i>Borrador</span><span><i class="publicado"></i>Publicada</span><span><i class="error"></i>Error</span></div>
    </div>
    <div class="dia-c"><div class="dia-t"><h3>${DIAS[dd.getDay()][0].toUpperCase() + DIAS[dd.getDay()].slice(1)} ${dd.getDate()} de ${MESES[dd.getMonth()]}</h3><button type="button" class="btn mini suave" id="d-nueva">+ Para este día</button></div>
      ${delDia.length ? delDia.map(tarjetaPost).join("") : `<p class="vacio">Nada programado este día.</p>`}</div>`;
  $("m-ant").addEventListener("click", () => { MES_VER = new Date(y, mo - 1, 1); DIA_SEL = null; pintarMes(); });
  $("m-sig").addEventListener("click", () => { MES_VER = new Date(y, mo + 1, 1); DIA_SEL = null; pintarMes(); });
  document.querySelectorAll("[data-dia]").forEach(b => b.addEventListener("click", () => { DIA_SEL = +b.dataset.dia; pintarMes(); if (innerWidth < 900) setTimeout(() => document.querySelector(".dia-c").scrollIntoView({ behavior: "smooth", block: "start" }), 50); }));
  $("d-nueva").addEventListener("click", () => {
    const [h, mi] = (PREF.hora || "18:15").split(":").map(Number); const f = new Date(DIA_SEL); f.setHours(h, mi || 0, 0, 0);
    abrirEditor(null, [], { fechaMs: Math.max(f.getTime(), Date.now() + 30 * 60e3) });
  });
  enlazarPosts();
}
function pintarAgenda(){
  const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
  const prox = POSTS.filter(p => p.fechaMs >= hoy0.getTime() || p.estado === "programado" || p.estado === "error");
  const pas = POSTS.filter(p => !prox.includes(p)).reverse();
  let html = "", ult = "";
  for (const p of prox) {
    const k = diaClave(p.fechaMs), d = new Date(p.fechaMs);
    if (k !== ult) { ult = k; html += `<div class="dia ${k === diaClave(Date.now()) ? "hoy" : ""}">${DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)} ${d.getDate()} <small>${MESES[d.getMonth()]}</small></div>`; }
    html += tarjetaPost(p);
  }
  $("cal").innerHTML = `${prox.length ? html : `<p class="vacio">Aún no hay publicaciones programadas.</p>`}
    ${pas.length ? `<details class="pasadas" ${verPasados ? "open" : ""}><summary>Ya publicadas y pasadas (${pas.length})</summary>${pas.map(tarjetaPost).join("")}</details>` : ""}`;
  const det = document.querySelector(".pasadas"); if (det) det.addEventListener("toggle", () => verPasados = det.open);
  enlazarPosts();
}
function enlazarPosts(){ document.querySelectorAll("[data-post]").forEach(b => b.addEventListener("click", () => abrirEditor(POSTS.find(p => p.id === b.dataset.post)))); }

/* =====================================================================
   Cuadrícula: así se verá el perfil de Instagram
   ===================================================================== */
function pintarCuadricula(){
  const feed = POSTS.filter(p => p.tipo !== "historia" && (p.destinos || {}).ig !== false).slice().sort((a, b) => b.fechaMs - a.fechaMs);
  const hist = POSTS.filter(p => p.tipo === "historia" && p.fechaMs >= Date.now() - 864e5).sort((a, b) => a.fechaMs - b.fechaMs);
  $("contenido").innerHTML = `
    <div class="perfil-ig">
      <div class="pi-top"><span class="pi-av"><img src="${META && META.foto ? esc(META.foto) : "logo-completo.png"}" alt="" onerror="this.src='logo-completo.png'"></span>
        <div class="pi-num"><div><b>${META && META.publicaciones != null ? META.publicaciones.toLocaleString("es-VE") : "—"}</b><small>publicaciones</small></div><div><b>${META && META.seguidores != null ? META.seguidores.toLocaleString("es-VE") : "—"}</b><small>seguidores</small></div><div><b>${META && META.seguidos != null ? META.seguidos.toLocaleString("es-VE") : "—"}</b><small>seguidos</small></div></div></div>
      <b class="pi-nom">@${esc((META && META.usuario) || "camas_ideal2020")}</b>
      ${META && META.bio ? `<p class="pi-bio">${esc(META.bio)}</p>` : ""}
      ${hist.length ? `<div class="pi-hist">${hist.slice(0, 8).map(p => `<button type="button" data-post="${p.id}"><span style="${p.mini ? `background-image:url('${p.mini}')` : ""}"></span><small>${new Date(p.fechaMs).getDate()} ${MESES[new Date(p.fechaMs).getMonth()].slice(0, 3)}</small></button>`).join("")}</div>` : ""}
      <p class="ayuda" style="margin:12px 0 8px">Arriba lo que viene, abajo lo que ya salió. Toca una para abrirla.</p>
      <div class="pi-grid">${feed.map(p => `<button type="button" class="pg ${p.estado}" data-post="${p.id}" style="${p.mini ? `background-image:url('${p.mini}')` : ""}">
        ${p.mini ? "" : `<em>${TIPOS[p.tipo].ico}</em>`}${p.tipo === "reel" ? `<i class="tg">▶</i>` : p.tipo === "carrusel" ? `<i class="tg">❐</i>` : ""}
        ${p.estado !== "publicado" ? `<span class="pf">${new Date(p.fechaMs).getDate()} ${MESES[new Date(p.fechaMs).getMonth()].slice(0, 3)} · ${ESTADOS[p.estado]}</span>` : ""}</button>`).join("") || `<p class="vacio" style="grid-column:1/-1">Todavía no hay publicaciones.</p>`}</div>
    </div>`;
  enlazarPosts();
}

/* =====================================================================
   Vista previa del editor: Instagram o Facebook
   ===================================================================== */
function previewIG(){
  const el = $("ig-prev"); if (!el || !ED) return;
  const e = ED, ta = $("ed-texto"), lk = $("ed-link");
  const t = textosFinales(ta ? ta.value : e.texto, lk ? lk.value : e.link);
  const m = e.medios[0];
  const usuario = (META && META.usuario) || "camas_ideal2020";
  const vert = e.tipo === "reel" || e.tipo === "historia";
  const ratio = vert ? "9/16" : m && m.w && m.h ? `${m.w}/${m.h}` : "4/5";
  const poster = e.tipo === "reel" || (m && m.tipo === "vid") ? (e.portadaBlob ? (e.posterUrl = e.posterUrl || URL.createObjectURL(e.portadaBlob)) : e.mini) : "";
  const media = !m ? `<div class="pv-vacio">${TIPOS[e.tipo].ico}<small>${e.tipo === "reel" ? "Arma el Reel" : "Agrega la foto"}</small></div>`
    : m.tipo === "vid" ? `<video src="${esc(m.url)}" ${poster ? `poster="${esc(poster)}"` : ""} muted playsinline loop autoplay></video>` : `<img src="${esc(m.url)}" alt="">`;
  const cap = esc(t.ig).replace(/(#[^\s#]+)/g, '<span class="ht">$1</span>');
  const corto = t.ig.length > 125;
  const fecha = new Date(e.fechaMs).toLocaleString("es-VE", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  let tel;
  if (PREV_RED === "fb") {
    tel = `<div class="tel fb"><div class="fb-top"><span class="av"><img src="logo-completo.png" alt=""></span><div><b>Muebles Ideal</b><small>${fecha} · 🌐</small></div></div>
      <div class="fb-txt">${esc(t.fb).replace(/(https?:\/\/[^\s]+)/g, '<span class="lnk">$1</span>').replace(/(#[^\s#]+)/g, '<span class="lnk">$1</span>')}</div>
      <div class="tel-media" style="aspect-ratio:${vert ? "4/5" : ratio}">${media}</div>
      <div class="fb-acc"><span>👍 Me gusta</span><span>💬 Comentar</span><span>↗ Compartir</span></div></div>`;
  } else if (e.tipo === "historia") {
    tel = `<div class="tel hist"><div class="tel-media" style="aspect-ratio:9/16">${media}<div class="h-bar"><i></i></div><div class="h-top"><span class="av"><img src="logo-completo.png" alt=""></span><b>${esc(usuario)}</b><small>ahora</small></div></div></div>`;
  } else if (e.tipo === "reel") {
    tel = `<div class="tel reel"><div class="tel-media" style="aspect-ratio:9/16">${media}<div class="r-cap"><div class="r-u"><span class="av"><img src="logo-completo.png" alt=""></span><b>${esc(usuario)}</b><span class="seg-b">Seguir</span></div><p>${esc(t.ig.split("\n")[0]).slice(0, 90)}${t.ig.length > 90 ? "…" : ""}</p></div><div class="r-acc"><span>♡</span><span>💬</span><span>➤</span></div></div></div>`;
  } else {
    tel = `<div class="tel"><div class="tel-top"><span class="av"><img src="logo-completo.png" alt=""></span><div><b>${esc(usuario)}</b><small>Mariara, Carabobo</small></div><span class="mas">···</span></div>
      <div class="tel-media" style="aspect-ratio:${ratio}">${media}${e.tipo === "carrusel" && e.medios.length > 1 ? `<span class="c-n">1/${e.medios.length}</span>` : ""}</div>
      <div class="tel-acc"><span>♡</span><span>💬</span><span>➤</span>${e.tipo === "carrusel" && e.medios.length > 1 ? `<span class="pts-c">${e.medios.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</span>` : ""}<span class="gd">🔖</span></div>
      <div class="tel-cap"><b>${esc(usuario)}</b> <span class="cap ${corto ? "corto" : ""}">${cap || '<span class="gris">(sin texto)</span>'}</span>${corto ? `<button type="button" class="mas-t">más</button>` : ""}</div>
      <small class="tel-f">${fecha}</small></div>`;
  }
  el.innerHTML = `<div class="pv-seg"><button type="button" data-pv="ig" aria-pressed="${PREV_RED === "ig"}">Instagram</button><button type="button" data-pv="fb" aria-pressed="${PREV_RED === "fb"}">Facebook</button></div>${tel}`;
  el.querySelectorAll("[data-pv]").forEach(b => b.addEventListener("click", () => { PREV_RED = b.dataset.pv; previewIG(); }));
  const mt = el.querySelector(".mas-t"); if (mt) mt.addEventListener("click", () => { el.querySelector(".cap").classList.remove("corto"); mt.remove(); });
}
/* =====================================================================
   Editor de publicación
   ===================================================================== */
const idNuevo = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function siguienteHueco(){
  const [h, m] = (PREF.hora || "18:15").split(":").map(Number);
  const d = new Date(); d.setHours(h, m || 0, 0, 0);
  if (d.getTime() < Date.now() + 30 * 60e3) d.setDate(d.getDate() + 1);
  while (POSTS.some(p => diaClave(p.fechaMs) === diaClave(d.getTime()) && p.tipo !== "historia")) d.setDate(d.getDate() + 1);
  return d.getTime();
}
const aLocal = ms => { const d = new Date(ms); const z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
function abrirEditor(p, medios, extra){
  TAB = "calendario";
  ED = p ? {
    id: p.id, nuevo: false, tipo: p.tipo, destinos: Object.assign({ ig: true, fb: true }, p.destinos), fechaMs: p.fechaMs, texto: p.texto || "", tema: p.tema || "", link: p.link || "",
    estado: p.estado, error: p.error || "", resultado: p.resultado || {},
    medios: (p.archivos || []).map(a => ({ tipo: a.tipo, ruta: a.ruta, url: G ? GH.raw(a.ruta) : "", w: a.w, h: a.h })), portada: p.portada || null, mini: p.mini || "", archivosViejos: (p.archivos || []).map(a => a.ruta).concat(p.portada ? [p.portada] : [])
  } : { id: idNuevo(), nuevo: true, tipo: "foto", destinos: { ig: true, fb: true }, fechaMs: siguienteHueco(), texto: "", tema: "", link: "pagina", estado: "borrador", medios: [], portada: null, mini: "", archivosViejos: [] };
  if (medios && medios.length) { ED.medios = medios; if (!p) ED.tipo = medios.some(m => m.tipo === "vid") ? "reel" : medios.length > 1 ? "carrusel" : "foto"; }
  if (extra) Object.assign(ED, extra);
  pintar(); window.scrollTo(0, 0);
}
function pintarEditor(){
  const e = ED, bloqueado = e.estado === "publicado";
  const t = TIPOS[e.tipo];
  const maxM = e.tipo === "carrusel" ? 10 : 1;
  const puedeVid = e.tipo !== "foto";
  const acepta = e.tipo === "foto" ? "image/*" : e.tipo === "reel" ? "video/*" : "image/*,video/*";
  $("contenido").innerHTML = `<div class="ed-grid"><div class="ed-form">
    <div class="card"><h2>${e.nuevo ? "Nueva publicación" : bloqueado ? "Publicación ya publicada" : "Editar publicación"} <span class="der"><button type="button" class="btn mini borde" id="ed-cerrar">Cerrar</button></span></h2>
      ${e.tema ? `<div class="msg warn" style="margin:0 0 12px"><b>Qué grabar o fotografiar:</b> ${esc(e.tema)}</div>` : ""}
      ${e.estado === "error" ? `<div class="msg err" style="margin:0 0 12px"><b>No se pudo publicar:</b> ${esc(e.error)}<br>Corrige y vuelve a programarla.</div>` : ""}
      ${bloqueado ? `<div class="msg ok" style="margin:0 0 12px">Salió el ${new Date(e.fechaMs).toLocaleString("es-VE", { dateStyle: "long", timeStyle: "short" })}. ${e.resultado.ig && e.resultado.ig.permalink ? `<a href="${esc(e.resultado.ig.permalink)}" target="_blank" rel="noopener">Ver en Instagram</a>` : ""}</div>` : ""}
      <div class="chips" role="group" aria-label="Tipo">${Object.entries(TIPOS).map(([k, v]) => `<button type="button" data-tipo="${k}" aria-pressed="${e.tipo === k}" ${bloqueado ? "disabled" : ""}>${v.ico} ${v.n}</button>`).join("")}</div>
      <p class="ayuda" style="margin:8px 0 0">${e.tipo === "foto" ? "Una foto en el feed (cuadrada o vertical 4:5)." : e.tipo === "carrusel" ? "Hasta 10 fotos que se deslizan. Todas con el mismo formato." : e.tipo === "reel" ? "Video vertical. Puedes unir varios clips del taller, ponerles texto y tu logo." : "Foto o video vertical que dura 24 horas."}</p>
    </div>
    <div class="card"><h2>${e.tipo === "reel" ? "Video" : e.tipo === "historia" ? "Foto o video" : e.tipo === "carrusel" ? `Fotos (${e.medios.length}/10)` : "Foto"}</h2>
      ${e.tipo === "reel" ? `
        ${e.medios[0] ? `<div class="medios"><div class="medio" style="aspect-ratio:9/16"><video src="${esc(e.medios[0].url)}" ${e.portadaBlob || e.mini ? `poster="${esc(e.portadaBlob ? (e.posterUrl = e.posterUrl || URL.createObjectURL(e.portadaBlob)) : e.mini)}"` : ""} muted playsinline preload="metadata" controls></video>${bloqueado ? "" : `<button type="button" class="x" data-quitar="0" aria-label="Quitar">×</button>`}</div></div>` : ""}
        ${bloqueado ? "" : `<div class="acc" style="margin-top:10px"><button type="button" class="btn azul" id="ed-reel">${e.medios[0] ? "Volver a armar el Reel" : "Armar el Reel con mis clips"}</button></div>`}
      ` : `
        <div class="medios">
          ${e.medios.map((m, i) => `<div class="medio" style="aspect-ratio:${m.w && m.h ? m.w + "/" + m.h : "4/5"}">${m.tipo === "vid" ? `<video src="${esc(m.url)}" muted playsinline preload="metadata"></video><span>Video</span>` : `<img src="${esc(m.url)}" alt="">`}${bloqueado ? "" : `<button type="button" class="x" data-quitar="${i}" aria-label="Quitar">×</button>${m.tipo === "img" ? `<button type="button" class="ed" data-editar="${i}">Editar</button>` : ""}`}</div>`).join("")}
          ${!bloqueado && e.medios.length < maxM ? `<label class="agregar">+ Agregar${puedeVid ? " foto o video" : " foto"}<br><small style="font-weight:400;color:var(--muted)">del teléfono</small><input type="file" accept="${acepta}" ${e.tipo === "carrusel" ? "multiple" : ""} id="ed-arch"></label>` : ""}
          ${!bloqueado && e.medios.length < maxM && APORTES.length ? `<button type="button" class="agregar" id="ed-taller" style="background:none">+ Del taller<br><small style="font-weight:400;color:var(--muted)">lo que subió el equipo</small></button>` : ""}
        </div>
        ${e.medios.some(m => m.tipo === "img" && !m.editado && !m.ruta) ? `<p class="ayuda" style="margin:10px 0 0">Toca <b>Editar</b> para recortar, poner tu logo, una plantilla o el enlace.</p>` : ""}`}
    </div>
    <div class="card"><h2>Texto <span class="der">${!bloqueado ? `<button type="button" class="btn mini azul" id="ed-ia" ${CLAVE ? "" : "disabled title='Conecta la IA (Gemini) en Ajustes'"}>✨ Escribir con IA</button>` : ""}</span></h2>
      <div id="ia-zona"></div>
      <textarea id="ed-texto" ${bloqueado ? "readonly" : ""} placeholder="Escribe el texto de la publicación…">${esc(e.texto)}</textarea>
      <div class="cont" id="ed-cont"></div>
      ${!bloqueado ? `<div class="acc" style="margin-top:6px"><button type="button" class="btn mini suave" id="ed-hash">+ Mis hashtags</button></div>` : ""}
      <label class="f" style="margin-top:12px">Agregar enlace
        <select id="ed-link" ${bloqueado ? "disabled" : ""}>
          <option value="">Sin enlace</option>
          <option value="pagina" ${e.link === "pagina" ? "selected" : ""}>Página web (catálogo y cotización)</option>
          <option value="whatsapp" ${e.link === "whatsapp" ? "selected" : ""}>WhatsApp</option>
          <option value="ambos" ${e.link === "ambos" ? "selected" : ""}>Página web y WhatsApp</option>
        </select>
        <small>En Instagram los enlaces del texto no se pueden tocar, así que dice “${esc(PREF.textoLink)}” y pone el WhatsApp. En Facebook sí sale el enlace para tocar.</small></label>
      <details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700;color:var(--azul)">Ver cómo queda en Instagram y en Facebook</summary>
        <p class="ayuda" style="margin:10px 0 4px"><b>Instagram</b></p><div class="vista-prev" id="pv-ig"></div>
        <p class="ayuda" style="margin:10px 0 4px"><b>Facebook</b></p><div class="vista-prev" id="pv-fb"></div></details>
    </div>
    <div class="card"><h2>Cuándo y dónde</h2>
      <div class="fila">
        <label class="f">Fecha y hora<input type="datetime-local" id="ed-fecha" value="${aLocal(e.fechaMs)}" ${bloqueado ? "disabled" : ""}></label>
        <div class="f" style="display:flex;flex-direction:column;gap:8px;font-weight:700;font-size:.84rem">Publicar en
          <label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" id="ed-ig" ${e.destinos.ig ? "checked" : ""} ${bloqueado ? "disabled" : ""}> Instagram</label>
          <label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" id="ed-fb" ${e.destinos.fb ? "checked" : ""} ${bloqueado ? "disabled" : ""}> Facebook</label></div>
      </div>
      ${bloqueado ? "" : `<button type="button" class="btn mini suave" id="ed-sug" style="margin-top:10px">✨ Sugerir día y hora</button>`}
      <p class="ayuda" style="margin:10px 0 0" id="ed-porque">${esc(e.porqueFecha || "Sale entre 0 y 20 minutos después de la hora elegida. Tus seguidores están más activos de lunes a miércoles, de 6 a 9 p. m.")}</p>
      <div id="ed-msg"></div>
      ${bloqueado ? `<div class="acc" style="margin-top:14px"><button type="button" class="btn suave" id="ed-dup">Duplicar para volver a usarla</button><button type="button" class="btn peligro" id="ed-borrar">Quitar del calendario</button></div>` : `
      <div class="acc" style="margin-top:14px">
        <button type="button" class="btn" id="ed-prog">${e.estado === "programado" ? "Guardar cambios" : "Programar"}</button>
        <button type="button" class="btn azul" id="ed-ahora">Publicar ahora</button>
        <button type="button" class="btn borde" id="ed-borr">Guardar como borrador</button>
        ${!e.nuevo ? `<button type="button" class="btn peligro" id="ed-borrar">Borrar</button>` : ""}
      </div>`}
    </div></div><aside class="ed-prev"><div id="ig-prev"></div></aside></div>`;
  const on = (id, f) => { const el = $(id); if (el) el.addEventListener("click", f); };
  on("ed-cerrar", cerrarEditor);
  document.querySelectorAll("[data-tipo]").forEach(b => b.addEventListener("click", () => {
    leerCampos(); const nt = b.dataset.tipo;
    if (nt === e.tipo) return;
    if (nt === "foto") e.medios = e.medios.filter(m => m.tipo === "img").slice(0, 1);
    else if (nt === "historia") e.medios = e.medios.slice(0, 1);
    else if (nt === "reel") e.medios = e.medios.filter(m => m.tipo === "vid").slice(0, 1);
    else e.medios = e.medios.slice(0, 10);
    e.tipo = nt; pintarEditor();
  }));
  document.querySelectorAll("[data-quitar]").forEach(b => b.addEventListener("click", ev => { ev.stopPropagation(); leerCampos(); e.medios.splice(+b.dataset.quitar, 1); if (e.tipo === "reel") e.portada = null; pintarEditor(); }));
  document.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", ev => { ev.stopPropagation(); leerCampos(); editarImagen(+b.dataset.editar); }));
  const fa = $("ed-arch"); if (fa) fa.addEventListener("change", async () => {
    leerCampos();
    const fs = [...fa.files].slice(0, maxM - e.medios.length);
    for (const f of fs) e.medios.push(await medioDeArchivo(f));
    pintarEditor();
    const pend = e.medios.findIndex(m => m.tipo === "img" && !m.editado && !m.ruta);
    if (pend >= 0 && fs.length === 1 && e.tipo !== "carrusel") editarImagen(pend);
  });
  on("ed-taller", () => { leerCampos(); elegirDelTaller(); });
  on("ed-reel", () => { leerCampos(); editorReel(); });
  on("ed-ia", escribirIA);
  on("ed-hash", () => { const ta = $("ed-texto"); const h = PREF.hashtags || ""; if (h && !ta.value.includes(h)) ta.value = ta.value.replace(/\s+$/, "") + (ta.value.trim() ? "\n\n" : "") + h; vistaTexto(); });
  ["ed-texto", "ed-link", "ed-fecha"].forEach(id => { const el = $(id); if (el) { el.addEventListener("input", vistaTexto); el.addEventListener("change", vistaTexto); } });
  on("ed-sug", () => { const sf = sugerirFecha(e.id); e.fechaMs = sf.ms; e.porqueFecha = sf.porque; $("ed-fecha").value = aLocal(sf.ms); $("ed-porque").textContent = sf.porque; vistaTexto(); });
  on("ed-prog", () => guardarPost("programado"));
  on("ed-ahora", () => guardarPost("programado", true));
  on("ed-borr", () => guardarPost("borrador"));
  on("ed-borrar", borrarPost);
  on("ed-dup", () => { const p = POSTS.find(x => x.id === e.id); abrirEditor(null, [], { texto: p.texto, tema: p.tema, tipo: p.tipo, link: p.link }); });
  vistaTexto();
}
function leerCampos(){
  if (!ED || !$("ed-texto")) return;
  ED.texto = $("ed-texto").value;
  ED.link = $("ed-link").value;
  const f = $("ed-fecha").value; if (f) ED.fechaMs = new Date(f).getTime();
  ED.destinos = { ig: $("ed-ig").checked, fb: $("ed-fb").checked };
}
function cerrarEditor(){ ED = null; history.replaceState(null, "", "#calendario"); pintar(); }
const waTxt = () => { const n = String(PREF.whatsapp || "").replace(/\D/g, ""); return n.startsWith("58") ? "0" + n.slice(2, 5) + "-" + n.slice(5, 8) + "-" + n.slice(8) : n; };
function textosFinales(texto, link){
  let ig = (texto || "").trim(), fb = ig;
  const pag = link === "pagina" || link === "ambos", wa = link === "whatsapp" || link === "ambos";
  const extraIg = [], extraFb = [];
  if (pag) { extraIg.push("👉 " + PREF.textoLink); extraFb.push("👉 Catálogo y cotización: " + PREF.pagina); }
  if (wa) { extraIg.push("📲 WhatsApp: " + waTxt()); extraFb.push("📲 WhatsApp: https://wa.me/" + String(PREF.whatsapp).replace(/\D/g, "")); }
  /* Los hashtags quedan al final */
  const corte = (t, extra) => { if (!extra.length) return t; const m = t.match(/\n\s*((?:#[^\s#]+\s*)+)$/); return m ? t.slice(0, m.index).trim() + "\n\n" + extra.join("\n") + "\n\n" + m[1].trim() : t + "\n\n" + extra.join("\n"); };
  return { ig: corte(ig, extraIg), fb: corte(fb, extraFb) };
}
function vistaTexto(){
  if (!$("ed-texto")) return;
  const t = textosFinales($("ed-texto").value, $("ed-link").value);
  $("pv-ig").textContent = t.ig || "(vacío)"; $("pv-fb").textContent = t.fb || "(vacío)";
  const n = t.ig.length, h = (t.ig.match(/#[^\s#]+/g) || []).length;
  $("ed-cont").textContent = `${n} / 2.200 caracteres · ${h} / 30 hashtags`;
  $("ed-cont").style.color = n > 2200 || h > 30 ? "var(--bad)" : "";
  const f = $("ed-fecha"); if (f && f.value && ED) ED.fechaMs = new Date(f.value).getTime();
  previewIG();
}
function msgEd(t, cl){ const m = $("ed-msg"); if (m) m.innerHTML = t ? `<div class="msg ${cl || "err"}">${t}</div>` : ""; }

/* Archivos → medios */
async function medioDeArchivo(f){
  const vid = /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
  const m = { tipo: vid ? "vid" : "img", blob: f, orig: f, url: URL.createObjectURL(f) };
  if (!vid) { const im = await cargarImg(m.url); m.w = im.naturalWidth; m.h = im.naturalHeight; }
  return m;
}
const cargarImg = src => new Promise((ok, mal) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => mal(new Error("No pude abrir la imagen")); i.src = src; });

/* Guardar: sube los archivos a GitHub, escribe la cola y guarda en Firestore */
async function guardarPost(estado, ahora){
  if (guardando) return;
  leerCampos();
  const e = ED;
  if (ahora) e.fechaMs = Date.now();
  const t = textosFinales(e.texto, e.link);
  if (estado === "programado") {
    if (!G) return msgEd("Para programar, primero conecta GitHub en la pestaña Ajustes. Mientras tanto puedes guardarla como borrador.");
    if (!e.medios.length) return msgEd(e.tipo === "reel" ? "Falta el video. Toca “Armar el Reel con mis clips”." : "Falta la foto o el video.");
    if (!e.destinos.ig && !e.destinos.fb) return msgEd("Elige Instagram, Facebook o los dos.");
    if (e.tipo !== "historia" && !e.texto.trim()) return msgEd("Escribe el texto o usa “Escribir con IA”.");
    if (t.ig.length > 2200) return msgEd("El texto pasa de 2.200 caracteres: Instagram no lo acepta.");
    if ((t.ig.match(/#[^\s#]+/g) || []).length > 30) return msgEd("Instagram acepta máximo 30 hashtags.");
    if (e.fechaMs < Date.now() - 5 * 60e3 && !ahora) return msgEd("Esa fecha ya pasó. Elige una hora futura o toca “Publicar ahora”.");
    if (e.tipo === "foto" || e.tipo === "carrusel") {
      const r = e.medios.filter(m => m.tipo === "img").map(m => m.w / m.h);
      if (r.some(x => x < 0.79 || x > 1.92)) return msgEd("Instagram solo acepta fotos del feed entre vertical 4:5 y horizontal. Toca <b>Editar</b> y elige el formato 1:1 o 4:5.");
    }
    if (e.tipo === "historia" && e.medios[0].tipo === "img") { const m = e.medios[0]; if (m.w / m.h > 0.7) return msgEd("Para la historia, edita la foto y deja el formato vertical 9:16."); }
  }
  guardando = true;
  ["ed-prog", "ed-ahora", "ed-borr"].forEach(id => { const b = $(id); if (b) b.disabled = true; });
  msgEd(`<span class="pensando" style="background:none;padding:0"><i></i>Guardando${e.medios.some(m => !m.ruta) ? " y subiendo los archivos" : ""}…</span>`, "ok");
  try {
    const subir = [];
    /* Archivos nuevos o editados */
    let n = 0;
    for (const m of e.medios) {
      n++;
      if (m.ruta && !m.blob) continue;
      if (!G) throw new Error("Para guardar fotos o videos, primero conecta GitHub en Ajustes. Sin archivos sí puedes guardar el borrador.");
      const ext = m.tipo === "vid" ? (/quicktime|mov/i.test(m.blob.type || "") ? "mov" : "mp4") : "jpg";
      let blob = m.blob;
      if (m.tipo === "img" && !m.editado) { const r = await aJpeg(m.blob); blob = r.blob; m.w = r.w; m.h = r.h; }
      if (blob.size > (m.tipo === "vid" ? 95e6 : 8e6)) throw new Error(m.tipo === "vid" ? "El video pesa más de 95 MB. Recórtalo o ármalo de nuevo en 720p." : "La foto pesa demasiado.");
      m.ruta = `media/${e.id}/${n}-${Date.now().toString(36)}.${ext}`;
      subir.push({ ruta: m.ruta, b64: await blobB64(blob) });
      m.blob = null; m.subido = true;
    }
    if (e.portadaBlob) { e.portada = `media/${e.id}/portada-${Date.now().toString(36)}.jpg`; subir.push({ ruta: e.portada, b64: await blobB64(e.portadaBlob) }); e.portadaBlob = null; }
    /* Miniatura */
    if (!e.mini || subir.length) e.mini = await miniatura(e);
    const usadas = e.medios.map(m => m.ruta).concat(e.portada ? [e.portada] : []);
    const borrar = (e.archivosViejos || []).filter(r => !usadas.includes(r)).map(r => ({ ruta: r, borrar: true }));
    const cola = `cola/${e.id}.json`;
    const enCola = (e.archivosViejos || []).length || POSTS.some(p => p.id === e.id && (p.estado === "programado" || p.estado === "error"));
    const archivos = e.medios.map(m => ({ ruta: m.ruta, tipo: m.tipo, w: m.w || 0, h: m.h || 0 }));
    const fechaISO = new Date(e.fechaMs).toISOString();
    if (estado === "programado") subir.push({ ruta: cola, texto: JSON.stringify({ id: e.id, tipo: e.tipo, destinos: e.destinos, fecha: fechaISO, texto: t.ig, textoFb: t.fb, archivos: archivos.map(a => ({ ruta: a.ruta, tipo: a.tipo })), portada: e.portada || null, estado: "programado", intentos: 0 }, null, 2) });
    else if (G && enCola) { const ex = await GH.api(`contents/${cola}?ref=${GH.rama()}`, { ok404: true }); if (ex) subir.push({ ruta: cola, borrar: true }); }
    if (subir.length || borrar.length) await GH.commit(subir.concat(borrar), `${estado === "programado" ? "Programar" : "Borrador"}: ${TIPOS[e.tipo].n} del ${fechaISO.slice(0, 10)}`);
    const datos = { tipo: e.tipo, destinos: e.destinos, fechaMs: e.fechaMs, fechaISO, texto: e.texto, link: e.link || "", tema: e.tema || "", estado, error: "", archivos, portada: e.portada || null, mini: e.mini || "", actualizado: FV.serverTimestamp(), por: YO };
    if (e.nuevo) datos.creado = FV.serverTimestamp();
    await db.collection("redes").doc(e.id).set(datos, { merge: true });
    if (e.aporteId) { await db.collection("redes_aportes").doc(e.aporteId).update({ estado: "usado", postId: e.id }).catch(() => {}); const ap = APORTES.find(a => a.id === e.aporteId); if (ap) ap.estado = "usado"; }
    await cargarPosts();
    toast(estado === "borrador" ? "Borrador guardado." : ahora ? "Enviado. Sale en unos minutos ✓" : `Programado para el ${new Date(e.fechaMs).toLocaleString("es-VE", { weekday: "long", day: "numeric", hour: "numeric", minute: "2-digit" })} ✓`);
    ED = null; pintar();
  } catch (err) {
    console.error(err); msgEd(esc(err.message || "No se pudo guardar."));
    ["ed-prog", "ed-ahora", "ed-borr"].forEach(id => { const b = $(id); if (b) b.disabled = false; });
  } finally { guardando = false; }
}
async function borrarPost(){
  const e = ED;
  if (!confirm(e.estado === "publicado" ? "¿Quitarla del calendario? En Instagram sigue publicada." : "¿Borrar esta publicación?")) return;
  try {
    if (G && (e.archivosViejos || []).length || (G && e.estado === "programado")) {
      const quitar = (e.archivosViejos || []).map(r => ({ ruta: r, borrar: true }));
      const ex = await GH.api(`contents/cola/${e.id}.json?ref=${GH.rama()}`, { ok404: true });
      if (ex) quitar.push({ ruta: `cola/${e.id}.json`, borrar: true });
      if (quitar.length) await GH.commit(quitar, "Borrar publicación " + e.id);
    }
    await db.collection("redes").doc(e.id).delete();
    POSTS = POSTS.filter(p => p.id !== e.id); toast("Borrada."); ED = null; pintar();
  } catch (err) { msgEd(esc(err.message)); }
}
async function aJpeg(blob, max = 1440){
  const url = URL.createObjectURL(blob); const im = await cargarImg(url);
  const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  return { blob: await new Promise(r => c.toBlob(r, "image/jpeg", .9)), w: c.width, h: c.height };
}
async function miniatura(e){
  try {
    let src;
    if (e.tipo === "reel" || (e.medios[0] && e.medios[0].tipo === "vid")) { if (!e.miniBlob) return e.mini || ""; src = URL.createObjectURL(e.miniBlob); }
    else if (e.medios[0]) src = e.medios[0].url; else return "";
    const im = await cargarImg(src);
    const c = document.createElement("canvas"), k = 200 / Math.max(im.naturalWidth, im.naturalHeight);
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", .7);
  } catch (err) { return e.mini || ""; }
}

/* =====================================================================
   Editor de imagen: recorte, ajustes, logo, plantillas y enlace
   ===================================================================== */
const PLANT = {
  ninguna: { n: "Sin plantilla" },
  nuevo: { n: "Nuevo modelo", t: "Cama Estocolmo", s: "Hecha a tu medida" },
  cotiza: { n: "Cotiza", t: "Hecha a tu medida", s: "" },
  entrega: { n: "Entrega", t: "Entregado en Valencia", s: "Gracias por confiar en nosotros" },
  telas: { n: "Telas y colores", t: "Elige tu tela", s: "Lino · Pana · Bouclé", colores: "gris, beige, azul, verde, mostaza, negro" },
  antes: { n: "Antes y después", t: "", s: "" },
  navidad: { n: "Navidad", t: "Estrena cuarto esta Navidad", s: "Pedidos hasta el 15 de diciembre" },
  titulo: { n: "Solo título", t: "Así se hace una cama tapizada", s: "" }
};
const COLORES = { gris: "#8d8f94", "gris oscuro": "#4b4e55", beige: "#d8c3a5", crema: "#efe6d2", azul: "#2c4a8a", "azul marino": "#1b2a4e", verde: "#3f6b4f", "verde esmeralda": "#0f6b5a", mostaza: "#d19a2a", negro: "#1d1d1f", blanco: "#f4f4f2", rosado: "#e3a5b0", "rosa": "#e3a5b0", vinotinto: "#6d1f2c", marrón: "#6b4a33", marron: "#6b4a33", terracota: "#b5583a", lila: "#a48cc4", turquesa: "#2fa3a3", amarillo: "#f2c94c", naranja: "#e07b39", rojo: "#b8312f", chocolate: "#4a2f24" };
const FORMATOS = { "1:1": [1080, 1080], "4:5": [1080, 1350], "9:16": [1080, 1920] };
let LOGO = null, LOGO_B = null;
async function logos(){
  if (LOGO) return;
  LOGO = await cargarImg("logo-completo.png");
  const c = document.createElement("canvas"); c.width = LOGO.naturalWidth; c.height = LOGO.naturalHeight;
  const g = c.getContext("2d"); g.drawImage(LOGO, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  LOGO_B = c;
}
function estadoImgDef(fmt){ return { fmt, zoom: 1, px: 0, py: 0, brillo: 0, contraste: 0, sat: 0, calidez: 0, logo: "abajo-der", logoColor: "auto", logoTam: 22, plant: "ninguna", t: "", s: "", colores: PLANT.telas.colores, linkBar: false, img2: null, px2: 0, py2: 0, nitidez: 0, fondo: "ninguno", fuerza: .85, caja: null, poli: null, avisos: [] }; }
async function editarImagen(i){
  const m = ED.medios[i];
  await logos();
  if (document.fonts && document.fonts.load) { try { await Promise.all([document.fonts.load("700 60px Lexend"), document.fonts.load("600 40px Karla")]); } catch (e) {} }
  const src = m.orig ? URL.createObjectURL(m.orig) : m.url;
  let img;
  try { img = await cargarImg(src); } catch (e) { toast("No pude abrir esa imagen para editarla."); return; }
  const fmtDef = ED.tipo === "historia" ? "9:16" : ED.tipo === "carrusel" && ED.medios[0] !== m && ED.medios[0].edicion ? ED.medios[0].edicion.fmt : (img.naturalHeight > img.naturalWidth ? "4:5" : "1:1");
  const st = Object.assign(estadoImgDef(fmtDef), m.edicion || {});
  if (ED.tipo === "historia") st.fmt = "9:16";
  if (st.img2Src) { try { st.img2 = await cargarImg(st.img2Src); } catch (e) { st.img2 = null; } }
  const fmts = ED.tipo === "historia" ? ["9:16"] : ["1:1", "4:5"];
  $("capa").innerHTML = `<div class="capa" role="dialog" aria-label="Editar foto">
    <div class="capa-top"><button type="button" class="btn mini borde" id="ie-x">Cancelar</button><h3>Editar foto</h3><button type="button" class="btn mini" id="ie-ok">Listo</button></div>
    <div class="capa-body">
      <div class="lienzo"><canvas id="ie-c"></canvas></div>
      <div class="panel-ed">
        <div class="grupo ia-g"><b>Mejorar con IA</b>
          <button type="button" class="btn ancho" id="ie-ia">✨ Mejorar con IA</button>
          <p class="ayuda" style="margin:8px 0 0">Revisa la foto, arregla luz, color y nitidez, y separa el mueble del fondo.</p>
          <div id="ie-ia-msg"></div>
          <div style="margin-top:12px;font-weight:700;font-size:.84rem">Fondo</div>
          <div class="chips" id="ie-fondo" style="margin-top:6px">${[["ninguno", "Original"], ["desenfoque", "Desenfocado"], ["oscuro", "Oscuro"], ["estudio", "Estudio"]].map(([k, n]) => `<button type="button" data-fondo="${k}" aria-pressed="${st.fondo === k}">${n}</button>`).join("")}</div>
          <div class="rng" style="margin-top:8px">Intensidad<input type="range" min="0.2" max="1" step="0.05" data-k2="fuerza" value="${st.fuerza}"><output></output></div>
          <div class="rng">Nitidez<input type="range" min="0" max="60" step="1" data-k2="nitidez" value="${st.nitidez}"><output></output></div>
          <button type="button" class="link" id="ie-area" style="margin-top:8px">¿El recorte tomó algo de más o de menos? Marca el mueble a mano</button>
        </div>
        <div class="grupo"><b>Formato y encuadre</b>
          <div class="chips" id="ie-fmt">${fmts.map(f => `<button type="button" data-fmt="${f}" aria-pressed="${st.fmt === f}">${f === "1:1" ? "Cuadrada 1:1" : f === "4:5" ? "Vertical 4:5" : "Historia 9:16"}</button>`).join("")}</div>
          <div class="rng" style="margin-top:10px">Acercar<input type="range" min="1" max="3" step="0.01" data-k="zoom" value="${st.zoom}"><output></output></div>
          <p class="ayuda" style="margin:4px 0 0">Arrastra la foto con el dedo para acomodarla.</p></div>
        <div class="grupo"><b style="display:flex;align-items:center">Luz y color <button type="button" class="btn mini suave" id="ie-auto" style="margin-left:auto;min-height:30px;letter-spacing:0;text-transform:none">Auto</button></b>
          ${[["brillo", "Brillo"], ["contraste", "Contraste"], ["sat", "Color"], ["calidez", "Calidez"]].map(([k, n]) => `<div class="rng">${n}<input type="range" min="-50" max="50" step="1" data-k="${k}" value="${st[k]}"><output></output></div>`).join("")}</div>
        <div class="grupo"><b>Logo</b>
          <div class="pos4" id="ie-pos">${[["no", "Sin"], ["arriba-izq", "↖"], ["arriba-der", "↗"], ["abajo-izq", "↙"], ["abajo-der", "↘"]].map(([k, n]) => `<button type="button" data-pos="${k}" aria-pressed="${st.logo === k}">${n}</button>`).join("")}</div>
          <div class="chips" style="margin-top:8px" id="ie-lc">${[["auto", "Automático"], ["blanco", "Blanco"], ["azul", "Negro"]].map(([k, n]) => `<button type="button" data-lc="${k}" aria-pressed="${st.logoColor === k}">${n}</button>`).join("")}</div>
          <div class="rng" style="margin-top:8px">Tamaño<input type="range" min="12" max="40" step="1" data-k="logoTam" value="${st.logoTam}"><output></output></div></div>
        <div class="grupo"><b>Plantilla</b>
          <div class="plants" id="ie-pl">${Object.entries(PLANT).map(([k, v]) => `<button type="button" data-pl="${k}" aria-pressed="${st.plant === k}">${v.n}</button>`).join("")}</div>
          <div id="ie-pt"></div></div>
        <div class="grupo"><b>Enlace en la imagen</b>
          <label style="display:flex;gap:10px;align-items:center;font-weight:700"><input type="checkbox" id="ie-link" ${st.linkBar ? "checked" : ""}> Franja con “${esc(PREF.textoLink)}” y WhatsApp</label></div>
      </div>
    </div></div>`;
  document.body.style.overflow = "hidden";
  const cv = $("ie-c"), g = cv.getContext("2d");
  const textosPl = () => {
    $("ie-pt").innerHTML = st.plant === "ninguna" ? "" : st.plant === "antes" ? `
      <p class="ayuda" style="margin:10px 0 6px">Esta foto es el <b>después</b>. Elige la foto del <b>antes</b>${st.fmt === "9:16" ? " (va arriba)" : " (va a la izquierda)"}:</p>
      <label class="btn suave mini" style="width:100%">${st.img2 ? "Cambiar foto del antes" : "Elegir foto del antes"}<input type="file" accept="image/*" id="ie-f2" hidden></label>` : `
      <label class="f" style="margin-top:10px">Título<input id="ie-t" value="${esc(st.t)}" maxlength="60"></label>
      <label class="f" style="margin-top:8px">Segunda línea <small>opcional</small><input id="ie-s" value="${esc(st.s)}" maxlength="80"></label>
      ${st.plant === "telas" ? `<label class="f" style="margin-top:8px">Colores <small>separados por coma: gris, beige, azul, verde…</small><input id="ie-col" value="${esc(st.colores || "")}"></label>` : ""}`;
    const it = $("ie-t"), is = $("ie-s"), ic = $("ie-col"), f2 = $("ie-f2");
    if (it) it.addEventListener("input", () => { st.t = it.value; dib(); });
    if (is) is.addEventListener("input", () => { st.s = is.value; dib(); });
    if (ic) ic.addEventListener("input", () => { st.colores = ic.value; dib(); });
    if (f2) f2.addEventListener("change", async () => { const f = f2.files[0]; if (!f) return; st.img2Src = URL.createObjectURL(f); st.img2 = await cargarImg(st.img2Src); textosPl(); dib(); });
  };
  let fuente = img, mascara = null, mkey = "", marcando = false, marca = null;
  const dib = () => {
    const [W, H] = FORMATOS[st.fmt]; const k = 540 / W; cv.width = W * k; cv.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); dibujarImagen(g, W, H, fuente, st);
    if (marca) { g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(0, 0, W, H); g.clearRect(marca.x, marca.y, marca.w, marca.h); g.drawImage(cv, marca.x * k, marca.y * k, marca.w * k, marca.h * k, marca.x, marca.y, marca.w, marca.h); g.strokeStyle = "#ff3f7f"; g.lineWidth = 6; g.setLineDash([24, 14]); g.strokeRect(marca.x, marca.y, marca.w, marca.h); g.restore(); }
    document.querySelectorAll("#capa .rng").forEach(r => { const i = r.querySelector("input"), o = r.querySelector("output"); if (i && o) o.textContent = i.dataset.k === "zoom" ? (+i.value).toFixed(1) + "×" : i.dataset.k2 === "fuerza" ? Math.round(i.value * 100) + "%" : i.value; });
  };
  /* Foto base con nitidez y fondo (se recalcula solo cuando cambian esas opciones) */
  const actualizarFuente = async () => {
    const msg = $("ie-ia-msg");
    try {
      let f = img;
      if (st.nitidez) f = MiRecorte.enfocar(img, st.nitidez);
      if (st.fondo !== "ninguno" && st.caja) {
        const key = JSON.stringify([st.caja, st.poli]);
        if (key !== mkey) { if (msg && !msg.dataset.fijo) msg.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Separando el mueble del fondo…</div>`; await new Promise(r => setTimeout(r, 30)); mascara = MiRecorte.recortar(img, st.caja, st.poli); mkey = key; if (msg && !msg.dataset.fijo) msg.innerHTML = ""; }
        f = MiRecorte.componer(f, mascara, st.fondo, st.fuerza);
      }
      fuente = f;
    } catch (e) { console.error(e); if (msg) msg.innerHTML = `<div class="msg err">No pude procesar el fondo de esta foto.</div>`; fuente = img; }
    dib();
  };
  const pintarAvisos = () => {
    const msg = $("ie-ia-msg"); if (!msg) return;
    msg.dataset.fijo = st.avisos && st.avisos.length ? "1" : "";
    msg.innerHTML = st.avisos && st.avisos.length ? `<div class="msg warn"><b>Ojo con esta foto:</b><br>${st.avisos.map(esc).join("<br>")}</div>` : st.caja ? `<div class="msg ok">La foto se ve bien ✓</div>` : "";
  };
  const marcarFondo = () => document.querySelectorAll("[data-fondo]").forEach(x => x.setAttribute("aria-pressed", x.dataset.fondo === st.fondo));
  document.querySelectorAll("#capa input[type=range][data-k]").forEach(r => r.addEventListener("input", () => { st[r.dataset.k] = +r.value; dib(); }));
  document.querySelectorAll("#capa input[type=range][data-k2]").forEach(r => { r.addEventListener("input", () => { st[r.dataset.k2] = +r.value; dib(); }); r.addEventListener("change", actualizarFuente); });
  document.querySelectorAll("[data-fondo]").forEach(b => b.addEventListener("click", async () => {
    st.fondo = b.dataset.fondo; marcarFondo();
    if (st.fondo !== "ninguno" && !st.caja) { if (CLAVE) return mejorarIA(); empezarMarca(); return; }
    actualizarFuente();
  }));
  const mejorarIA = async () => {
    const b = $("ie-ia"), msg = $("ie-ia-msg");
    if (!CLAVE) { msg.dataset.fijo = ""; msg.innerHTML = `<div class="msg warn">La IA no está conectada (la clave de Gemini se pone en Ajustes). Mientras tanto, marca el mueble a mano para cambiar el fondo.</div>`; return; }
    b.disabled = true; msg.dataset.fijo = "1"; msg.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>La IA está mirando la foto…</div>`;
    try {
      const r = await analizarFoto(img);
      Object.assign(st, r.ajustes, { caja: r.caja, poli: r.contorno, avisos: r.problemas, nitidez: st.nitidez || 25 });
      if (st.fondo === "ninguno") st.fondo = "desenfoque";
      document.querySelectorAll("#capa input[type=range][data-k]").forEach(x => x.value = st[x.dataset.k]);
      document.querySelectorAll("#capa input[type=range][data-k2]").forEach(x => x.value = st[x.dataset.k2]);
      marcarFondo(); msg.dataset.fijo = ""; msg.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Separando el mueble del fondo…</div>`; mkey = "";
      await actualizarFuente(); pintarAvisos();
    } catch (e) { console.error(e); msg.dataset.fijo = ""; msg.innerHTML = `<div class="msg err">${esc(e.message || "La IA no respondió.")}</div>`; }
    b.disabled = false;
  };
  const empezarMarca = () => {
    if (st.plant === "antes") { toast("Quita la plantilla Antes y después para marcar el mueble."); return; }
    marcando = true; marca = null; const msg = $("ie-ia-msg"); msg.dataset.fijo = "1";
    msg.innerHTML = `<div class="msg warn">Arrastra el dedo sobre la foto haciendo un rectángulo que encierre <b>todo</b> el mueble, con un poquito de margen.</div>`;
    if (innerWidth < 900) cv.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  /* Pasa un punto del lienzo a la foto original (0..1) */
  const aFoto = (cx, cy) => {
    const [W, H] = FORMATOS[st.fmt], iw = img.naturalWidth, ih = img.naturalHeight;
    const k = Math.max(W / iw, H / ih) * (st.zoom || 1), l = limites(img, W, H, st.zoom);
    const x0 = (W - iw * k) / 2 + cl(st.px, l[0]), y0 = (H - ih * k) / 2 + cl(st.py, l[1]);
    return [Math.max(0, Math.min(1, (cx - x0) / k / iw)), Math.max(0, Math.min(1, (cy - y0) / k / ih))];
  };
  $("ie-ia").addEventListener("click", mejorarIA);
  $("ie-area").addEventListener("click", empezarMarca);
  document.querySelectorAll("[data-fmt]").forEach(b => b.addEventListener("click", () => { st.fmt = b.dataset.fmt; document.querySelectorAll("[data-fmt]").forEach(x => x.setAttribute("aria-pressed", x === b)); dib(); }));
  document.querySelectorAll("[data-pos]").forEach(b => b.addEventListener("click", () => { st.logo = b.dataset.pos; document.querySelectorAll("[data-pos]").forEach(x => x.setAttribute("aria-pressed", x === b)); dib(); }));
  document.querySelectorAll("[data-lc]").forEach(b => b.addEventListener("click", () => { st.logoColor = b.dataset.lc; document.querySelectorAll("[data-lc]").forEach(x => x.setAttribute("aria-pressed", x === b)); dib(); }));
  document.querySelectorAll("[data-pl]").forEach(b => b.addEventListener("click", () => { st.plant = b.dataset.pl; st.t = PLANT[st.plant].t || ""; st.s = PLANT[st.plant].s || ""; document.querySelectorAll("[data-pl]").forEach(x => x.setAttribute("aria-pressed", x === b)); textosPl(); dib(); }));
  $("ie-link").addEventListener("change", () => { st.linkBar = $("ie-link").checked; dib(); });
  $("ie-auto").addEventListener("click", () => { Object.assign(st, autoAjuste(img)); document.querySelectorAll("#capa input[type=range]").forEach(r => r.value = st[r.dataset.k]); dib(); });
  /* Arrastrar para encuadrar */
  let arr = null;
  const enAntes = ev => { if (st.plant !== "antes" || !st.img2) return false; const r = cv.getBoundingClientRect(); return st.fmt === "9:16" ? (ev.clientY - r.top) / r.height < .5 : (ev.clientX - r.left) / r.width < .5; };
  const enLienzo = ev => { const r = cv.getBoundingClientRect(), [W] = FORMATOS[st.fmt], k = W / r.width; return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; };
  cv.addEventListener("pointerdown", ev => {
    if (!marcando) return;
    const [x, y] = enLienzo(ev); marca = { x0: x, y0: y, x, y, w: 0, h: 0 }; try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
  });
  cv.addEventListener("pointermove", ev => { if (!marcando || !marca) return; const [x, y] = enLienzo(ev); Object.assign(marca, { x: Math.min(marca.x0, x), y: Math.min(marca.y0, y), w: Math.abs(x - marca.x0), h: Math.abs(y - marca.y0) }); dib(); });
  cv.addEventListener("pointerup", () => {
    if (!marcando || !marca) return;
    const [W] = FORMATOS[st.fmt];
    if (marca.w < W * .08 || marca.h < W * .08) { marca = null; dib(); return; }
    const a = aFoto(marca.x, marca.y), b = aFoto(marca.x + marca.w, marca.y + marca.h);
    st.caja = [a[0], a[1], b[0], b[1]]; st.poli = null; marcando = false; marca = null;
    if (st.fondo === "ninguno") st.fondo = "desenfoque";
    marcarFondo(); $("ie-ia-msg").dataset.fijo = ""; mkey = ""; actualizarFuente();
  });
  cv.addEventListener("pointerdown", ev => { if (marcando) return; arr = { x: ev.clientX, y: ev.clientY, px: st.px, py: st.py, px2: st.px2, py2: st.py2, antes: enAntes(ev) }; try { cv.setPointerCapture(ev.pointerId); } catch (e) {} });
  cv.addEventListener("pointermove", ev => {
    if (!arr) return;
    const [W, H] = FORMATOS[st.fmt], k = W / cv.getBoundingClientRect().width;
    const dx = (ev.clientX - arr.x) * k, dy = (ev.clientY - arr.y) * k;
    const div = st.plant === "antes" && st.img2, w = div && st.fmt !== "9:16" ? W / 2 : W, h = div && st.fmt === "9:16" ? H / 2 : H;
    if (arr.antes) { const l = limites(st.img2, w, h, st.zoom); st.px2 = cl(arr.px2 + dx, l[0]); st.py2 = cl(arr.py2 + dy, l[1]); }
    else { const l = limites(img, w, h, st.zoom); st.px = cl(arr.px + dx, l[0]); st.py = cl(arr.py + dy, l[1]); }
    dib();
  });
  const solt = () => { arr = null; }; cv.addEventListener("pointerup", solt); cv.addEventListener("pointercancel", solt);
  const cerrar = () => { $("capa").innerHTML = ""; document.body.style.overflow = ""; };
  $("ie-x").addEventListener("click", cerrar);
  $("ie-ok").addEventListener("click", async () => {
    const [W, H] = FORMATOS[st.fmt];
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    dibujarImagen(c.getContext("2d"), W, H, fuente, st);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", .9));
    if (!m.orig && m.ruta) { try { m.orig = await (await fetch(m.url)).blob(); } catch (e) {} }
    m.blob = blob; m.url = URL.createObjectURL(blob); m.w = W; m.h = H; m.editado = true;
    const guardar = Object.assign({}, st); delete guardar.img2; m.edicion = guardar;
    /* En un carrusel todas las fotos llevan el mismo formato */
    cerrar(); pintarEditor();
  });
  textosPl(); dib();
  if (st.fondo !== "ninguno" || st.nitidez) { await actualizarFuente(); pintarAvisos(); }
}
/* La IA revisa la foto: dónde está el mueble, su contorno, ajustes de luz y problemas */
async function analizarFoto(img){
  const c = document.createElement("canvas"), k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const prompt = `Eres el editor de fotos de Muebles Ideal, una fábrica de camas y sofás. Esta foto se va a publicar en Instagram para vender el mueble.
Analízala y responde SOLO con un JSON así:
{"mueble": "qué mueble es, en 2 a 5 palabras",
 "caja": [x0, y0, x1, y1],
 "contorno": [[x, y], ...],
 "ajustes": {"brillo": 0, "contraste": 0, "color": 0, "calidez": 0},
 "problemas": ["..."]}
Reglas:
- Coordenadas como fracción del ancho y del alto (0 a 1), con (0,0) arriba a la izquierda.
- "caja": rectángulo que encierra TODO el mueble principal (cojines, brazos y patas), con un margen pequeño. Si el mueble se sale de la foto, llega hasta el borde.
- "contorno": de 12 a 30 puntos siguiendo el borde exterior del mueble en orden, sin incluir el piso, la pared ni las sombras.
- "ajustes": brillo de -30 a 35, contraste de -10 a 25, color de -10 a 20, calidez de -15 a 15, para que se vea natural y atractivo (0 si ya está bien).
- "problemas": solo lo que de verdad afecta la venta, en frases cortas en español dirigidas al dueño: foto movida o borrosa, personas o partes del cuerpo, objetos que distraen, mueble cortado, foto muy oscura o torcida. Lista vacía si está bien.`;
  const o = await MiIA.json(CLAVE, MODELO, [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: c.toDataURL("image/jpeg", .85).split(",")[1] } }, { type: "text", text: prompt }], 3600);
  const n = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v || 0)));
  const f01 = v => Math.max(0, Math.min(1, +v || 0));
  let caja = Array.isArray(o.caja) && o.caja.length === 4 ? o.caja.map(f01) : [0.03, 0.03, 0.97, 0.97];
  if (caja[2] - caja[0] < .1 || caja[3] - caja[1] < .1) caja = [0.03, 0.03, 0.97, 0.97];
  const pad = .02; caja = [Math.max(0, caja[0] - pad), Math.max(0, caja[1] - pad), Math.min(1, caja[2] + pad), Math.min(1, caja[3] + pad)];
  const contorno = Array.isArray(o.contorno) && o.contorno.length >= 6 ? o.contorno.filter(p => Array.isArray(p) && p.length === 2).map(p => [f01(p[0]), f01(p[1])]) : null;
  const a = o.ajustes || {};
  return { mueble: o.mueble || "", caja, contorno: contorno && contorno.length >= 6 ? contorno : null, problemas: Array.isArray(o.problemas) ? o.problemas.slice(0, 4).map(String) : [],
    ajustes: { brillo: n(a.brillo, -30, 35), contraste: n(a.contraste, -10, 25), sat: n(a.color, -10, 20), calidez: n(a.calidez, -15, 15) } };
}
function autoAjuste(img){
  const c = document.createElement("canvas"); c.width = 64; c.height = 64; const g = c.getContext("2d"); g.drawImage(img, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data; let s = 0, s2 = 0, r = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { const l = .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; s += l; s2 += l * l; r += d[i]; b += d[i + 2]; }
  const n = d.length / 4, media = s / n, desv = Math.sqrt(Math.max(0, s2 / n - media * media));
  return { brillo: Math.max(-30, Math.min(35, Math.round((128 - media) / 3))), contraste: Math.max(-10, Math.min(25, Math.round((55 - desv) / 2))), sat: 10, calidez: Math.max(-15, Math.min(15, Math.round((b - r) / n / 4))) };
}
function filtro(st){ return `brightness(${1 + st.brillo / 100}) contrast(${1 + st.contraste / 100}) saturate(${1 + st.sat / 50}) sepia(${Math.max(0, st.calidez) / 200}) hue-rotate(${Math.min(0, st.calidez) / 3}deg)`; }
const cl = (v, m) => Math.max(-m, Math.min(m, v || 0));
function limites(img, w, h, zoom){
  const iw = img.naturalWidth || img.videoWidth || img.width, ih = img.naturalHeight || img.videoHeight || img.height;
  const k = Math.max(w / iw, h / ih) * (zoom || 1);
  return [Math.max(0, (iw * k - w) / 2), Math.max(0, (ih * k - h) / 2)];
}
function dibujarCubre(g, img, x, y, w, h, zoom, px, py, st){
  const iw = img.naturalWidth || img.videoWidth || img.width, ih = img.naturalHeight || img.videoHeight || img.height;
  const k = Math.max(w / iw, h / ih) * (zoom || 1);
  const dw = iw * k, dh = ih * k;
  const mx = Math.max(0, (dw - w) / 2), my = Math.max(0, (dh - h) / 2);
  const ox = Math.max(-mx, Math.min(mx, px || 0)), oy = Math.max(-my, Math.min(my, py || 0));
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (st) g.filter = filtro(st);
  g.drawImage(img, x + (w - dw) / 2 + ox, y + (h - dh) / 2 + oy, dw, dh);
  g.restore();
}
function lumZona(g, x, y, w, h){
  try { const d = g.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data; let s = 0; for (let i = 0; i < d.length; i += 16) s += .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; return s / (d.length / 16); } catch (e) { return 0; }
}
function envolver(g, texto, maxW){
  const pal = String(texto || "").split(/\s+/), lineas = []; let l = "";
  for (const p of pal) { const t = l ? l + " " + p : p; if (g.measureText(t).width > maxW && l) { lineas.push(l); l = p; } else l = t; }
  if (l) lineas.push(l); return lineas;
}
function pastilla(g, x, y, texto, fondo, color, tam){
  g.font = `700 ${tam}px Karla, system-ui, sans-serif`;
  const w = g.measureText(texto).width + tam * 1.2, h = tam * 1.7;
  g.fillStyle = fondo; redondo(g, x, y, w, h, h / 2); g.fill();
  g.fillStyle = color; g.textBaseline = "middle"; g.fillText(texto, x + tam * .6, y + h / 2 + 1); g.textBaseline = "alphabetic";
  return w;
}
function redondo(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
/* Dibuja la foto con todo lo elegido. W×H en píxeles reales (1080 de ancho). */
function dibujarImagen(g, W, H, img, st){
  g.save(); g.fillStyle = "#111"; g.fillRect(0, 0, W, H);
  const M = W * .06; // margen
  if (st.plant === "antes" && st.img2) {
    const vertical = st.fmt === "9:16";
    if (vertical) { dibujarCubre(g, st.img2, 0, 0, W, H / 2, st.zoom, st.px2, st.py2, st); dibujarCubre(g, img, 0, H / 2, W, H / 2, st.zoom, st.px, st.py, st); }
    else { dibujarCubre(g, st.img2, 0, 0, W / 2, H, st.zoom, st.px2, st.py2, st); dibujarCubre(g, img, W / 2, 0, W / 2, H, st.zoom, st.px, st.py, st); }
    g.fillStyle = "#fff"; if (vertical) g.fillRect(0, H / 2 - 3, W, 6); else g.fillRect(W / 2 - 3, 0, 6, H);
    const tam = W * .036;
    pastilla(g, M * .6, M * .6, "ANTES", "rgba(12,37,114,.92)", "#fff", tam);
    if (vertical) pastilla(g, M * .6, H / 2 + M * .6, "DESPUÉS", "#f7c543", "#0c2572", tam); else pastilla(g, W / 2 + M * .6, M * .6, "DESPUÉS", "#f7c543", "#0c2572", tam);
  } else dibujarCubre(g, img, 0, 0, W, H, st.zoom, st.px, st.py, st);
  const p = st.plant, T = st.t || "", S = st.s || "";
  const franja = st.linkBar ? W * .085 : 0;
  const baseY = H - franja;
  if (p === "nuevo" || p === "cotiza" || p === "entrega" || p === "telas" || p === "titulo") {
    /* Degradado inferior con el texto */
    const alto = H * (p === "telas" ? .38 : .32);
    const gr = g.createLinearGradient(0, baseY - alto, 0, baseY); gr.addColorStop(0, "rgba(7,15,42,0)"); gr.addColorStop(.55, "rgba(7,15,42,.62)"); gr.addColorStop(1, "rgba(7,15,42,.9)");
    g.fillStyle = gr; g.fillRect(0, baseY - alto, W, alto);
    let y = baseY - M;
    if (p === "telas") {
      const cols = String(st.colores || "").split(",").map(c => c.trim().toLowerCase()).filter(Boolean).slice(0, 9);
      const r = W * .034; let x = M + r;
      cols.forEach(c => { g.beginPath(); g.arc(x, y - r, r, 0, Math.PI * 2); g.fillStyle = COLORES[c] || (/^#[0-9a-f]{3,6}$/.test(c) ? c : "#999"); g.fill(); g.lineWidth = 4; g.strokeStyle = "#fff"; g.stroke(); x += r * 2.6; });
      if (cols.length) y -= r * 2 + M * .5;
    }
    if (S) { g.font = `600 ${W * .036}px Karla, system-ui, sans-serif`; g.fillStyle = "#e6edff"; const ls = envolver(g, S, W - M * 2); for (let i = ls.length - 1; i >= 0; i--) { g.fillText(ls[i], M, y); y -= W * .048; } y -= W * .012; }
    if (T) { g.font = `700 ${W * .068}px Lexend, system-ui, sans-serif`; g.fillStyle = "#fff"; const lt = envolver(g, T, W - M * 2).slice(0, 3); for (let i = lt.length - 1; i >= 0; i--) { g.fillText(lt[i], M, y); y -= W * .08; } }
    const tam = W * .03;
    if (p === "nuevo") pastilla(g, M, y - tam * 1.2, "NUEVO", "#f7c543", "#0c2572", tam);
    if (p === "entrega") pastilla(g, M, y - tam * 1.2, "ENTREGADO ✓", "#f7c543", "#0c2572", tam);
  }
  if (p === "cotiza") {
    const tam = W * .032, h = tam * 1.7; const txt = "👉 " + (PREF.textoLink || "Cotiza en el enlace de la bio");
    g.font = `700 ${tam}px Karla, system-ui, sans-serif`; const w = g.measureText(txt).width + tam * 1.2;
    pastilla(g, M * .8, M * .8, txt, "#f7c543", "#0c2572", tam);
  }
  if (p === "navidad") {
    const b = W * .028; g.strokeStyle = "#d4a537"; g.lineWidth = b; g.strokeRect(b * 1.2, b * 1.2, W - b * 2.4, baseY - b * 2.4);
    g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,.7)"; g.strokeRect(b * 2.4, b * 2.4, W - b * 4.8, baseY - b * 4.8);
    const alto = H * .3; const gr = g.createLinearGradient(0, baseY - alto, 0, baseY); gr.addColorStop(0, "rgba(10,20,60,0)"); gr.addColorStop(1, "rgba(10,20,60,.88)"); g.fillStyle = gr; g.fillRect(b * 2.4, baseY - alto, W - b * 4.8, alto - b * 2.4);
    for (let i = 0; i < 26; i++) { const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * W, y = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * baseY * .45; g.fillStyle = i % 3 ? "rgba(255,255,255,.85)" : "#f7d36b"; g.beginPath(); g.arc(x, y, W * (.004 + (i % 4) * .002), 0, Math.PI * 2); g.fill(); }
    let y = baseY - M * 1.4;
    if (S) { g.font = `600 ${W * .034}px Karla, system-ui, sans-serif`; g.fillStyle = "#f7d36b"; g.textAlign = "center"; g.fillText(S, W / 2, y); y -= W * .065; }
    if (T) { g.font = `700 ${W * .062}px Lexend, system-ui, sans-serif`; g.fillStyle = "#fff"; g.textAlign = "center"; const lt = envolver(g, T, W - M * 3).slice(0, 2); for (let i = lt.length - 1; i >= 0; i--) { g.fillText(lt[i], W / 2, y); y -= W * .075; } }
    g.textAlign = "left";
  }
  if (st.linkBar) {
    g.fillStyle = "#0c2572"; g.fillRect(0, H - franja, W, franja);
    g.fillStyle = "#f7c543"; g.fillRect(0, H - franja, W, W * .006);
    g.font = `700 ${W * .03}px Karla, system-ui, sans-serif`; g.fillStyle = "#fff"; g.textBaseline = "middle";
    g.fillText("👉 " + (PREF.textoLink || ""), M, H - franja / 2 + W * .003);
    const wa = "WhatsApp " + waTxt(); g.textAlign = "right"; g.fillStyle = "#f7c543"; g.fillText(wa, W - M, H - franja / 2 + W * .003);
    g.textAlign = "left"; g.textBaseline = "alphabetic";
  }
  if (st.logo && st.logo !== "no" && LOGO) {
    const lw = W * st.logoTam / 100, lh = lw * LOGO.naturalHeight / LOGO.naturalWidth, mg = W * .04;
    let x = /izq/.test(st.logo) ? mg : W - mg - lw;
    let y = /arriba/.test(st.logo) ? mg : baseY - mg - lh;
    if (p === "cotiza" && /arriba-izq/.test(st.logo)) x = W - mg - lw; // la pastilla de “Cotiza” va arriba a la izquierda
    if (/abajo/.test(st.logo) && ["nuevo", "cotiza", "entrega", "telas", "titulo", "navidad"].includes(p)) y = mg * (p === "navidad" ? 2.2 : 1); // no tapar el texto
    let blanco = st.logoColor === "blanco";
    if (st.logoColor === "auto") { const k = g.getTransform ? g.getTransform().a : 1; blanco = lumZona(g, x * k, y * k, lw * k, lh * k) < 150; }
    g.save(); g.shadowColor = blanco ? "rgba(0,0,0,.35)" : "rgba(255,255,255,.4)"; g.shadowBlur = W * .01;
    g.drawImage(blanco ? LOGO_B : LOGO, x, y, lw, lh); g.restore();
  }
  g.restore();
}

/* =====================================================================
   Editor de Reels: une clips, recorta, texto, logo y cierre con tu marca
   ===================================================================== */
/* MP4 con video H.264 y, si el navegador puede, audio AAC (Instagram no acepta otro audio) */
function mimeMp4(){
  if (!window.MediaRecorder) return null;
  const ok = t => { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } };
  for (const t of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1.64001F,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2"]) if (ok(t)) return { mime: t, audio: true };
  if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && ok("video/mp4")) return { mime: "video/mp4", audio: true };
  for (const t of ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4"]) if (ok(t)) return { mime: t, audio: false };
  return null;
}
let RL = null;
async function editorReel(clipsIniciales){
  await logos();
  if (document.fonts && document.fonts.load) { try { await document.fonts.load("700 60px Lexend"); } catch (e) {} }
  const previos = RL && RL.postId === ED.id ? RL : null;
  RL = previos || { postId: ED.id, clips: [], logo: "abajo-der", cierre: true, res: 720, original: false };
  if (clipsIniciales) for (const c of clipsIniciales) RL.clips.push(await clipDe(c));
  else if (!previos && ED.medios[0] && ED.medios[0].tipo === "vid" && ED.medios[0].blob) RL.clips.push(await clipDe(ED.medios[0].orig || ED.medios[0].blob));
  pintarReel();
}
async function clipDe(blob){
  const url = URL.createObjectURL(blob);
  const dur = await new Promise(ok => { const v = document.createElement("video"); v.preload = "metadata"; v.muted = true; v.onloadedmetadata = () => ok(isFinite(v.duration) ? v.duration : 10); v.onerror = () => ok(10); v.src = url; });
  return { blob, url, dur, ini: 0, fin: Math.min(dur, 60), texto: "", mudo: false };
}
function pintarReel(){
  const sop = mimeMp4();
  const total = RL.clips.reduce((a, c) => a + Math.max(0, c.fin - c.ini), 0) + (RL.cierre ? CIERRE_FIJO : 0);
  $("capa").innerHTML = `<div class="capa" role="dialog" aria-label="Armar Reel">
    <div class="capa-top"><button type="button" class="btn mini borde" id="rl-x">Cerrar</button><h3>Armar el Reel · ${total.toFixed(0)} s</h3><button type="button" class="btn mini" id="rl-ok" ${RL.clips.length ? "" : "disabled"}>Crear video</button></div>
    <div class="capa-body">
      <div>
        ${RL.clips.length ? `<div class="grupo ia-g" style="background:var(--surface);border-radius:18px;padding:14px;margin-bottom:10px;border:1px solid var(--line)"><b style="display:block;font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Armar con IA</b>
          <button type="button" class="btn ancho" id="rl-ia" ${CLAVE ? "" : "disabled"}>✨ Armar con IA</button>
          <p class="ayuda" style="margin:8px 0 0">${CLAVE ? "La IA mira tus clips, escoge el orden y los mejores segundos, escribe los textos encima y el texto de la publicación, y te sugiere el día y la hora." : "Conecta la IA en Despiece IA del panel para usar este botón."}</p><div id="rl-ia-msg"></div></div>` : ""}
        ${RL.clips.map((c, i) => `<div class="clip">
          <video src="${c.url}#t=${c.ini}" muted playsinline preload="metadata" data-v="${i}"></video>
          <div class="cf"><b>Clip ${i + 1} <small style="color:var(--muted);font-weight:400">(${c.dur.toFixed(1)} s)</small></b>
            <div class="fila"><label class="f">Desde (s)<input type="number" min="0" max="${c.dur.toFixed(1)}" step="0.5" value="${c.ini}" data-ini="${i}"></label>
            <label class="f">Hasta (s)<input type="number" min="0" max="${c.dur.toFixed(1)}" step="0.5" value="${c.fin.toFixed(1)}" data-fin="${i}"></label></div>
            <label class="f">Texto encima <small>opcional</small><input value="${esc(c.texto)}" data-txt="${i}" maxlength="70" placeholder="Ej.: Primero la estructura"></label>
            <label style="display:flex;gap:8px;align-items:center;font-size:.85rem;font-weight:700"><input type="checkbox" data-mudo="${i}" ${c.mudo ? "checked" : ""}> Sin sonido</label>
            <div class="ord"><button type="button" data-sube="${i}" ${i ? "" : "disabled"}>↑</button><button type="button" data-baja="${i}" ${i < RL.clips.length - 1 ? "" : "disabled"}>↓</button><button type="button" data-quita="${i}">Quitar</button></div>
          </div></div>`).join("")}
        <div class="acc"><label class="btn suave">+ Agregar clips del teléfono<input type="file" accept="video/*" multiple id="rl-f" hidden></label>
          ${APORTES.some(a => (a.items || []).some(x => x.tipo === "vid")) ? `<button type="button" class="btn suave" id="rl-taller">+ Videos del taller</button>` : ""}</div>
        <div id="rl-prog"></div>
      </div>
      <div class="panel-ed">
        <div class="grupo"><b>Logo</b><div class="pos4">${[["no", "Sin"], ["arriba-izq", "↖"], ["arriba-der", "↗"], ["abajo-izq", "↙"], ["abajo-der", "↘"]].map(([k, n]) => `<button type="button" data-rpos="${k}" aria-pressed="${RL.logo === k}">${n}</button>`).join("")}</div></div>
        <div class="grupo"><b>Cierre con tu logo</b>
          <label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" id="rl-cierre" ${RL.cierre ? "checked" : ""}> Al final el video se encoge y queda tu logo</label>
          <p class="ayuda" style="margin:6px 0 0">El video se achica hacia el centro mientras el logo crece, y el logo se queda solo sobre fondo negro.</p></div>
        <div class="grupo"><b>Calidad</b><div class="chips">${[[720, "720p (más rápido)"], [1080, "1080p"]].map(([k, n]) => `<button type="button" data-res="${k}" aria-pressed="${RL.res === k}">${n}</button>`).join("")}</div>
          ${RL.clips.length === 1 ? `<label style="display:flex;gap:8px;align-items:center;font-weight:700;margin-top:10px"><input type="checkbox" id="rl-orig" ${RL.original ? "checked" : ""}> Subir el video original, sin editar</label>` : ""}</div>
        ${sop ? `<p class="ayuda">El video se arma reproduciéndolo: tarda lo mismo que dura. No cambies de pantalla mientras tanto.</p>${sop.audio ? "" : `<div class="msg warn">En este navegador el Reel sale sin sonido. Con Safari en el iPhone o Chrome en la computadora sale con sonido.</div>`}` : `<div class="msg warn">Este navegador no puede crear videos MP4. Usa Safari en el iPhone o Chrome actualizado en la computadora. También puedes marcar “Subir el video original”.</div>`}
      </div>
    </div></div>`;
  document.body.style.overflow = "hidden";
  const re = () => { leerReel(); pintarReel(); };
  $("rl-x").addEventListener("click", () => { leerReel(); $("capa").innerHTML = ""; document.body.style.overflow = ""; pintarEditor(); });
  const ria = $("rl-ia"); if (ria) ria.addEventListener("click", () => { leerReel(); armarConIA(); });
  $("rl-f").addEventListener("change", async ev => { leerReel(); for (const f of ev.target.files) RL.clips.push(await clipDe(f)); pintarReel(); });
  const rt = $("rl-taller"); if (rt) rt.addEventListener("click", () => { leerReel(); elegirDelTaller(true); });
  document.querySelectorAll("[data-sube]").forEach(b => b.addEventListener("click", () => { leerReel(); const i = +b.dataset.sube; [RL.clips[i - 1], RL.clips[i]] = [RL.clips[i], RL.clips[i - 1]]; pintarReel(); }));
  document.querySelectorAll("[data-baja]").forEach(b => b.addEventListener("click", () => { leerReel(); const i = +b.dataset.baja; [RL.clips[i + 1], RL.clips[i]] = [RL.clips[i], RL.clips[i + 1]]; pintarReel(); }));
  document.querySelectorAll("[data-quita]").forEach(b => b.addEventListener("click", () => { leerReel(); RL.clips.splice(+b.dataset.quita, 1); pintarReel(); }));
  document.querySelectorAll("[data-rpos]").forEach(b => b.addEventListener("click", () => { leerReel(); RL.logo = b.dataset.rpos; pintarReel(); }));
  document.querySelectorAll("[data-res]").forEach(b => b.addEventListener("click", () => { leerReel(); RL.res = +b.dataset.res; pintarReel(); }));
  ["rl-cierre", "rl-orig"].forEach(id => { const el = $(id); if (el) el.addEventListener("change", re); });
  document.querySelectorAll("[data-ini],[data-fin]").forEach(i => i.addEventListener("change", re));
  $("rl-ok").addEventListener("click", async () => {
    leerReel();
    const b = $("rl-ok"); b.disabled = true;
    try {
      let video, portada;
      if (RL.original && RL.clips.length === 1) { video = RL.clips[0].blob; portada = await cuadroDe(RL.clips[0], RL.clips[0].ini + .3); }
      else {
        if (!mimeMp4()) throw new Error("Este navegador no puede crear MP4.");
        $("rl-prog").innerHTML = `<div class="pensando" style="margin-top:12px"><i></i><span id="rl-pt">Armando el video… 0 %</span></div><div class="barra-prog"><i id="rl-pb"></i></div>`;
        const r = await crearReel(RL, f => { $("rl-pb").style.width = Math.round(f * 100) + "%"; $("rl-pt").textContent = `Armando el video… ${Math.round(f * 100)} %`; });
        video = r.video; portada = r.portada;
      }
      const m = { tipo: "vid", blob: video, url: URL.createObjectURL(video), w: RL.res === 1080 ? 1080 : 720, h: RL.res === 1080 ? 1920 : 1280 };
      if (ED.tipo === "historia") ED.medios = [m]; else { ED.tipo = ED.tipo === "historia" ? "historia" : "reel"; ED.medios = [m]; }
      ED.portadaBlob = portada; ED.miniBlob = portada; ED.posterUrl = null;
      $("capa").innerHTML = ""; document.body.style.overflow = "";
      toast(`Video listo (${(video.size / 1e6).toFixed(1)} MB).`); pintarEditor();
    } catch (err) { console.error(err); $("rl-prog").innerHTML = `<div class="msg err">${esc(err.message || "No se pudo crear el video.")}</div>`; b.disabled = false; }
  });
}
function leerReel(){
  if (!RL || !$("rl-cierre")) return;
  document.querySelectorAll("[data-ini]").forEach(i => { const c = RL.clips[+i.dataset.ini]; if (c) c.ini = Math.max(0, Math.min(c.dur - .5, +i.value || 0)); });
  document.querySelectorAll("[data-fin]").forEach(i => { const c = RL.clips[+i.dataset.fin]; if (c) c.fin = Math.max(c.ini + .5, Math.min(c.dur, +i.value || c.dur)); });
  document.querySelectorAll("[data-txt]").forEach(i => { const c = RL.clips[+i.dataset.txt]; if (c) c.texto = i.value; });
  document.querySelectorAll("[data-mudo]").forEach(i => { const c = RL.clips[+i.dataset.mudo]; if (c) c.mudo = i.checked; });
  RL.cierre = $("rl-cierre").checked;
  const o = $("rl-orig"); if (o) RL.original = o.checked;
}
async function cuadroDe(c, t){
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = c.url;
  await new Promise(ok => { v.onloadeddata = ok; v.onerror = ok; v.load(); });
  v.currentTime = Math.min(t, c.dur - .1); await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 1500); });
  const cv = document.createElement("canvas"); cv.width = 720; cv.height = 1280; dibujarCubre(cv.getContext("2d"), v, 0, 0, 720, 1280, 1, 0, 0);
  return new Promise(r => cv.toBlob(r, "image/jpeg", .88));
}
function dibujarCapasReel(g, W, H, texto, logo){
  if (texto) {
    g.font = `700 ${W * .06}px Lexend, system-ui, sans-serif`; g.textAlign = "center";
    const ls = envolver(g, texto, W * .84).slice(0, 3), lh = W * .075, y0 = H * .2;
    ls.forEach((l, i) => { const w = g.measureText(l).width + W * .05; g.fillStyle = "rgba(255,255,255,.94)"; redondo(g, (W - w) / 2, y0 + i * lh - lh * .78, w, lh * .98, lh * .2); g.fill(); g.fillStyle = "#0c2572"; g.fillText(l, W / 2, y0 + i * lh); });
    g.textAlign = "left";
  }
  if (logo && logo !== "no" && LOGO) {
    const lw = W * .24, lh = lw * LOGO.naturalHeight / LOGO.naturalWidth, mg = W * .05;
    const x = /izq/.test(logo) ? mg : W - mg - lw, y = /arriba/.test(logo) ? mg * 1.4 : H - mg * 3.2 - lh;
    g.save(); g.shadowColor = "rgba(0,0,0,.4)"; g.shadowBlur = W * .012; g.drawImage(LOGO_B, x, y, lw, lh); g.restore();
  }
}
const CIERRE_ENCOGE = 1.6, CIERRE_FIJO = 1.8;
const suave = t => t * t * (3 - 2 * t);
/* Logo blanco centrado: e = 0..1 (crece y aparece) */
function dibujarLogoFinal(g, W, H, esc0, alfa){
  const lw = W * .7 * esc0, lh = lw * LOGO.naturalHeight / LOGO.naturalWidth;
  g.save(); g.globalAlpha = alfa; g.drawImage(LOGO_B, (W - lw) / 2, (H - lh) / 2, lw, lh); g.restore();
}
async function crearReel(R, prog){
  const W = R.res === 1080 ? 1080 : 720, H = Math.round(W * 16 / 9);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
  const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC(); await ac.resume().catch(() => {});
  const dest = ac.createMediaStreamDestination();
  const osc = ac.createOscillator(), mudo = ac.createGain(); mudo.gain.value = 0; osc.connect(mudo).connect(dest); osc.start();
  const flujo = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const sop = mimeMp4(); const mime = sop.mime;
  if (!sop.audio) flujo.getAudioTracks().forEach(t => flujo.removeTrack(t));
  const rec = new MediaRecorder(flujo, { mimeType: mime, videoBitsPerSecond: W === 1080 ? 8e6 : 4.5e6, audioBitsPerSecond: 128e3 });
  const trozos = []; rec.ondataavailable = e => { if (e.data && e.data.size) trozos.push(e.data); };
  const fin = new Promise(r => rec.onstop = r);
  const total = R.clips.reduce((a, c) => a + (c.fin - c.ini), 0) + (R.cierre ? CIERRE_FIJO : 0);
  const cuadro = document.createElement("canvas"); cuadro.width = W; cuadro.height = H; const cg = cuadro.getContext("2d");
  let hecho = 0, portada = null, fuenteFin = null;
  /* Primer cuadro antes de grabar para que no empiece en negro */
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  rec.start(250);
  for (let ci = 0; ci < R.clips.length; ci++) {
    const c = R.clips[ci], ultimo = ci === R.clips.length - 1, enc = Math.min(CIERRE_ENCOGE, (c.fin - c.ini) * .8);
    const v = document.createElement("video"); v.playsInline = true; v.preload = "auto"; v.src = c.url; v.muted = c.mudo || !sop.audio;
    await new Promise(ok => { v.onloadeddata = ok; v.onerror = ok; v.load(); });
    v.currentTime = c.ini; await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 2000); });
    let fuente = null, vol = null;
    if (!c.mudo && sop.audio) { try { fuente = ac.createMediaElementSource(v); vol = ac.createGain(); fuente.connect(vol).connect(dest); } catch (e) { v.muted = true; } }
    await v.play().catch(() => { v.muted = true; return v.play(); });
    await new Promise(ok => {
      const paso = () => {
        const resta = c.fin - v.currentTime;
        if (R.cierre && ultimo && resta < enc) {
          /* Cierre: el video se encoge hacia el centro y el logo crece */
          const t = Math.max(0, Math.min(1, 1 - resta / enc)), e = suave(t), s = 1 - e;
          if (vol) vol.gain.value = 1 - e;
          dibujarCubre(cg, v, 0, 0, W, H, 1, 0, 0); dibujarCapasReel(cg, W, H, c.texto, R.logo);
          g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
          if (s > .01) { const vw = W * s, vh = H * s, x = (W - vw) / 2, y = (H - vh) / 2; g.save(); redondo(g, x, y, vw, vh, Math.max(2, W * .065 * e)); g.clip(); g.drawImage(cuadro, x, y, vw, vh); g.restore(); }
          dibujarLogoFinal(g, W, H, .25 + .75 * suave(Math.min(1, t * 1.1)), Math.min(1, t * 1.6));
        } else {
          dibujarCubre(g, v, 0, 0, W, H, 1, 0, 0);
          dibujarCapasReel(g, W, H, c.texto, R.logo);
        }
        if (!portada && v.currentTime > c.ini + .4) { portada = "pend"; cv.toBlob(b => portada = b, "image/jpeg", .88); }
        prog(Math.min(.99, (hecho + v.currentTime - c.ini) / total));
        if (v.currentTime >= c.fin - .03 || v.ended) { ok(); return; }
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    });
    v.pause(); if (fuente) fuente.disconnect();
    hecho += c.fin - c.ini;
  }
  if (R.cierre) {
    if (fuenteFin) { try { fuenteFin.disconnect(); } catch (e) {} }
    const t0 = performance.now();
    await new Promise(ok => { const paso = () => { const f = (performance.now() - t0) / (CIERRE_FIJO * 1000); g.fillStyle = "#000"; g.fillRect(0, 0, W, H); dibujarLogoFinal(g, W, H, 1 + .03 * Math.min(1, f), 1); prog(Math.min(.99, (hecho + f * CIERRE_FIJO) / total)); if (f >= 1) ok(); else requestAnimationFrame(paso); }; requestAnimationFrame(paso); });
  }
  await new Promise(r => setTimeout(r, 300));
  rec.stop(); await fin; osc.stop(); ac.close().catch(() => {});
  prog(1);
  for (let i = 0; i < 20 && (!portada || portada === "pend"); i++) await new Promise(r => setTimeout(r, 100));
  if (!(portada instanceof Blob)) portada = await new Promise(r => cv.toBlob(r, "image/jpeg", .88));
  return { video: new Blob(trozos, { type: mime.split(";")[0] }), portada };
}

/* Día y hora sugeridos: tus seguidores están más activos de lunes a miércoles, de 6 a 9 p. m. */
function sugerirFecha(excluirId){
  const [h, mi] = (PREF.hora || "18:15").split(":").map(Number);
  /* Cuenta como ocupado el día que ya tiene algo listo (con foto o video) o programado; los borradores vacíos del plan se pueden mover */
  const ocupado = ms => POSTS.some(p => p.id !== excluirId && p.tipo !== "historia" && diaClave(p.fechaMs) === diaClave(ms) && (p.estado === "programado" || p.estado === "publicado" || (p.archivos && p.archivos.length)));
  const desde = Date.now() + 60 * 60e3;
  for (const fuertes of [true, false]) {
    for (let d = 0; d < 21; d++) {
      const f = new Date(); f.setDate(f.getDate() + d); f.setHours(fuertes ? h : 19, fuertes ? (mi || 0) : 0, 0, 0);
      const dia = f.getDay();
      if (f.getTime() < desde || ocupado(f.getTime())) continue;
      if (fuertes && ![1, 2, 3].includes(dia)) continue;
      return { ms: f.getTime(), porque: fuertes ? "Lunes, martes y miércoles de 6 a 9 p. m. es cuando más se conectan tus seguidores, y ese día no tienes otra publicación." : "Los mejores días (lunes a miércoles) ya están ocupados; este es el siguiente día libre, a la hora de la tarde en que más se conectan." };
    }
  }
  return { ms: siguienteHueco(), porque: "" };
}
/* La IA mira los clips y arma el Reel: orden, segundos, textos y texto de la publicación */
async function armarConIA(){
  const msg = $("rl-ia-msg"), b = $("rl-ia");
  const clips = RL.clips.slice(0, 8);
  b.disabled = true; msg.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Mirando tus clips…</div>`;
  try {
    const contenido = [];
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      contenido.push({ type: "text", text: `Clip ${i} — dura ${c.dur.toFixed(1)} s. Cuadros a los ${[.15, .5, .85].map(f => (c.dur * f).toFixed(1)).join(", ")} s:` });
      for (const f of [.15, .5, .85]) {
        const bl = await cuadroDe(c, c.dur * f);
        contenido.push(await imgIA(URL.createObjectURL(bl)));
      }
    }
    contenido.push({ type: "text", text: `Eres el editor de video de Muebles Ideal, fábrica de camas tapizadas y sofás a medida en Mariara, Carabobo (Venezuela). Con estos clips del taller arma un Reel de Instagram vertical para vender. Público: 79 % mujeres de 35 a 54 años en Venezuela.
Responde SOLO con JSON:
{"clips": [{"clip": 0, "desde": 0.0, "hasta": 5.0, "texto": "..."}],
 "publicacion": "texto de la publicación",
 "hashtags": ["#..."],
 "resumen": "una frase sobre cómo lo armaste"}
Reglas:
- Ordena los clips para contar una historia (detalle o estructura primero, mueble completo después, o lo que mejor funcione). Puedes dejar fuera un clip que se vea mal (movido, oscuro, con gente).
- Usa de 2 a 7 segundos de cada clip, la parte más estable y bonita. Total entre 12 y 30 segundos.
- "texto": frase corta encima del video (máximo 40 caracteres), distinta en cada clip; la última invita a comentar o cotizar. Sin emojis.
- "publicacion": español de Venezuela, cálido, 2 a 4 emojis, máximo 500 caracteres, sin precios ni promociones ni datos que no se vean; termina invitando a escribir o cotizar. Sin enlaces.
- "hashtags": 6 a 8, mezclando producto y lugar (#mariara, #carabobo, #valencia, #venezuela).` });
    const o = await MiIA.json(CLAVE, MODELO, contenido, 4500);
    const nuevos = [];
    for (const x of (o.clips || [])) {
      const c = clips[+x.clip]; if (!c || nuevos.includes(c)) continue;
      c.ini = Math.max(0, Math.min(c.dur - 1, +x.desde || 0));
      c.fin = Math.max(c.ini + 1, Math.min(c.dur, +x.hasta || c.dur));
      c.texto = String(x.texto || "").slice(0, 60);
      nuevos.push(c);
    }
    if (!nuevos.length) throw new Error("La IA no pudo armar el Reel con estos clips. Inténtalo de nuevo.");
    RL.clips = nuevos;
    const hs = (o.hashtags || []).map(h => String(h).startsWith("#") ? h : "#" + h).join(" ");
    const textoIA = String(o.publicacion || "").trim() + (hs ? "\n\n" + hs : "");
    const habia = (ED.texto || "").trim(); if (!habia) ED.texto = textoIA;
    if (!ED.link) ED.link = "ambos";
    const sf = sugerirFecha(ED.id); ED.fechaMs = sf.ms; ED.porqueFecha = sf.porque;
    pintarReel();
    $("rl-ia-msg").innerHTML = `<div class="msg ok"><b>Listo.</b> ${esc(o.resumen || "")}<br>Fecha sugerida: <b>${new Date(sf.ms).toLocaleString("es-VE", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</b> — ${esc(sf.porque)}<br>${habia ? "Dejé el texto que ya tenías; si prefieres uno nuevo, usa <b>Escribir con IA</b> en la publicación." : "También escribió el texto de la publicación."}<br>Revisa los clips y toca <b>Crear video</b>.</div>`;
  } catch (e) { console.error(e); msg.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
}

/* =====================================================================
   Del taller: lo que suben los empleados
   ===================================================================== */
async function mediosDeAporte(a, soloVid){
  const q = await db.collection("redes_aportes").doc(a.id).collection("partes").get();
  const partes = {}; q.docs.forEach(d => partes[d.id] = d.data().d);
  const out = [];
  (a.items || []).forEach((it, i) => {
    if (soloVid && it.tipo !== "vid") return;
    let s = ""; for (let j = 0; j < (it.partes || 1); j++) s += partes[i + "_" + j] || "";
    if (!s) return;
    const bin = atob(s), arr = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
    const blob = new Blob([arr], { type: it.mime || (it.tipo === "vid" ? "video/mp4" : "image/jpeg") });
    out.push(blob);
  });
  return out;
}
function elegirDelTaller(paraReel){
  const lista = APORTES.filter(a => a.estado !== "descartado" && (!paraReel || (a.items || []).some(x => x.tipo === "vid")));
  $("capa").innerHTML = `<div class="capa" role="dialog" aria-label="Elegir del taller"><div class="capa-top"><button type="button" class="btn mini borde" id="tl-x">Cerrar</button><h3>Elegir del taller</h3></div>
    <div style="max-width:980px;margin:0 auto;padding:14px"><div class="aportes">${lista.map(a => tarjetaAporte(a, true)).join("") || `<p class="vacio">No hay nada del taller todavía.</p>`}</div></div></div>`;
  document.body.style.overflow = "hidden";
  $("tl-x").addEventListener("click", () => { $("capa").innerHTML = ""; document.body.style.overflow = ""; if (paraReel) pintarReel(); });
  document.querySelectorAll("[data-usar]").forEach(b => b.addEventListener("click", async () => {
    const a = APORTES.find(x => x.id === b.dataset.usar); b.disabled = true; b.textContent = "Descargando…";
    try {
      const blobs = await mediosDeAporte(a, paraReel);
      if (paraReel) { for (const bl of blobs) RL.clips.push(await clipDe(bl)); ED.aporteId = a.id; pintarReel(); return; }
      const lim = ED.tipo === "carrusel" ? 10 : 1;
      for (const bl of blobs) { if (ED.medios.length >= lim) break; const m = await medioDeArchivo(new File([bl], bl.type.includes("video") ? "v.mp4" : "f.jpg", { type: bl.type })); if (ED.tipo === "foto" && m.tipo === "vid") continue; ED.medios.push(m); }
      ED.aporteId = a.id; if (!ED.tema) ED.tema = [a.producto, a.etapa].filter(Boolean).join(" · ");
      if (!ED.notaTaller) ED.notaTaller = [a.producto, a.etapa, a.nota].filter(Boolean).join(". ");
      $("capa").innerHTML = ""; document.body.style.overflow = ""; pintarEditor();
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Usar"; }
  }));
}
function tarjetaAporte(a, elegir){
  const f = a.fecha && a.fecha.toDate ? a.fecha.toDate() : null;
  return `<div class="aporte">
    <div class="mins">${(a.items || []).map(it => `<i style="${it.mini ? `background-image:url('${it.mini}')` : ""}">${it.tipo === "vid" ? `<em>▶ ${it.dur ? Math.round(it.dur) + " s" : "video"}</em>` : ""}</i>`).join("")}</div>
    <b>${esc(a.producto || "Sin producto")}${a.etapa ? ` · <span class="chip">${esc(a.etapa)}</span>` : ""}</b>
    <small>${esc(a.nombre || a.correo || "")}${f ? " · " + f.toLocaleDateString("es-VE", { day: "numeric", month: "short" }) : ""}${a.estado === "usado" ? " · ya usado" : ""}</small>
    ${a.nota ? `<small style="margin-top:4px;color:var(--ink)">${esc(a.nota)}</small>` : ""}
    <div class="acc" style="margin-top:10px">${elegir ? `<button type="button" class="btn mini azul" data-usar="${a.id}">Usar</button>` : `<button type="button" class="btn mini azul" data-crear="${a.id}">Crear publicación</button><button type="button" class="btn mini suave" data-bajar="${a.id}">Descargar</button><button type="button" class="btn mini peligro" data-desc="${a.id}">${a.estado === "descartado" ? "Borrar" : "Descartar"}</button>`}</div></div>`;
}
function pintarTaller(){
  const nuevos = APORTES.filter(a => a.estado === "nuevo"), otros = APORTES.filter(a => a.estado !== "nuevo");
  $("contenido").innerHTML = `
    <div class="card"><h2>Fotos y videos del taller</h2>
      <p class="ayuda" style="margin:0 0 10px">Tus empleados suben desde su portal lo que están fabricando (estructura, tapizado, terminado, entrega). Aquí lo conviertes en publicación con un toque.</p>
      <label class="btn suave">+ Subir yo también<input type="file" accept="image/*,video/*" multiple id="tl-subir" hidden></label><div id="tl-msg"></div></div>
    ${nuevos.length ? `<h3 style="margin:6px 0 10px;font-size:1rem">Nuevos (${nuevos.length})</h3><div class="aportes">${nuevos.map(a => tarjetaAporte(a)).join("")}</div>` : `<p class="vacio">No hay nada nuevo del taller.</p>`}
    ${otros.length ? `<h3 style="margin:18px 0 10px;font-size:1rem">Anteriores</h3><div class="aportes">${otros.map(a => tarjetaAporte(a)).join("")}</div>` : ""}`;
  document.querySelectorAll("[data-crear]").forEach(b => b.addEventListener("click", async () => {
    const a = APORTES.find(x => x.id === b.dataset.crear); b.disabled = true; b.textContent = "Abriendo…";
    try {
      const blobs = await mediosDeAporte(a);
      const vids = blobs.filter(x => /video/.test(x.type));
      const extra = { aporteId: a.id, tema: [a.producto, a.etapa].filter(Boolean).join(" · "), notaTaller: [a.producto, a.etapa, a.nota].filter(Boolean).join(". ") };
      if (vids.length) { abrirEditor(null, [], Object.assign(extra, { tipo: "reel" })); editorReel(vids); return; }
      const ms = []; for (const bl of blobs.slice(0, 10)) ms.push(await medioDeArchivo(new File([bl], "f.jpg", { type: bl.type })));
      abrirEditor(null, ms, extra);
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Crear publicación"; }
  }));
  document.querySelectorAll("[data-bajar]").forEach(b => b.addEventListener("click", async () => {
    const a = APORTES.find(x => x.id === b.dataset.bajar);
    const blobs = await mediosDeAporte(a);
    blobs.forEach((bl, i) => { const l = document.createElement("a"); l.href = URL.createObjectURL(bl); l.download = `${(a.producto || "taller").replace(/\W+/g, "-")}-${i + 1}.${/video/.test(bl.type) ? (/quicktime/.test(bl.type) ? "mov" : "mp4") : "jpg"}`; document.body.appendChild(l); l.click(); l.remove(); });
  }));
  document.querySelectorAll("[data-desc]").forEach(b => b.addEventListener("click", async () => {
    const a = APORTES.find(x => x.id === b.dataset.desc);
    try {
      if (a.estado === "descartado") {
        if (!confirm("¿Borrar para siempre estas fotos y videos?")) return;
        const q = await db.collection("redes_aportes").doc(a.id).collection("partes").get();
        for (const d of q.docs) await d.ref.delete();
        await db.collection("redes_aportes").doc(a.id).delete(); APORTES = APORTES.filter(x => x !== a);
      } else { await db.collection("redes_aportes").doc(a.id).update({ estado: "descartado" }); a.estado = "descartado"; }
      pintar();
    } catch (e) { toast(e.message); }
  }));
  $("tl-subir").addEventListener("change", async ev => {
    const fs = [...ev.target.files]; if (!fs.length) return;
    $("tl-msg").innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Subiendo…</div>`;
    try { await MiTaller.subir(db, FV, { correo: YO, nombre: "Dueño", empId: "", producto: "", etapa: "", nota: "" }, fs, () => {}); await cargarAportes(); pintar(); toast("Subido ✓"); }
    catch (e) { $("tl-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
  });
}

/* =====================================================================
   Textos con IA
   ===================================================================== */
async function escribirIA(){
  leerCampos();
  const z = $("ia-zona");
  z.innerHTML = `<div class="sub-card" style="background:var(--soft);border-radius:16px;padding:12px;margin-bottom:10px">
    <label class="f">¿De qué trata? <small>producto, tela, ciudad de entrega, lo que quieras destacar</small><input id="ia-sobre" value="${esc(ED.notaTaller || ED.tema || "")}" placeholder="Ej.: cama queen en pana gris, entregada en Valencia"></label>
    <div class="chips" style="margin-top:8px" id="ia-tono">${[["cercano", "Cercano"], ["venta", "Para vender"], ["emotivo", "Emotivo"], ["corto", "Muy corto"]].map(([k, n], i) => `<button type="button" data-tono="${k}" aria-pressed="${i === 0}">${n}</button>`).join("")}</div>
    <div class="acc" style="margin-top:10px"><button type="button" class="btn azul" id="ia-ir">Escribir</button></div><div id="ia-msg"></div></div>`;
  let tono = "cercano";
  document.querySelectorAll("[data-tono]").forEach(b => b.addEventListener("click", () => { tono = b.dataset.tono; document.querySelectorAll("[data-tono]").forEach(x => x.setAttribute("aria-pressed", x === b)); }));
  $("ia-ir").addEventListener("click", async () => {
    const b = $("ia-ir"); b.disabled = true; $("ia-msg").innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Escribiendo…</div>`;
    try {
      const imgs = [];
      for (const m of ED.medios.filter(m => m.tipo === "img").slice(0, 3)) { try { imgs.push(await imgIA(m.url)); } catch (e) {} }
      if (!imgs.length && ED.miniBlob) { try { imgs.push(await imgIA(URL.createObjectURL(ED.miniBlob))); } catch (e) {} }
      const prompt = `Eres el community manager de Muebles Ideal, una fábrica venezolana de camas tapizadas y sofás a medida con taller propio en Mariara, Carabobo. Hacen camas (individual, matrimonial, queen, king), cabeceros y sofás; telas lino, pana y bouclé en muchos colores; envían a Caracas, Maracay, Valencia y todo el país. El público de la cuenta (@camas_ideal2020) es 79 % mujeres, mayormente de 35 a 54 años, en Venezuela.

Escribe el texto para una publicación de Instagram tipo ${TIPOS[ED.tipo].n}${ED.tipo === "historia" ? " (historia: texto muy corto)" : ""}.
Tema: ${$("ia-sobre").value || ED.tema || "(mira las fotos)"}
Tono: ${{ cercano: "cálido y cercano, como habla un fabricante venezolano orgulloso de su trabajo", venta: "invita a cotizar y destaca beneficios concretos (a la medida, fábrica propia, envíos)", emotivo: "emotivo: el descanso, el hogar, la familia", corto: "muy breve: 1 o 2 frases" }[tono]}

Reglas: español de Venezuela natural, sin exagerar; 2 a 4 emojis como máximo; primera línea que enganche; no inventes precios, descuentos, fechas ni datos que no estén en el tema o en las fotos; no pongas enlaces (se agregan solos); termina invitando a escribir o cotizar. Máximo ${tono === "corto" ? 220 : 600} caracteres sin contar los hashtags. Después da 6 a 8 hashtags que mezclen producto (#camastapizadas, #camasamedida, #cabecerostapizados, #sofasamedida…) y lugar (#mariara, #carabobo, #valencia, #maracay, #caracas, #venezuela).
Responde SOLO con JSON: {"texto": "...", "hashtags": ["#...", "..."]}`;
      const o = await MiIA.json(CLAVE, MODELO, imgs.concat([{ type: "text", text: prompt }]), 2700);
      const final = String(o.texto || "").trim() + (o.hashtags && o.hashtags.length ? "\n\n" + o.hashtags.map(h => h.startsWith("#") ? h : "#" + h).join(" ") : "");
      const ta = $("ed-texto");
      if (!ta.value.trim()) { ta.value = final; z.innerHTML = ""; vistaTexto(); toast("Texto listo. Revísalo y ajústalo a tu gusto."); return; }
      z.innerHTML = `<div style="background:var(--soft);border-radius:16px;padding:12px;margin-bottom:10px"><b style="font-size:.85rem">Propuesta de la IA</b><div class="vista-prev" style="background:var(--surface);margin-top:8px">${esc(final)}</div>
        <div class="acc" style="margin-top:10px"><button type="button" class="btn mini" id="ia-usar">Usar este texto</button><button type="button" class="btn mini suave" id="ia-otra">Otra versión</button><button type="button" class="btn mini borde" id="ia-no">Descartar</button></div></div>`;
      $("ia-usar").addEventListener("click", () => { ta.value = final; z.innerHTML = ""; vistaTexto(); toast("Texto cambiado. Revísalo y ajústalo a tu gusto."); });
      $("ia-otra").addEventListener("click", escribirIA);
      $("ia-no").addEventListener("click", () => { z.innerHTML = ""; });
    } catch (e) { $("ia-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
  });
}
async function imgIA(url){
  const im = await cargarImg(url); const c = document.createElement("canvas"), k = Math.min(1, 800 / Math.max(im.naturalWidth, im.naturalHeight));
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: c.toDataURL("image/jpeg", .8).split(",")[1] } };
}

/* =====================================================================
   Ajustes: GitHub, preferencias y guía de conexión con Instagram
   ===================================================================== */
function pintarAjustes(){
  const dueno = ROL === "dueno";
  $("contenido").innerHTML = `
    <div class="card"><h2>1 · GitHub (donde se guardan las publicaciones)</h2>
      ${dueno ? `<p class="ayuda">Es el mismo repositorio <b>redes</b> donde vive esta app. Crea un token con permiso solo para ese repositorio (Contents, Workflows, Actions y Pages en lectura y escritura). La guía en PDF trae cada paso.</p>
      <div class="fila"><label class="f">Usuario de GitHub<input id="gh-o" value="${esc(G ? G.owner : (location.hostname.endsWith("github.io") ? location.hostname.split(".")[0] : "mueblesideal2020-commits"))}" autocomplete="off"></label>
      <label class="f">Repositorio<input id="gh-r" value="${esc(G ? G.repo : (location.hostname.endsWith("github.io") && location.pathname.split("/")[1]) || "redes")}" autocomplete="off"></label></div>
      <label class="f" style="margin-top:10px">Token <small>${G ? "déjalo vacío para no cambiarlo" : "empieza por github_pat_"}</small><input id="gh-t" type="password" autocomplete="off" placeholder="github_pat_…"></label>
      <div class="acc" style="margin-top:12px"><button type="button" class="btn azul" id="gh-ok">${G ? "Guardar y probar" : "Conectar"}</button>${G ? `<button type="button" class="btn suave" id="gh-inst">Reinstalar el publicador</button>` : ""}</div>
      <div id="gh-msg"></div>` : `<p class="ayuda" style="margin:0">${G ? `Conectado a <b>${esc(G.owner)}/${esc(G.repo)}</b>.` : "El dueño debe conectar GitHub."}</p>`}</div>
    <div class="card"><h2>2 · Instagram y Facebook</h2>
      ${META && META.ok ? `<div class="msg ok" style="margin:0 0 10px">Conectado a <b>@${esc(META.usuario)}</b>${META.seguidores ? ` (${META.seguidores.toLocaleString("es-VE")} seguidores)` : ""}${META.facebook ? ` · Facebook: ${esc(META.facebook)}` : ""}. Revisado ${META.revisado ? new Date(META.revisado).toLocaleString("es-VE", { dateStyle: "short", timeStyle: "short" }) : ""}.</div>`
        : META && !META.nunca && META.error ? `<div class="msg err" style="margin:0 0 10px">${esc(META.error)}</div>` : ""}
      <p class="ayuda">La conexión con Meta se guarda como “secreto” en el repositorio, nunca en el panel. Se hace una sola vez:</p>
      <ol class="paso-g">
        <li>En <b>developers.facebook.com</b> crea una app tipo <b>Empresa</b> y agrégale el producto de Instagram.</li>
        <li>En el <b>Explorador de la API Graph</b> genera un token de tu usuario con los permisos <code>instagram_basic</code>, <code>instagram_content_publish</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_manage_posts</code> y <code>business_management</code>.</li>
        <li>Conviértelo en un token de <b>larga duración</b> y saca el <b>token de tu página</b> (no vence) con <code>me/accounts</code>. Ahí mismo ves el ID de la página.</li>
        <li>Con <code>{id-de-la-página}?fields=instagram_business_account</code> sacas el <b>ID de Instagram</b>.</li>
        <li>En GitHub, en el repositorio <b>redes</b> → Settings → Secrets and variables → Actions, crea: <code>META_TOKEN</code>, <code>IG_ID</code> y <code>FB_PAGE_ID</code>.</li>
      </ol>
      ${G ? `<button type="button" class="btn suave" id="mt-rev">Revisar la conexión ahora</button>` : ""}</div>
    <div class="card"><h2>3 · Preferencias</h2>
      <label class="f">Página web<input id="pf-pag" value="${esc(PREF.pagina)}"></label>
      <div class="fila" style="margin-top:10px"><label class="f">WhatsApp <small>con 58 adelante</small><input id="pf-wa" value="${esc(PREF.whatsapp)}" inputmode="tel"></label>
      <label class="f">Hora por defecto<input id="pf-hora" type="time" value="${esc(PREF.hora)}"></label></div>
      <label class="f" style="margin-top:10px">Frase del enlace<input id="pf-tl" value="${esc(PREF.textoLink)}"></label>
      <label class="f" style="margin-top:10px">Mis hashtags<input id="pf-hash" value="${esc(PREF.hashtags)}"></label>
      <div class="acc" style="margin-top:12px"><button type="button" class="btn" id="pf-ok">Guardar preferencias</button></div></div>
    ${typeof ajustesBandejaHTML === "function" ? ajustesBandejaHTML() : ""}
    ${typeof ajustesAvisosHTML === "function" ? ajustesAvisosHTML() : `<div class="card"><h2>6 · Avisos en el teléfono</h2><div class="msg warn" style="margin:0">Falta subir <b>avisos.js</b> y <b>nacl.min.js</b> al repositorio mistudio (vienen en mistudio-avisos.zip).</div></div>`}
    <div class="card" id="ia-card"><h2>7 · Inteligencia artificial (Gemini)</h2>
      ${CLAVE ? `<div class="msg ok" style="margin:0 0 10px">IA conectada ✓ (${esc(MODELO)}). Es la misma clave que usa Despiece IA del panel.</div>` : ""}
      ${dueno ? `<p class="ayuda">Entra a <b>aistudio.google.com</b> con tu cuenta de Google → <b>Get API key</b> → <b>Create API key</b>, copia la clave con el botón de copiar y pégala aquí. El plan gratis alcanza para el uso normal de la tienda.</p>
      <label class="f">Clave de Gemini<input id="ia-k" type="password" autocomplete="off" placeholder="Pega aquí la clave"></label>
      <div class="acc" style="margin-top:10px"><button type="button" class="btn azul" id="ia-ok">${CLAVE ? "Cambiar clave" : "Conectar IA"}</button></div><div id="ia-msg"></div>` : (CLAVE ? "" : `<p class="ayuda">El dueño debe conectar la IA.</p>`)}</div>`;
  const on = (id, f) => { const el = $(id); if (el) el.addEventListener("click", f); };
  on("gh-ok", conectarGitHub);
  on("gh-inst", instalarPublicador);
  if (typeof enlazarAjustesBandeja === "function") enlazarAjustesBandeja();
  if (typeof enlazarAjustesAvisos === "function") enlazarAjustesAvisos().catch(e => console.warn(e));
  on("ia-ok", async () => {
    const k = $("ia-k").value.replace(/[\s"'“”]/g, ""), m = $("ia-msg"), b = $("ia-ok");
    if (k.length < 30) { m.innerHTML = `<div class="msg err">Esa clave está incompleta. En AI Studio toca el botón de copiar que está al lado de la clave y pégala de nuevo.</div>`; return; }
    b.disabled = true; m.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Probando la clave…</div>`;
    try { const mod = await MiIA.probar(k, MiIA.MODELO_DEF);
      await db.collection("ia").doc("clave").set({ clave: k, modelo: mod || MiIA.MODELO_DEF, proveedor: "gemini", por: YO, fecha: FV.serverTimestamp() });
      CLAVE = k; MODELO = mod || MiIA.MODELO_DEF; m.innerHTML = `<div class="msg ok">IA conectada ✓</div>`; b.disabled = false; b.textContent = "Cambiar clave";
    } catch (e) { m.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
  });
  on("mt-rev", async () => {
    try { const b = $("mt-rev"); b.disabled = true; b.textContent = "Revisando… (1–2 min)";
      await GH.api("actions/workflows/publicar.yml/dispatches", { method: "POST", body: { ref: GH.rama() } }).catch(async e => { throw new Error("No pude iniciar el publicador: " + e.message); });
      toast("Revisando la conexión. Vuelve a entrar en 2 minutos.");
      setTimeout(leerMeta, 90e3);
    } catch (e) { toast(e.message); }
  });
  on("pf-ok", async () => {
    PREF = { pagina: $("pf-pag").value.trim() || PREF_DEF.pagina, whatsapp: $("pf-wa").value.replace(/\D/g, "") || PREF_DEF.whatsapp, hora: $("pf-hora").value || "18:15", textoLink: $("pf-tl").value.trim() || PREF_DEF.textoLink, hashtags: $("pf-hash").value.trim() };
    try { await db.collection("redes_config").doc("preferencias").set(PREF); toast("Preferencias guardadas ✓"); } catch (e) { toast(e.message); }
  });
}
async function conectarGitHub(){
  const m = $("gh-msg"), b = $("gh-ok");
  const owner = $("gh-o").value.trim(), repo = $("gh-r").value.trim(), token = $("gh-t").value.trim() || (G && G.token);
  if (!owner || !repo || !token) { m.innerHTML = `<div class="msg err">Completa usuario, repositorio y token.</div>`; return; }
  b.disabled = true; m.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Probando…</div>`;
  const previo = G;
  try {
    G = { owner, repo, token, rama: "main" };
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 401 ? "El token no es válido." : r.status === 404 ? "No encuentro ese repositorio (o el token no tiene acceso a él)." : j.message || "Error " + r.status);
    if (j.private) throw new Error("El repositorio debe ser público para que Instagram pueda tomar las fotos.");
    G.rama = j.default_branch || "main";
    if (j.permissions && !j.permissions.push) throw new Error("El token no tiene permiso de escritura (Contents: Read and write).");
    await db.collection("redes_config").doc("github").set(Object.assign({}, G, { por: YO, fecha: FV.serverTimestamp() }));
    m.innerHTML = `<div class="msg ok">Conectado a ${esc(owner)}/${esc(repo)} ✓</div>`;
    const inst = await GH.api(".github/workflows/publicar.yml".replace(/^/, "contents/") + "?ref=" + G.rama, { ok404: true });
    if (!inst) await instalarPublicador(); else pintar();
  } catch (e) { G = previo; m.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
}
async function instalarPublicador(){
  const m = $("gh-msg");
  try {
    m.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Instalando el publicador…</div>`;
    const x = await fetch("publicador/publicar.yml", { cache: "no-store" }); if (!x.ok) throw new Error("No encuentro publicador/publicar.yml en el repositorio. Súbelo primero.");
    const yml = await x.text();
    const arch = [{ ruta: ".github/workflows/publicar.yml", texto: yml }];
    if (!(await GH.api(`contents/.nojekyll?ref=${GH.rama()}`, { ok404: true }))) arch.push({ ruta: ".nojekyll", texto: "" });
    if (!(await GH.api(`contents/cola/.keep?ref=${GH.rama()}`, { ok404: true }))) arch.push({ ruta: "cola/.keep", texto: "" });
    await GH.commit(arch, "Instalar el publicador automático");
    m.innerHTML = `<div class="msg ok">Publicador instalado ✓ Ahora agrega los secretos de Meta (paso 2).</div>`;
  } catch (e) { m.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

/* =====================================================================
   Plan de diciembre (del PDF): 17 publicaciones con su texto
   ===================================================================== */
async function cargarPlan(){
  const H = "#mueblesideal #camastapizadas #camasamedida #mariara #carabobo #venezuela";
  const P = [
    [2, "reel", "Del listón a la cama: la estructura de madera y luego el tapizado, en 20 segundos.", "Así nace una cama Muebles Ideal: madera, goma y tela, hecha en nuestro taller de Mariara. Nada de cajas que vienen de afuera. ✨"],
    [3, "carrusel", "Elige tu tela: lino, pana y bouclé, una foto por tela con sus colores.", "¿Lino, pana o bouclé? Te mostramos cómo se ve cada tela y todos los colores. ¿Cuál va con tu cuarto? Dinos en los comentarios 👇"],
    [5, "reel", "Entrega real: cargando el camión, llegando, cama armada en el cuarto del cliente.", "Otro cuarto estrenando cama 🙌 Enviamos a Caracas, Maracay, Valencia y todo el país."],
    [7, "carrusel", "Medidas: individual, matrimonial, queen y king con sus centímetros y el espacio que ocupan.", "¿Cuál cama le cabe a tu cuarto? Guarda esta publicación para cuando vayas a medir 📏"],
    [8, "reel", "¿Qué hay dentro? Abre o corta una cama y muestra la estructura.", "Lo que no se ve es lo que hace que dure. Esto es lo que lleva por dentro una cama Muebles Ideal."],
    [9, "foto", "Cliente contento: foto de su cuarto + captura de su mensaje (con permiso).", "Lo que más nos gusta de nuestro trabajo: mensajes como este. Gracias por confiar en nosotros 💙"],
    [11, "reel", "Estrena cuarto para Navidad: cama nueva vestida con detalles navideños. Pon la fecha límite de pedidos.", "Esta Navidad estrena cuarto 🎄 Pedidos para entregar antes del 24: hasta el [fecha]."],
    [14, "carrusel", "Cómo comprar en 4 pasos: modelo → medidas y tela → fabricamos → entregamos.", "Comprar tu cama a medida es así de fácil: 1) eliges el modelo, 2) medidas y tela, 3) la fabricamos en Mariara, 4) te la llevamos a casa."],
    [15, "reel", "Primeros planos del tapizado: grapas, costuras, capitoneado (con música suave).", "Los detalles que hacen la diferencia, hechos a mano uno por uno."],
    [16, "reel", "Antes y después de un cuarto con la cama vieja y con la nueva.", "Mismo cuarto, otra vida. Mira el cambio 👀"],
    [18, "reel", "Último aviso de Navidad: modelos listos o en fabricación.", "Últimos días para recibir tu cama antes de Navidad. Escríbenos hoy."],
    [21, "reel", "Un día en el taller: el equipo trabajando, de la mañana a la entrega.", "Detrás de cada cama hay un equipo de Mariara que la hace con cariño. Te presentamos a quienes hacen tu descanso."],
    [22, "carrusel", "5 ideas para vestir tu cama en Navidad (cojines, mantas, luces).", "Ideas fáciles para que tu cuarto se vea de revista estas fiestas ✨"],
    [24, "foto", "Saludo de Navidad con la plantilla Navidad del editor.", "De parte de toda la familia Muebles Ideal: ¡Feliz Navidad! 🎄 Gracias por dejarnos entrar a sus hogares este año."],
    [28, "reel", "Resumen 2026: clips rápidos de entregas del año.", "Así fue nuestro 2026: cuartos y salas que ayudamos a transformar. ¡Gracias! 🙏"],
    [29, "carrusel", "Año nuevo, cama nueva: invita al Club Muebles Ideal de la página.", "Regístrate en el Club Muebles Ideal (en nuestra página) y sé el primero en enterarte de lanzamientos y promociones de 2027."],
    [31, "foto", "Saludo de fin de año.", "Que 2027 venga con buenos sueños 🥂 ¡Feliz año nuevo de parte de Muebles Ideal!"]
  ];
  const [h, mi] = (PREF.hora || "18:15").split(":").map(Number);
  const b = $("b-plan"); if (b) { b.disabled = true; b.textContent = "Cargando…"; }
  try {
    const lote = db.batch();
    for (const [dia, tipo, tema, texto] of P) {
      const f = new Date(2026, 11, dia, h, mi || 0).getTime();
      if (f < Date.now()) continue;
      lote.set(db.collection("redes").doc(idNuevo()), { tipo, destinos: { ig: true, fb: true }, fechaMs: f, fechaISO: new Date(f).toISOString(), texto: texto + "\n\n" + H, link: "ambos", tema, estado: "borrador", error: "", archivos: [], portada: null, mini: "", creado: FV.serverTimestamp(), actualizado: FV.serverTimestamp(), por: YO });
      await new Promise(r => setTimeout(r, 2));
    }
    await lote.commit(); await cargarPosts(); toast("Plan de diciembre cargado. Ponle la foto o el video a cada uno."); pintar();
  } catch (e) { toast(e.message); if (b) { b.disabled = false; b.textContent = "Cargar plan de diciembre"; } }
}
