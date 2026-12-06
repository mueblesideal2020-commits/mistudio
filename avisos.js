/* =====================================================================
   MISTUDIO · Avisos en el teléfono (notificaciones push)
   - Pide permiso, suscribe este teléfono y guarda la suscripción en Firestore.
   - Copia las claves a los "secretos" de GitHub (cifrados con la llave pública
     del repositorio: sello de libsodium = tweetnacl + BLAKE2b).
   - Instala el revisor publicador/avisos.yml, que corre cada 5 minutos.
   ===================================================================== */
const MiAvisos = (() => {
  const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const deB64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  const b64 = b => { let s = ""; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };

  /* BLAKE2b (RFC 7693) con BigInt: solo se usa para 64 bytes, la velocidad da igual */
  const M = (1n << 64n) - 1n;
  const IV = ["6a09e667f3bcc908", "bb67ae8584caa73b", "3c6ef372fe94f82b", "a54ff53a5f1d36f1", "510e527fade682d1", "9b05688c2b3e6c1f", "1f83d9abfb41bd6b", "5be0cd19137e2179"].map(h => BigInt("0x" + h));
  const S = [[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],[7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],[12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],[10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
  const rot = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M;
  function blake2b(datos, largo) {
    const h = IV.slice(); h[0] ^= 0x01010000n ^ BigInt(largo);
    const n = datos.length, bloques = Math.max(1, Math.ceil(n / 128));
    for (let b = 0; b < bloques; b++) {
      const blk = new Uint8Array(128); blk.set(datos.subarray(b * 128, b * 128 + 128));
      const m = []; for (let i = 0; i < 16; i++) { let x = 0n; for (let k = 7; k >= 0; k--) x = (x << 8n) | BigInt(blk[i * 8 + k]); m.push(x); }
      const ult = b === bloques - 1, t = BigInt(ult ? n : (b + 1) * 128);
      const v = h.concat(IV); v[12] ^= t & M; if (ult) v[14] ^= M;
      const G = (a, bb, c, d, x, y) => { v[a] = (v[a] + v[bb] + x) & M; v[d] = rot(v[d] ^ v[a], 32); v[c] = (v[c] + v[d]) & M; v[bb] = rot(v[bb] ^ v[c], 24); v[a] = (v[a] + v[bb] + y) & M; v[d] = rot(v[d] ^ v[a], 16); v[c] = (v[c] + v[d]) & M; v[bb] = rot(v[bb] ^ v[c], 63); };
      for (let r = 0; r < 12; r++) { const s = S[r % 10];
        G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]); G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
        G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]); G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]); }
      for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
    }
    const out = new Uint8Array(largo); for (let i = 0; i < largo; i++) out[i] = Number((h[i >> 3] >> BigInt(8 * (i & 7))) & 0xffn); return out;
  }
  /* crypto_box_seal de libsodium, que es lo que pide GitHub para los secretos */
  function sellar(texto, llaveB64) {
    const pk = Uint8Array.from(atob(llaveB64), c => c.charCodeAt(0));
    const e = nacl.box.keyPair();
    const nonce = blake2b(new Uint8Array([...e.publicKey, ...pk]), 24);
    const c = nacl.box(new TextEncoder().encode(texto), nonce, pk, e.secretKey);
    const out = new Uint8Array(32 + c.length); out.set(e.publicKey); out.set(c, 32); return b64(out);
  }
  async function guardarSecretos(obj) {
    let pk;
    try { pk = await GH.api("actions/secrets/public-key"); }
    catch (e) { throw new Error(/permiso|403/.test(e.message) ? "SECRETOS" : e.message); }
    for (const [nombre, valor] of Object.entries(obj)) {
      try { await GH.api(`actions/secrets/${nombre}`, { method: "PUT", body: { encrypted_value: sellar(valor, pk.key), key_id: pk.key_id } }); }
      catch (e) { throw new Error(/permiso|403/.test(e.message) ? "SECRETOS" : e.message); }
    }
  }
  const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const soporta = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const nombreEquipo = () => esIOS() ? (/iPad/.test(navigator.userAgent) ? "iPad" : "iPhone") : /Android/.test(navigator.userAgent) ? "Teléfono Android" : "Computadora";
  async function miSuscripcion() { if (!soporta()) return null; try { const r = await navigator.serviceWorker.getRegistration(); return r ? await r.pushManager.getSubscription() : null; } catch (e) { return null; } }
  async function leerDoc() { const d = await db.collection("redes_config").doc("push").get(); return d.exists ? d.data() : {}; }

  async function instalarRevisor() {
    const x = await fetch("publicador/avisos.yml", { cache: "no-store" });
    if (!x.ok) throw new Error("No encuentro publicador/avisos.yml en el repositorio. Súbelo con los demás archivos.");
    const yml = await x.text();
    const ya = await GH.leer(".github/workflows/avisos.yml");
    if (ya !== yml) await GH.commit([{ ruta: ".github/workflows/avisos.yml", texto: yml }], "Instalar los avisos al teléfono");
  }
  async function prueba() {
    for (let i = 0; i < 4; i++) {
      try { await GH.api("actions/workflows/avisos.yml/dispatches", { method: "POST", body: { ref: GH.rama(), inputs: { prueba: "true" } } }); return; }
      catch (e) { if (i === 3) throw new Error("No pude mandar la prueba: " + e.message); await new Promise(r => setTimeout(r, 4000)); }
    }
  }
  async function activar(paso) {
    if (!soporta()) throw new Error(esIOS() ? "En el iPhone los avisos solo funcionan con la app abierta desde el ícono de la pantalla de inicio (Safari → Compartir → Agregar a inicio) y con iOS 16.4 o más nuevo." : "Este navegador no permite avisos. Usa Chrome.");
    if (esIOS() && !instalada()) throw new Error("Abre MISTUDIO desde su ícono en la pantalla de inicio (no desde Safari) y vuelve a tocar Activar.");
    paso("Pidiendo permiso…");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error(esIOS() ? "No diste permiso. Ve a Configuración del iPhone → Notificaciones → MISTUDIO, actívalas y vuelve a intentar." : "No diste permiso de notificaciones. Actívalo en el candado de la barra de direcciones.");
    paso("Preparando las claves…");
    const doc = await leerDoc();
    if (!doc.publica || !doc.privada) {
      const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      doc.publica = b64u(await crypto.subtle.exportKey("raw", k.publicKey));
      doc.privada = (await crypto.subtle.exportKey("jwk", k.privateKey)).d;
      doc.subs = [];
    }
    paso("Registrando este teléfono…");
    const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("sw.js"));
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey && b64u(sub.options.applicationServerKey) !== doc.publica) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(doc.publica) });
    const j = sub.toJSON();
    doc.subs = (doc.subs || []).filter(s => s.endpoint !== j.endpoint).concat([{ endpoint: j.endpoint, keys: j.keys, quien: YO, equipo: nombreEquipo(), fecha: new Date().toISOString() }]);
    await db.collection("redes_config").doc("push").set(doc);
    paso("Guardando en GitHub…");
    await guardarSecretos({ VAPID_PUBLIC: doc.publica, VAPID_PRIVATE: doc.privada, PUSH_SUBS: JSON.stringify(doc.subs.map(s => ({ endpoint: s.endpoint, keys: s.keys }))) });
    await instalarRevisor();
    paso("Mandando un aviso de prueba…");
    await prueba();
    return doc.subs.length;
  }
  async function quitar(endpoint) {
    const doc = await leerDoc();
    doc.subs = (doc.subs || []).filter(s => s.endpoint !== endpoint);
    await db.collection("redes_config").doc("push").set(doc);
    await guardarSecretos({ PUSH_SUBS: JSON.stringify(doc.subs.map(s => ({ endpoint: s.endpoint, keys: s.keys }))) });
    const mia = await miSuscripcion(); if (mia && mia.endpoint === endpoint) await mia.unsubscribe();
    return doc.subs.length;
  }
  return { activar, quitar, prueba, leerDoc, miSuscripcion, soporta, esIOS, instalada, _blake2b: blake2b, _sellar: sellar };
})();

