/* Muebles Ideal · IA con Gemini (Google). Lo usan Despiece IA (panel) y MISTUDIO.
   Recibe el contenido al estilo de antes: [{type:"text", text}, {type:"image", source:{data, media_type}}]
   y devuelve el texto de la respuesta. La clave se guarda en Firestore: ia/clave { clave, modelo, proveedor:"gemini" }. */
(function () {
  var MODELO_DEF = "gemini-3.6-flash";
  var RESPALDO = ["gemini-flash-latest", "gemini-3.5-flash"];
  function partes(content) {
    if (typeof content === "string") return [{ text: content }];
    return content.map(function (c) {
      if (c.type === "image") return { inline_data: { mime_type: (c.source && c.source.media_type) || "image/jpeg", data: c.source.data } };
      return { text: c.text || "" };
    });
  }
  function error(status, j, modelo) {
    var m = (j && j.error && j.error.message) || "";
    if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(m)) return "La clave de Gemini no es válida. Revísala en los ajustes de la IA.";
    if (status === 403) return /location|region|country/i.test(m) ? "Google no permite usar Gemini desde esta ubicación." : "La clave de Gemini no tiene permiso. Crea otra en aistudio.google.com.";
    if (status === 404) return "El modelo «" + modelo + "» no existe. Cámbialo en los ajustes de la IA.";
    if (status === 429) return /quota|billing/i.test(m) ? "Se acabó el uso gratis de Gemini por hoy. Vuelve a intentarlo mañana o activa la facturación en aistudio.google.com." : "La IA está ocupada. Espera un minuto e intenta de nuevo.";
    if (status >= 500) return "Google está ocupado. Espera un minuto e intenta de nuevo.";
    return m || "La IA no respondió (" + status + ").";
  }
  async function una(clave, modelo, content, max, json) {
    var cfg = { maxOutputTokens: Math.max(256, max || 2000) };
    if (json) cfg.responseMimeType = "application/json";
    var r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(modelo) + ":generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": clave },
      body: JSON.stringify({ contents: [{ role: "user", parts: partes(content) }], generationConfig: cfg })
    });
    var j = await r.json().catch(function () { return {}; });
    return { r: r, j: j };
  }
  /* Devuelve { texto, cortado } */
  async function pedir(clave, modelo, content, max, json) {
    if (!clave) throw new Error("La IA no está conectada.");
    var lista = [modelo || MODELO_DEF].concat(RESPALDO.filter(function (m) { return m !== modelo; }));
    var x, usado;
    for (var i = 0; i < lista.length; i++) {
      usado = lista[i];
      try { x = await una(clave, usado, content, max, json); }
      catch (e) { throw new Error("No hay conexión. Revisa tu internet."); }
      if (x.r.status !== 404) break;
    }
    if (!x.r.ok) throw new Error(error(x.r.status, x.j, usado));
    var c = (x.j.candidates || [])[0];
    if (!c) throw new Error(x.j.promptFeedback && x.j.promptFeedback.blockReason ? "Google bloqueó esta petición. Prueba con otra foto o texto." : "La IA no devolvió respuesta.");
    var texto = ((c.content && c.content.parts) || []).filter(function (p) { return p.text && !p.thought; }).map(function (p) { return p.text; }).join("");
    return { texto: texto, cortado: c.finishReason === "MAX_TOKENS" };
  }
  /* Pide JSON y lo devuelve ya leído */
  async function json(clave, modelo, content, max) {
    var r = await pedir(clave, modelo, content, max, true);
    var t = r.texto, a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b < a) throw new Error(r.cortado ? "La respuesta quedó muy larga y se cortó. Intenta de nuevo." : "La IA no devolvió un resultado legible. Intenta de nuevo.");
    try { return JSON.parse(t.slice(a, b + 1)); }
    catch (e) { throw new Error(r.cortado ? "La respuesta quedó muy larga y se cortó. Intenta de nuevo o simplifica." : "La IA devolvió un resultado incompleto. Intenta de nuevo."); }
  }
  async function probar(clave, modelo) { await pedir(clave, modelo, "Responde solo: ok", 50, false); }
  /* Lee la clave guardada; ignora una clave vieja de otro proveedor */
  function deDoc(d) { return d && d.clave && (d.proveedor === "gemini" || /^AIza/.test(d.clave)) ? { clave: d.clave, modelo: /^gemini/.test(d.modelo || "") ? d.modelo : MODELO_DEF } : null; }
  window.MiIA = { pedir: pedir, json: json, probar: probar, deDoc: deDoc, MODELO_DEF: MODELO_DEF };
})();
