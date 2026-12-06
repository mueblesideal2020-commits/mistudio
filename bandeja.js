/* =====================================================================
   MISTUDIO · Bandeja: mensajes de Instagram y Messenger, y comentarios.
   Habla directo con la API de Meta desde el navegador con el token de la página
   (guardado en Firestore: redes_config/meta, solo lo leen dueño y administrador).
   ===================================================================== */
const GV = "https://graph.facebook.com/v25.0/";
let MT = null, BJ = { vista: "mensajes", filtro: "todos", convs: [], coms: [], abierta: null, hilo: [], cargando: false, error: "", ultima: 0 }, RESP = [], bjTimer = null;
const RESP_DEF = [
  { t: "📍 Ubicación", x: "¡Hola! Nuestro taller está en Mariara, estado Carabobo 📍 Te envío la ubicación exacta por WhatsApp: 0414-944-2672. ¡Te esperamos!" },
  { t: "🕘 Horario", x: "Atendemos de lunes a sábado. Escríbenos por aquí o al WhatsApp 0414-944-2672 y te atendemos con gusto. [Cambia este texto por tu horario exacto en Ajustes]" },
  { t: "💳 Formas de pago", x: "Aceptamos [escribe aquí tus formas de pago en Ajustes]. Para separar tu pedido trabajamos con un anticipo y el resto al entregar." },
  { t: "📏 Medidas", x: "Hacemos camas individual, matrimonial, queen y king, y también a la medida que necesites. ¿Qué medida te interesa?" },
  { t: "🚚 Envíos", x: "Enviamos a Caracas, Maracay, Valencia y todo el país 🚚 ¿A qué ciudad sería el envío?" },
  { t: "📲 WhatsApp", x: "¡Con gusto! Escríbenos al WhatsApp 0414-944-2672 y te pasamos precios, telas y colores disponibles 😊" }
];
async function cargarMeta(){
  try { const d = await db.collection("redes_config").doc("meta").get(); MT = d.exists && d.data().token ? d.data() : null; } catch (e) { MT = null; }
  try { const d = await db.collection("redes_config").doc("respuestas").get(); RESP = d.exists && Array.isArray(d.data().lista) ? d.data().lista : RESP_DEF.slice(); } catch (e) { RESP = RESP_DEF.slice(); }
}
async function gapi(ruta, params = {}, metodo = "GET", token){
  const url = new URL(GV + ruta); const op = { method: metodo };
  const tk = token || (MT && MT.token);
  if (metodo === "GET") { for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v); url.searchParams.set("access_token", tk); }
  else { const b = new URLSearchParams(); for (const [k, v] of Object.entries(params)) b.set(k, typeof v === "object" ? JSON.stringify(v) : String(v)); b.set("access_token", tk); op.body = b; }
  let r; try { r = await fetch(url, op); } catch (e) { throw new Error("No hay conexión. Revisa tu internet."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {}, c = e.code, m = e.error_user_msg || e.message || "Meta respondió " + r.status;
    if (c === 190) throw new Error("El token de Meta venció o se revocó. Saca uno nuevo y pégalo en Ajustes → Bandeja.");
    if (e.error_subcode === 2018278 || e.error_subcode === 2534022 || /24|window|outside|per[ií]odo|permitid|ventana/i.test(m)) throw Object.assign(new Error("Pasaron más de 24 horas desde el último mensaje del cliente: Meta no deja responder desde una app. Respóndele desde Instagram o Facebook."), { ventana: true });
    if (c === 10 || c === 200 || c === 3) throw new Error("A la app le falta un permiso de Meta para esto (" + m + "). Revisa Ajustes → Bandeja.");
    if (c === 4 || c === 17 || c === 32 || c === 613) throw new Error("Meta pidió esperar un poco (demasiadas consultas). Intenta en unos minutos.");
    throw new Error(m);
  }
  return j;
}
const hace = t => { const s = (Date.now() - new Date(t).getTime()) / 1000; if (s < 60) return "ahora"; if (s < 3600) return Math.floor(s / 60) + " min"; if (s < 86400) return Math.floor(s / 3600) + " h"; if (s < 7 * 86400) return Math.floor(s / 86400) + " d"; return new Date(t).toLocaleDateString("es-VE", { day: "numeric", month: "short" }); };
const vistoK = id => "bj-visto-" + id;
const visto = (id, t) => { try { const v = localStorage.getItem(vistoK(id)); return v && v >= t; } catch (e) { return false; } };
const marcarVisto = (id, t) => { try { localStorage.setItem(vistoK(id), t); } catch (e) {} };