/* ---------- Tarjeta en Ajustes ---------- */
function ajustesAvisosHTML(){
  return `<div class="card" id="av-card"><h2>6 · Avisos en el teléfono</h2>
    <p class="ayuda">Cuando un cliente te escriba o comente, te llega una notificación como la de WhatsApp. Se revisa cada 5 minutos, así que puede tardar de 5 a 15 minutos en llegar. Actívalo en cada teléfono o computadora donde quieras recibirlos.</p>
    <div id="av-estado"><div class="pensando"><i></i>Revisando…</div></div>
    <div id="av-msg"></div></div>`;
}
async function enlazarAjustesAvisos(){
  const z = $("av-estado"); if (!z) return;
  let doc = {}, mia = null;
  try { [doc, mia] = await Promise.all([MiAvisos.leerDoc(), MiAvisos.miSuscripcion()]); } catch (e) {}
  const subs = doc.subs || [], aqui = mia && subs.some(s => s.endpoint === mia.endpoint);
  z.innerHTML = `${aqui ? `<div class="msg ok" style="margin:0 0 10px">Avisos activados en este ${MiAvisos.esIOS() ? "teléfono" : "equipo"} ✓</div>` : ""}
    ${subs.length ? `<p class="ayuda" style="margin:0 0 6px"><b>Reciben avisos:</b></p><ul class="av-lista">${subs.map(s => `<li><span>${esc(s.equipo || "Equipo")} · ${esc((s.quien || "").split("@")[0])}${mia && s.endpoint === mia.endpoint ? " <b>(este)</b>" : ""}</span><button type="button" class="btn mini peligro" data-avq="${esc(s.endpoint)}">Quitar</button></li>`).join("")}</ul>` : ""}
    ${MiAvisos.esIOS() && !MiAvisos.instalada() ? `<div class="msg warn" style="margin:0 0 10px">En el iPhone, abre MISTUDIO desde su <b>ícono en la pantalla de inicio</b> (no desde Safari) para poder activar los avisos.</div>` : ""}
    <div class="acc"><button type="button" class="btn azul" id="av-on">${aqui ? "Volver a activar" : "🔔 Activar avisos aquí"}</button>${subs.length ? `<button type="button" class="btn suave" id="av-prueba">Mandar aviso de prueba</button>` : ""}</div>`;
  const m = $("av-msg");
  $("av-on").addEventListener("click", async () => {
    const b = $("av-on"); b.disabled = true;
    try {
      const n = await MiAvisos.activar(t => { m.innerHTML = `<div class="pensando" style="margin-top:10px"><i></i>${esc(t)}</div>`; });
      m.innerHTML = `<div class="msg ok">Listo ✓ En 1 o 2 minutos te llega un aviso de prueba. ${n > 1 ? `Hay ${n} equipos recibiendo avisos.` : ""}</div>`;
      enlazarAjustesAvisos();
    } catch (e) {
      m.innerHTML = e.message === "SECRETOS" ? `<div class="msg err">Al token de GitHub le falta un permiso. En GitHub: tu foto → Settings → Developer settings → Personal access tokens → Fine-grained tokens → el de MISTUDIO → <b>Edit</b> → Repository permissions → <b>Secrets: Read and write</b> → <b>Update</b>. El token sigue siendo el mismo; vuelve aquí y toca Activar otra vez.</div>` : `<div class="msg err">${esc(e.message)}</div>`;
      b.disabled = false;
    }
  });
  const pr = $("av-prueba"); if (pr) pr.addEventListener("click", async () => { pr.disabled = true; try { await MiAvisos.prueba(); toast("Prueba enviada: llega en 1 o 2 minutos."); } catch (e) { toast(e.message); } pr.disabled = false; });
  document.querySelectorAll("[data-avq]").forEach(b => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await MiAvisos.quitar(b.dataset.avq); toast("Ese equipo ya no recibe avisos."); enlazarAjustesAvisos(); }
    catch (e) { m.innerHTML = e.message === "SECRETOS" ? `<div class="msg err">Al token de GitHub le falta el permiso <b>Secrets: Read and write</b>.</div>` : `<div class="msg err">${esc(e.message)}</div>`; b.disabled = false; }
  }));
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => {
  if (e.data && e.data.ir === "bandeja" && typeof pintar === "function" && YO) { TAB = "bandeja"; ED = null; BJ.abierta = null; history.replaceState(null, "", "#bandeja"); pintar(); refrescarBandeja(true); }
});
