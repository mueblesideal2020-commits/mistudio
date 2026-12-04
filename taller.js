/* Muebles Ideal · Subir fotos y videos del taller para las redes.
   Lo usan el portal de empleados (personal.html) y Redes (redes.html).
   Las fotos se comprimen; los videos se guardan en trozos en Firestore (redes_aportes/{id}/partes). */
(function () {
  var TROZO = 700000;          // caracteres base64 por documento (< 1 MB)
  var MAX_VIDEO = 60e6;        // 60 MB por video
  var MAX_ARCHIVOS = 10;

  function leerB64(blob) {
    return new Promise(function (ok, mal) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(",")[1]); }; r.onerror = mal; r.readAsDataURL(blob); });
  }
  function cargarImg(src) {
    return new Promise(function (ok, mal) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { mal(new Error("No pude abrir una de las fotos.")); }; i.src = src; });
  }
  function aJpeg(fuente, w, h, max, q) {
    var k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d").drawImage(fuente, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", q);
  }
  async function foto(f) {
    var url = URL.createObjectURL(f);
    try {
      var im = await cargarImg(url);
      var grande = aJpeg(im, im.naturalWidth, im.naturalHeight, 1600, .86);
      return { tipo: "img", mime: "image/jpeg", b64: grande.split(",")[1], mini: aJpeg(im, im.naturalWidth, im.naturalHeight, 220, .7) };
    } finally { URL.revokeObjectURL(url); }
  }
  async function video(f) {
    if (f.size > MAX_VIDEO) throw new Error("El video «" + (f.name || "") + "» pesa " + Math.round(f.size / 1e6) + " MB. El máximo es 60 MB: graba clips más cortos (10 a 30 segundos).");
    var url = URL.createObjectURL(f), mini = "", dur = 0;
    try {
      var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
      await new Promise(function (ok) { v.onloadeddata = ok; v.onerror = ok; setTimeout(ok, 4000); v.load(); });
      dur = isFinite(v.duration) ? v.duration : 0;
      try { v.currentTime = Math.min(.5, dur / 2 || 0); } catch (e) {}
      await new Promise(function (ok) { v.onseeked = ok; setTimeout(ok, 2500); });
      if (v.videoWidth) mini = aJpeg(v, v.videoWidth, v.videoHeight, 220, .7);
    } catch (e) {} finally { URL.revokeObjectURL(url); }
    return { tipo: "vid", mime: f.type || "video/mp4", b64: await leerB64(f), mini: mini, dur: Math.round(dur * 10) / 10 };
  }
  /* quien: { correo, nombre, empId, producto, etapa, nota } · prog(fracción, texto) */
  async function subir(db, FV, quien, archivos, prog) {
    prog = prog || function () {};
    archivos = [].slice.call(archivos || []).slice(0, MAX_ARCHIVOS);
    if (!archivos.length) throw new Error("Elige al menos una foto o un video.");
    var items = [];
    for (var i = 0; i < archivos.length; i++) {
      var f = archivos[i], esVid = /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name || "");
      prog(i / archivos.length * .15, "Preparando " + (i + 1) + " de " + archivos.length + "…");
      items.push(esVid ? await video(f) : await foto(f));
    }
    var ref = db.collection("redes_aportes").doc();
    var meta = items.map(function (it) { return { tipo: it.tipo, mime: it.mime, mini: it.mini, dur: it.dur || 0, partes: Math.max(1, Math.ceil(it.b64.length / TROZO)) }; });
    await ref.set({ correo: quien.correo, nombre: quien.nombre || "", empId: quien.empId || "", producto: quien.producto || "", etapa: quien.etapa || "", nota: quien.nota || "", items: meta, estado: "subiendo", fecha: FV.serverTimestamp() });
    var total = meta.reduce(function (a, m) { return a + m.partes; }, 0), hechos = 0;
    for (var a = 0; a < items.length; a++) {
      for (var j = 0; j < meta[a].partes; j++) {
        await ref.collection("partes").doc(a + "_" + j).set({ d: items[a].b64.slice(j * TROZO, (j + 1) * TROZO) });
        hechos++; prog(.15 + .85 * hechos / total, "Subiendo… " + Math.round(hechos / total * 100) + " %");
      }
    }
    await ref.update({ estado: "nuevo" });
    prog(1, "Listo");
    return ref.id;
  }
  window.MiTaller = { subir: subir, ETAPAS: ["Estructura", "Tapizado", "Terminado", "Entrega", "Otro"] };
})();