/* ---------- Carga ---------- */
async function cargarConvs(){
  const campos = "id,updated_time,participants,messages.limit(1){message,from,created_time,attachments.limit(1){mime_type}}";
  const lista = [];
  const errores = [];
  for (const plat of ["instagram", "messenger"]) {
    try {
      const j = await gapi(`${MT.page}/conversations`, { platform: plat, fields: campos, limit: 30 });
      for (const c of j.data || []) {
        const m = (c.messages && c.messages.data || [])[0] || {};
        const yo = plat === "instagram" ? MT.ig : MT.page;
        const otro = (c.participants && c.participants.data || []).find(p => p.id !== yo && p.id !== MT.page && p.id !== MT.ig) || {};
        const deCliente = m.from && m.from.id !== yo && m.from.id !== MT.page;
        lista.push({ id: c.id, plat, t: m.created_time || c.updated_time, nombre: otro.username || otro.name || "Cliente", cid: otro.id, ult: m.message || (m.attachments ? "📎 Archivo" : ""), deCliente });
      }
    } catch (e) { errores.push((plat === "instagram" ? "Instagram: " : "Messenger: ") + e.message); }
  }
  lista.sort((a, b) => b.t.localeCompare(a.t));
  BJ.convs = lista;
  return errores;
}
async function cargarComs(){
  const out = [], errores = [];
  try {
    const j = await gapi(`${MT.ig}/media`, { fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments.limit(30){id,text,username,timestamp,hidden,from,replies{id,text,username,timestamp}}", limit: 12 });
    for (const p of j.data || []) for (const c of (p.comments && p.comments.data) || []) {
      const rs = (c.replies && c.replies.data) || [];
      if (c.username && MT.usuario && c.username === MT.usuario) continue;
      out.push({ id: c.id, plat: "instagram", t: c.timestamp, nombre: c.username || "Cliente", texto: c.text || "", oculto: !!c.hidden, resp: rs.map(r => ({ nombre: r.username, texto: r.text, t: r.timestamp, mio: MT.usuario && r.username === MT.usuario })), post: { img: p.thumbnail_url || p.media_url, cap: p.caption || "", url: p.permalink } });
    }
  } catch (e) { errores.push("Comentarios de Instagram: " + e.message); }
  try {
    const j = await gapi(`${MT.page}/posts`, { fields: "id,message,full_picture,created_time,permalink_url,comments.limit(30).order(reverse_chronological){id,message,from,created_time,is_hidden,comments{id,message,from,created_time}}", limit: 12 });
    for (const p of j.data || []) for (const c of (p.comments && p.comments.data) || []) {
      if (c.from && c.from.id === MT.page) continue;
      const rs = (c.comments && c.comments.data) || [];
      out.push({ id: c.id, plat: "facebook", t: c.created_time, nombre: (c.from && c.from.name) || "Cliente de Facebook", texto: c.message || "", oculto: !!c.is_hidden, resp: rs.map(r => ({ nombre: r.from && r.from.name, texto: r.message, t: r.created_time, mio: r.from && r.from.id === MT.page })), post: { img: p.full_picture, cap: p.message || "", url: p.permalink_url } });
    }
  } catch (e) { errores.push("Comentarios de Facebook: " + e.message); }
  out.sort((a, b) => b.t.localeCompare(a.t));
  BJ.coms = out;
  return errores;
}
const reciente = (t, dias) => Date.now() - new Date(t).getTime() < dias * 864e5;
const sinResponderComs = () => BJ.coms.filter(c => !c.oculto && !c.resp.some(r => r.mio) && reciente(c.t, 14));
const sinLeerConvs = () => BJ.convs.filter(c => c.deCliente && !visto(c.id, c.t) && reciente(c.t, 7));
async function refrescarBandeja(silencioso){
  if (!MT || BJ.cargando) return;
  BJ.cargando = true; if (!silencioso && TAB === "bandeja" && !ED) pintarBandeja();
  const e1 = await cargarConvs(), e2 = await cargarComs();
  BJ.error = e1.concat(e2).join(" · "); BJ.cargando = false; BJ.ultima = Date.now();
  if (TAB === "bandeja" && !ED && !BJ.abierta) pintarBandeja();
  actualizarBadgeBandeja();
}
function actualizarBadgeBandeja(){
  const n = sinLeerConvs().length + sinResponderComs().length;
  document.querySelectorAll('[data-nav="bandeja"]').forEach(b => { let x = b.querySelector(".bd"); if (n && !x) { x = document.createElement("b"); x.className = "bd"; b.appendChild(x); } if (x) { if (n) x.textContent = n > 99 ? "99+" : n; else x.remove(); } });
}
function iniciarBandejaAuto(){ clearInterval(bjTimer); if (!MT) return; refrescarBandeja(true); bjTimer = setInterval(() => { if (!document.hidden) refrescarBandeja(true); }, 90e3); }

/* ---------- Pantalla ---------- */
const icoPlat = p => p === "instagram" ? `<span class="pl ig" title="Instagram">IG</span>` : p === "facebook" ? `<span class="pl fb" title="Facebook">f</span>` : `<span class="pl ms" title="Messenger">M</span>`;
function pintarBandeja(){
  try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) {}
  if (!MT) {
    $("contenido").innerHTML = `<div class="card"><h2>Bandeja de mensajes y comentarios</h2><p class="ayuda">Aquí vas a ver y responder los mensajes de Instagram y Messenger y los comentarios de tus publicaciones. Falta conectarla una vez: el token de la página necesita unos permisos más.</p>
      ${ROL === "dueno" ? `<button type="button" class="btn" data-ir-aj>Conectar en Ajustes</button>` : `<p class="ayuda">El dueño debe conectarla en Ajustes.</p>`}</div>`;
    const b = document.querySelector("[data-ir-aj]"); if (b) b.addEventListener("click", () => { TAB = "ajustes"; pintar(); setTimeout(() => { const c = $("bj-card"); if (c) c.scrollIntoView({ behavior: "smooth" }); }, 80); });
    return;
  }
  if (BJ.abierta) return pintarHilo();
  const nM = sinLeerConvs().length, nC = sinResponderComs().length;
  const convs = BJ.convs.filter(c => BJ.filtro === "todos" || (BJ.filtro === "sinleer" ? sinLeerConvs().includes(c) : c.plat === BJ.filtro));
  const coms = BJ.coms.filter(c => BJ.filtro === "todos" || (BJ.filtro === "sinleer" ? sinResponderComs().includes(c) : c.plat === BJ.filtro));
  const filtros = BJ.vista === "mensajes" ? [["todos", "Todos"], ["sinleer", "Sin leer"], ["instagram", "Instagram"], ["messenger", "Messenger"]] : [["todos", "Todos"], ["sinleer", "Sin responder"], ["instagram", "Instagram"], ["facebook", "Facebook"]];
  $("contenido").innerHTML = `
    <div class="bj-top"><div class="seg" role="tablist"><button type="button" data-bv="mensajes" aria-selected="${BJ.vista === "mensajes"}">Mensajes${nM ? ` <b class="cnt-b">${nM}</b>` : ""}</button><button type="button" data-bv="comentarios" aria-selected="${BJ.vista === "comentarios"}">Comentarios${nC ? ` <b class="cnt-b">${nC}</b>` : ""}</button></div>
      <button type="button" class="btn mini suave" id="bj-ref" ${BJ.cargando ? "disabled" : ""}>${BJ.cargando ? "Actualizando…" : "↻ Actualizar"}</button></div>
    <div class="chips bj-filtros" style="margin-bottom:12px">${filtros.map(([k, n]) => `<button type="button" data-bf="${k}" aria-pressed="${BJ.filtro === k}">${n}</button>`).join("")}</div>
    ${BJ.error ? `<div class="msg warn" style="margin:0 0 12px">${esc(BJ.error)}</div>` : ""}
    ${BJ.cargando && !BJ.ultima ? `<div class="pensando"><i></i>Trayendo tus mensajes y comentarios…</div>` : BJ.vista === "mensajes" ? (convs.length ? `<div class="bj-lista">${convs.map(c => ` <button type="button" class="bj-it ${sinLeerConvs().includes(c) ? "nuevo" : ""}" data-conv="${c.id}">
        <span class="av-c">${esc((c.nombre || "?")[0].toUpperCase())}${icoPlat(c.plat)}</span>
        <span class="bj-tx"><b>${esc(c.nombre)}</b><small>${c.deCliente ? "" : "Tú: "}${esc(c.ult || "")}</small></span><span class="bj-t">${hace(c.t)}${Date.now() - new Date(c.t).getTime() > 864e5 ? `<br><small title="Pasaron más de 24 h: respóndela en ${c.plat === "instagram" ? "Instagram" : "Messenger"}">🔒 24 h</small>` : ""}</span></button>`).join("")}</div>` : `<p class="vacio">No hay conversaciones${BJ.filtro !== "todos" ? " con este filtro" : ""}.</p>`)
      : (coms.length ? `<div class="bj-coms">${coms.map(tarjetaCom).join("")}</div>` : `<p class="vacio">No hay comentarios${BJ.filtro !== "todos" ? " con este filtro" : ""}.</p>`)}
    ${BJ.ultima ? `<p class="ayuda" style="text-align:center;margin-top:14px">Actualizado ${hace(new Date(BJ.ultima).toISOString())} · se revisa sola cada minuto y medio mientras la app está abierta.</p>` : ""}`;
  document.querySelectorAll("[data-bv]").forEach(b => b.addEventListener("click", () => { BJ.vista = b.dataset.bv; BJ.filtro = "todos"; pintarBandeja(); }));
  document.querySelectorAll("[data-bf]").forEach(b => b.addEventListener("click", () => { BJ.filtro = b.dataset.bf; pintarBandeja(); }));
  $("bj-ref").addEventListener("click", () => refrescarBandeja());
  document.querySelectorAll("[data-conv]").forEach(b => b.addEventListener("click", () => abrirHilo(BJ.convs.find(c => c.id === b.dataset.conv))));
  enlazarComs(); actualizarBadgeBandeja();
  if (!BJ.ultima && !BJ.cargando) refrescarBandeja();
}
function tarjetaCom(c){
  const resp = c.resp.some(r => r.mio);
  return `<div class="bj-com ${c.oculto ? "oculto" : ""}" data-com="${c.id}">
    <div class="bj-cm-top">${c.post.img ? `<a href="${esc(c.post.url || "#")}" target="_blank" rel="noopener" class="bj-mini" style="background-image:url('${esc(c.post.img)}')"></a>` : ""}
      <div class="bj-cm-tx"><b>${esc(c.nombre)}</b> ${icoPlat(c.plat)} <small>${hace(c.t)}${c.oculto ? " · oculto" : ""}${resp ? " · respondido ✓" : ""}</small><p>${esc(c.texto)}</p></div></div>
    ${c.resp.length ? `<div class="bj-resps">${c.resp.map(r => `<div class="${r.mio ? "mio" : ""}"><b>${esc(r.nombre || "")}</b> ${esc(r.texto || "")}</div>`).join("")}</div>` : ""}
    <div class="bj-cm-acc"><button type="button" class="btn mini suave" data-cresp="${c.id}">Responder</button><button type="button" class="btn mini borde" data-cocul="${c.id}">${c.oculto ? "Mostrar" : "Ocultar"}</button></div>
    <div class="bj-cm-form" id="cf-${c.id}"></div></div>`;
}
function enlazarComs(){
  document.querySelectorAll("[data-cresp]").forEach(b => b.addEventListener("click", () => formCom(BJ.coms.find(c => c.id === b.dataset.cresp))));
  document.querySelectorAll("[data-cocul]").forEach(b => b.addEventListener("click", async () => {
    const c = BJ.coms.find(x => x.id === b.dataset.cocul); b.disabled = true;
    try { await gapi(c.id, c.plat === "instagram" ? { hide: !c.oculto } : { is_hidden: !c.oculto }, "POST"); c.oculto = !c.oculto; toast(c.oculto ? "Comentario oculto." : "Comentario visible otra vez."); pintarBandeja(); }
    catch (e) { toast(e.message); b.disabled = false; }
  }));
}
function cajaRespuesta(idt, contexto){
  return `<div class="bj-rapidas">${RESP.map((r, i) => `<button type="button" data-rq="${i}">${esc(r.t)}</button>`).join("")}</div>
    <textarea id="${idt}" class="bj-ta" placeholder="Escribe tu respuesta…"></textarea>
    <div class="acc" style="margin-top:8px">${CLAVE ? `<button type="button" class="btn mini suave" id="${idt}-ia">✨ Sugerir con IA</button>` : ""}<button type="button" class="btn mini" id="${idt}-env">Enviar</button></div><div id="${idt}-msg"></div>`;
}
function enlazarCaja(idt, enviar, contexto){
  const ta = $(idt);
  document.querySelectorAll("[data-rq]").forEach(b => b.addEventListener("click", () => { const r = RESP[+b.dataset.rq]; ta.value = (ta.value.trim() ? ta.value.trim() + "\n" : "") + r.x; ta.focus(); }));
  const ia = $(idt + "-ia"); if (ia) ia.addEventListener("click", async () => {
    ia.disabled = true; ia.textContent = "Pensando…";
    try { ta.value = await sugerirRespuesta(contexto()); ta.focus(); } catch (e) { $(idt + "-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
    ia.disabled = false; ia.textContent = "✨ Sugerir con IA";
  });
  $(idt + "-env").addEventListener("click", async () => {
    const t = ta.value.trim(); if (!t) return ta.focus();
    const b = $(idt + "-env"); b.disabled = true; b.textContent = "Enviando…";
    try { await enviar(t); } catch (e) { $(idt + "-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; b.textContent = "Enviar"; }
  });
}
function formCom(c){
  const z = $("cf-" + c.id); if (z.innerHTML) { z.innerHTML = ""; return; }
  const idt = "ta-" + c.id.replace(/\W/g, "");
  z.innerHTML = cajaRespuesta(idt);
  enlazarCaja(idt, async t => {
    await gapi(c.plat === "instagram" ? `${c.id}/replies` : `${c.id}/comments`, { message: t }, "POST");
    c.resp.push({ nombre: c.plat === "instagram" ? MT.usuario : "Muebles Ideal", texto: t, t: new Date().toISOString(), mio: true });
    toast("Respuesta publicada ✓"); pintarBandeja();
  }, () => ({ tipo: "comentario", plataforma: c.plat, publicacion: c.post.cap.slice(0, 300), cliente: c.nombre, mensajes: [{ de: "cliente", texto: c.texto }].concat(c.resp.map(r => ({ de: r.mio ? "negocio" : "cliente", texto: r.texto }))) }));
  $(idt).focus();
}

/* ---------- Conversación ---------- */
async function abrirHilo(c){
  BJ.abierta = c; BJ.hilo = []; marcarVisto(c.id, c.t); actualizarBadgeBandeja();
  pintarHilo(true);
  try {
    let lista = [];
    try { const j = await gapi(c.id, { fields: "messages.limit(25){id,message,from,created_time,attachments{mime_type,image_data,file_url,video_data}}" }); lista = (j.messages && j.messages.data) || []; } catch (e) { lista = []; }
    if (!lista.some(m => m.from && m.created_time)) {
      // Plan B: pedir la lista de mensajes y luego cada uno (Meta solo da detalle de los 20 más recientes)
      const j = await gapi(c.id, { fields: "messages.limit(20){id}" });
      const ids = ((j.messages && j.messages.data) || []).map(m => m.id).slice(0, 20);
      lista = (await Promise.all(ids.map(id => gapi(id, { fields: "id,message,from,created_time,attachments{mime_type,image_data,file_url,video_data}" }).catch(() => null)))).filter(Boolean);
    }
    lista.sort((a, b) => String(a.created_time).localeCompare(String(b.created_time)));
    BJ.hilo = lista;
    if (!lista.length) { BJ.hilo = null; BJ.errHilo = "Meta no entregó los mensajes de esta conversación. Puede ser una conversación muy vieja o una solicitud de mensaje sin aceptar: ábrela en Instagram."; }
    pintarHilo();
  } catch (e) { BJ.hilo = null; BJ.errHilo = e.message; pintarHilo(); }
}
function pintarHilo(cargando){
  const c = BJ.abierta, yo = c.plat === "instagram" ? MT.ig : MT.page;
  const ultCli = (BJ.hilo || []).filter(m => m.from && m.from.id !== yo && m.from.id !== MT.page).pop();
  const tCli = ultCli ? ultCli.created_time : (c.deCliente ? c.t : null);
  const fuera = !cargando && (!tCli || Date.now() - new Date(tCli).getTime() > 24 * 3600e3);
  const adj = m => { const a = (m.attachments && m.attachments.data || [])[0]; if (!a && !m.message && !m.sticker && !m.story) return `<i style="opacity:.75">(reel, publicación o nota de voz: se ve en Instagram)</i>`; if (!a) return m.sticker ? `<img src="${esc(m.sticker)}" alt="" class="bj-img">` : m.story ? "<i>Respondió a tu historia</i>" : ""; const u = (a.image_data && a.image_data.url) || (a.video_data && a.video_data.url) || a.file_url; return /image/.test(a.mime_type || "") && u ? `<img src="${esc(u)}" alt="" class="bj-img">` : u ? `<a href="${esc(u)}" target="_blank" rel="noopener">📎 Ver archivo</a>` : "📎 Archivo"; };
  $("contenido").innerHTML = `<div class="bj-hilo card">
    <div class="bj-h-top"><button type="button" class="ic" id="bj-atras" aria-label="Volver">‹</button><span class="av-c">${esc((c.nombre || "?")[0].toUpperCase())}${icoPlat(c.plat)}</span><b>${esc(c.nombre)}</b></div>
    <div class="bj-msgs" id="bj-msgs">${cargando ? `<div class="pensando"><i></i>Abriendo la conversación…</div>` : BJ.hilo === null ? `<div class="msg err">${esc(BJ.errHilo || "No pude abrir la conversación.")}</div>`
      : BJ.hilo.map(m => { const mio = m.from && (m.from.id === yo || m.from.id === MT.page); return `<div class="bj-m ${mio ? "mio" : ""}"><div>${esc(m.message || "")}${adj(m)}</div><small>${new Date(m.created_time).toLocaleString("es-VE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small></div>`; }).join("")}</div>
    ${fuera ? `<div class="msg warn">Pasaron más de 24 horas desde el último mensaje del cliente. Meta no deja responder desde una app después de ese tiempo: contesta desde ${c.plat === "instagram" ? "Instagram" : "Messenger"} o espera a que el cliente vuelva a escribir (entonces se abre otra vez aquí).</div>` : ""}
    ${fuera ? `<div class="bj-caja"><a class="btn suave" style="display:flex;justify-content:center" href="${c.plat === "instagram" ? "https://www.instagram.com/direct/inbox/" : "https://business.facebook.com/latest/inbox/messenger"}" target="_blank" rel="noopener">Abrir en ${c.plat === "instagram" ? "Instagram" : "Business Suite"}</a></div>` : `<div class="bj-caja">${cajaRespuesta("ta-hilo")}</div>`}</div>`;
  $("bj-atras").addEventListener("click", () => { BJ.abierta = null; pintarBandeja(); });
  const box = $("bj-msgs"); box.scrollTop = box.scrollHeight;
  if (cargando || fuera) return;
  enlazarCaja("ta-hilo", async t => {
    try { await gapi(`${MT.page}/messages`, { recipient: { id: c.cid }, message: { text: t }, messaging_type: "RESPONSE" }, "POST"); }
    catch (e) {
      if (!e.ventana) throw e;
      // Meta, en "acceso estándar", solo deja que la app escriba a quienes tienen un rol en la app.
      // Intento con la etiqueta de agente humano; si tampoco, copio el texto y abro el chat en Instagram.
      try { await gapi(`${MT.page}/messages`, { recipient: { id: c.cid }, message: { text: t }, messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" }, "POST"); }
      catch (e2) { await copiarYAbrir(c, t); return; }
    }
    BJ.hilo.push({ message: t, from: { id: yo }, created_time: new Date().toISOString() });
    c.ult = t; c.deCliente = false; c.t = new Date().toISOString(); marcarVisto(c.id, c.t);
    pintarHilo(); toast("Mensaje enviado ✓");
  }, () => ({ tipo: "mensaje directo", plataforma: c.plat, cliente: c.nombre, mensajes: (BJ.hilo || []).slice(-12).map(m => ({ de: m.from && (m.from.id === yo || m.from.id === MT.page) ? "negocio" : "cliente", texto: m.message || "(foto o archivo)" })) }));
}

async function copiarYAbrir(c, t){
  try { await navigator.clipboard.writeText(t); } catch (e) {}
  const url = c.plat === "instagram" ? `https://ig.me/m/${encodeURIComponent(c.nombre)}` : "https://business.facebook.com/latest/inbox/messenger";
  $("ta-hilo-msg").innerHTML = `<div class="msg warn">Meta todavía no deja que MISTUDIO le escriba directo a tus clientes (la app está en “acceso estándar”). <b>Tu respuesta ya está copiada</b>: abre el chat, mantén el dedo en la caja de texto y toca <b>Pegar</b>.</div>
    <a class="btn azul" id="bj-pegar" style="display:flex;justify-content:center;margin-top:8px" href="${url}" target="_blank" rel="noopener">Abrir el chat en ${c.plat === "instagram" ? "Instagram" : "Business Suite"} y pegar</a>`;
  const b = $("ta-hilo-env"); if (b) { b.disabled = false; b.textContent = "Enviar"; }
  // En el iPhone el portapapeles solo se puede llenar al tocar: se copia otra vez al tocar el botón
  $("bj-pegar").addEventListener("click", () => { try { navigator.clipboard.writeText(($("ta-hilo") && $("ta-hilo").value.trim()) || t); } catch (e) {} });
}

/* ---------- IA: respuesta sugerida ---------- */
async function sugerirRespuesta(ctx){
  if (!CLAVE) throw new Error("Conecta la IA (Gemini) en Ajustes.");
  const datos = RESP.map(r => `- ${r.t.replace(/^\W+/, "")}: ${r.x}`).join("\n");
  const prompt = `Eres quien atiende a los clientes de Muebles Ideal (@camas_ideal2020), fábrica de camas tapizadas y sofás a medida con taller propio en Mariara, Carabobo, Venezuela. WhatsApp: ${waTxt()}. Página: ${PREF.pagina}.
Datos del negocio que puedes usar (son las respuestas guardadas por el dueño; ignora lo que esté entre corchetes):
${datos}

Esto es un ${ctx.tipo} en ${ctx.plataforma}${ctx.publicacion ? ` sobre la publicación: "${ctx.publicacion}"` : ""}. Cliente: ${ctx.cliente}.
Conversación (de lo más viejo a lo más nuevo):
${ctx.mensajes.map(m => `${m.de === "cliente" ? "CLIENTE" : "NOSOTROS"}: ${m.texto}`).join("\n")}

Escribe la próxima respuesta de Muebles Ideal al cliente.
Reglas: español de Venezuela, cálido y breve (1 a 3 frases${ctx.tipo === "comentario" ? ", corto porque es público" : ""}); máximo 2 emojis; NUNCA inventes precios, direcciones exactas, horarios, formas de pago ni plazos que no estén en los datos; si preguntan precio o algo que no sabes, invita a escribir al WhatsApp o pide la medida y la tela para cotizar; en comentarios públicos no des precios, invita al mensaje directo o al WhatsApp. No repitas un saludo si ya saludamos.
Responde SOLO con JSON: {"respuesta": "..."}`;
  const o = await MiIA.json(CLAVE, MODELO, prompt, 1500);
  return String(o.respuesta || "").trim();
}

/* ---------- Ajustes: conectar y respuestas rápidas ---------- */
function ajustesBandejaHTML(){
  const dueno = ROL === "dueno";
  return `<div class="card" id="bj-card"><h2>4 · Bandeja (mensajes y comentarios)</h2>
    ${MT ? `<div class="msg ok" style="margin:0 0 10px">Conectada a <b>@${esc(MT.usuario || "")}</b> y la página <b>${esc(MT.nombre || "")}</b>.</div>` : ""}
    ${dueno ? `<p class="ayuda">Usa el <b>token de la página</b> (el que dio “Tipo: Page”), pero generado con estos permisos además de los 6 de antes:</p>
      <p class="ayuda"><code>instagram_manage_messages</code> <code>instagram_manage_comments</code> <code>pages_messaging</code> <code>pages_manage_metadata</code> <code>pages_read_user_content</code> <code>pages_manage_engagement</code></p>
      <p class="ayuda">El token nuevo sirve también para publicar: ponlo igual en el secreto <b>META_TOKEN</b> de GitHub para tener uno solo.</p>
      <label class="f">Token de la página<input id="bj-tk" type="password" autocomplete="off" placeholder="EAA…"></label>
      <div class="acc" style="margin-top:10px"><button type="button" class="btn azul" id="bj-ok">${MT ? "Cambiar token" : "Conectar bandeja"}</button></div><div id="bj-msg"></div>` : ""}
    <h3 style="font-size:.95rem;margin:16px 0 8px">Respuestas rápidas</h3>
    <p class="ayuda">Salen como botones al responder. La IA también las usa como datos del negocio: cambia lo que está entre [corchetes].</p>
    <div id="rq-lista">${RESP.map((r, i) => `<div class="rq-f"><input data-rqt="${i}" value="${esc(r.t)}" maxlength="30" aria-label="Título"><textarea data-rqx="${i}" rows="2" aria-label="Texto">${esc(r.x)}</textarea><button type="button" class="btn mini peligro" data-rqb="${i}" aria-label="Quitar">×</button></div>`).join("")}</div>
    <div class="acc" style="margin-top:10px"><button type="button" class="btn mini suave" id="rq-mas">+ Agregar respuesta</button><button type="button" class="btn mini" id="rq-ok">Guardar respuestas</button></div></div>`;
}
function enlazarAjustesBandeja(){
  const leer = () => { RESP = [...document.querySelectorAll("[data-rqt]")].map(i => ({ t: i.value.trim(), x: document.querySelector(`[data-rqx="${i.dataset.rqt}"]`).value.trim() })).filter(r => r.t && r.x); };
  const ok = $("bj-ok"); if (ok) ok.addEventListener("click", conectarBandeja);
  $("rq-mas").addEventListener("click", () => { leer(); RESP.push({ t: "Nueva", x: "" }); pintarAjustes(); setTimeout(() => $("bj-card").scrollIntoView(), 30); });
  document.querySelectorAll("[data-rqb]").forEach(b => b.addEventListener("click", () => { leer(); RESP.splice(+b.dataset.rqb, 1); pintarAjustes(); setTimeout(() => $("bj-card").scrollIntoView(), 30); }));
  $("rq-ok").addEventListener("click", async () => { leer(); try { await db.collection("redes_config").doc("respuestas").set({ lista: RESP }); toast("Respuestas guardadas ✓"); } catch (e) { toast(e.message); } });
}
async function conectarBandeja(){
  const tk = $("bj-tk").value.trim(), m = $("bj-msg"), b = $("bj-ok");
  if (!/^EAA/.test(tk)) { m.innerHTML = `<div class="msg err">Pega el token de la página completo (empieza por EAA).</div>`; return; }
  b.disabled = true; m.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>Probando el token…</div>`;
  try {
    const me = await gapi("me", { fields: "id,name,instagram_business_account{id,username}" }, "GET", tk);
    if (!me.instagram_business_account) throw new Error("Ese token no es de la página CamasIdeal2020 o la página no tiene Instagram conectado. Usa el que dio “Tipo: Page”.");
    const dbg = await gapi("me/permissions", {}, "GET", tk).catch(() => null);
    const datos = { token: tk, page: me.id, nombre: me.name, ig: me.instagram_business_account.id, usuario: me.instagram_business_account.username, por: YO, fecha: FV.serverTimestamp() };
    let aviso = "";
    try { await gapi(`${me.id}/conversations`, { platform: "instagram", limit: 1, fields: "id" }, "GET", tk); } catch (e) { aviso += `<br><b>Mensajes:</b> ${esc(e.message)}`; }
    try { await gapi(`${me.instagram_business_account.id}/media`, { limit: 1, fields: "id,comments.limit(1){id}" }, "GET", tk); } catch (e) { aviso += `<br><b>Comentarios:</b> ${esc(e.message)}`; }
    await db.collection("redes_config").doc("meta").set(datos);
    MT = datos; BJ.ultima = 0; iniciarBandejaAuto();
    m.innerHTML = aviso ? `<div class="msg warn">Token guardado, pero Meta no dejó todo:${aviso}</div>` : `<div class="msg ok">Bandeja conectada ✓ Ya puedes ver tus mensajes y comentarios.</div>`;
    b.disabled = false; b.textContent = "Cambiar token";
  } catch (e) { m.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
}
