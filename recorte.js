/* MISTUDIO · Recorte del mueble para desenfocar u oscurecer el fondo.
   Parecido a GrabCut: modelos de color (mezclas gaussianas) del mueble y del fondo,
   varias vueltas de clasificación con suavizado, y limpieza de la máscara.
   Entrada: imagen + caja (x0,y0,x1,y1 en 0..1) y, si hay, contorno aproximado de la IA. */
(function () {
  const K = 5;
  function kmeans(px, n, k){
    const c = []; for (let i = 0; i < k; i++) { const j = Math.floor((i + .5) * n / k) * 3; c.push([px[j], px[j + 1], px[j + 2]]); }
    const lab = new Uint8Array(n);
    for (let it = 0; it < 6; it++) {
      const s = c.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < n; i++) {
        const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2]; let bj = 0, bd = 1e18;
        for (let j = 0; j < k; j++) { const d = (r - c[j][0]) ** 2 + (g - c[j][1]) ** 2 + (b - c[j][2]) ** 2; if (d < bd) { bd = d; bj = j; } }
        lab[i] = bj; const t = s[bj]; t[0] += r; t[1] += g; t[2] += b; t[3]++;
      }
      for (let j = 0; j < k; j++) if (s[j][3]) c[j] = [s[j][0] / s[j][3], s[j][1] / s[j][3], s[j][2] / s[j][3]];
    }
    return lab;
  }
  /* Ajusta una mezcla de K gaussianas (covarianza completa) a los píxeles */
  function ajustarGMM(px, n, lab){
    const comps = [];
    for (let j = 0; j < K; j++) {
      let w = 0, m = [0, 0, 0];
      for (let i = 0; i < n; i++) if (lab[i] === j) { w++; m[0] += px[i * 3]; m[1] += px[i * 3 + 1]; m[2] += px[i * 3 + 2]; }
      if (w < 8) continue;
      m = m.map(v => v / w);
      const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < n; i++) if (lab[i] === j) {
        const d0 = px[i * 3] - m[0], d1 = px[i * 3 + 1] - m[1], d2 = px[i * 3 + 2] - m[2];
        C[0] += d0 * d0; C[1] += d0 * d1; C[2] += d0 * d2; C[4] += d1 * d1; C[5] += d1 * d2; C[8] += d2 * d2;
      }
      for (const q of [0, 1, 2, 4, 5, 8]) C[q] /= w;
      C[3] = C[1]; C[6] = C[2]; C[7] = C[5]; C[0] += 12; C[4] += 12; C[8] += 12;
      const det = C[0] * (C[4] * C[8] - C[5] * C[7]) - C[1] * (C[3] * C[8] - C[5] * C[6]) + C[2] * (C[3] * C[7] - C[4] * C[6]);
      const inv = [(C[4] * C[8] - C[5] * C[7]) / det, (C[2] * C[7] - C[1] * C[8]) / det, (C[1] * C[5] - C[2] * C[4]) / det,
                   (C[5] * C[6] - C[3] * C[8]) / det, (C[0] * C[8] - C[2] * C[6]) / det, (C[2] * C[3] - C[0] * C[5]) / det,
                   (C[3] * C[7] - C[4] * C[6]) / det, (C[1] * C[6] - C[0] * C[7]) / det, (C[0] * C[4] - C[1] * C[3]) / det];
      comps.push({ w, m, inv, k: Math.log(Math.max(det, 1e-9)) / 2 });
    }
    const tot = comps.reduce((a, c) => a + c.w, 0) || 1;
    comps.forEach(c => c.lw = Math.log(c.w / tot));
    return comps;
  }
  function nlp(c, r, g, b){ // -log p(x) aproximado (mejor componente)
    let best = 1e18;
    for (const q of c) {
      const d0 = r - q.m[0], d1 = g - q.m[1], d2 = b - q.m[2], I = q.inv;
      const e = .5 * (d0 * (I[0] * d0 + I[1] * d1 + I[2] * d2) + d1 * (I[3] * d0 + I[4] * d1 + I[5] * d2) + d2 * (I[6] * d0 + I[7] * d1 + I[8] * d2)) + q.k - q.lw;
      if (e < best) best = e;
    }
    return Math.min(best, 60);
  }
  function caja(src, w, h, r){ // desenfoque de caja separable (Float32)
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { let s = 0; const f = y * w; for (let x = -r; x <= r; x++) s += src[f + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { t[f + x] = s / (2 * r + 1); s += src[f + Math.min(w - 1, x + r + 1)] - src[f + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { o[y * w + x] = s / (2 * r + 1); s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
    return o;
  }
  function dentroPoligono(pts, x, y){
    let d = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  function mayorComponente(m, w, h){
    const lab = new Int32Array(w * h), pila = new Int32Array(w * h); let n = 0, mejor = 0, tam = 0;
    for (let i = 0; i < w * h; i++) if (m[i] && !lab[i]) {
      n++; let p = 0, c = 0; pila[p++] = i; lab[i] = n;
      while (p) { const q = pila[--p]; c++; const x = q % w, y = (q / w) | 0;
        for (const v of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1]) if (v >= 0 && m[v] && !lab[v]) { lab[v] = n; pila[p++] = v; } }
      if (c > tam) { tam = c; mejor = n; }
    }
    const o = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) o[i] = lab[i] === mejor ? 1 : 0; return o;
  }
  function rellenarHuecos(m, w, h){ // lo que no toca el borde y no es mueble, es hueco
    const f = new Uint8Array(w * h), pila = [];
    const em = i => { if (!m[i] && !f[i]) { f[i] = 1; pila.push(i); } };
    for (let x = 0; x < w; x++) { em(x); em((h - 1) * w + x); } for (let y = 0; y < h; y++) { em(y * w); em(y * w + w - 1); }
    while (pila.length) { const q = pila.pop(), x = q % w, y = (q / w) | 0; if (x > 0) em(q - 1); if (x < w - 1) em(q + 1); if (y > 0) em(q - w); if (y < h - 1) em(q + w); }
    const o = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) o[i] = f[i] ? 0 : 1; return o;
  }
  /* img: imagen o canvas · box: [x0,y0,x1,y1] en 0..1 · poli: [[x,y],...] en 0..1 (opcional)
     Devuelve un canvas del tamaño de la imagen con la máscara en el canal alfa (blanco = mueble). */
  function recortar(img, box, poli){
    const IW = img.naturalWidth || img.width, IH = img.naturalHeight || img.height;
    const w = Math.min(520, IW), h = Math.round(IH * w / IW), n = w * h;
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, px = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { px[i * 3] = d[i * 4]; px[i * 3 + 1] = d[i * 4 + 1]; px[i * 3 + 2] = d[i * 4 + 2]; }
    const bx0 = Math.max(0, Math.floor(box[0] * w)), by0 = Math.max(0, Math.floor(box[1] * h)), bx1 = Math.min(w, Math.ceil(box[2] * w)), by1 = Math.min(h, Math.ceil(box[3] * h));
    /* 0 = fondo seguro, 1 = puede ser mueble */
    const zona = new Uint8Array(n), m = new Uint8Array(n);
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) zona[y * w + x] = 1;
    if (poli && poli.length > 2) {
      for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) m[y * w + x] = dentroPoligono(poli, (x + .5) / w, (y + .5) / h) ? 1 : 0;
    } else for (let i = 0; i < n; i++) m[i] = zona[i];
    for (let vuelta = 0; vuelta < 6; vuelta++) {
      const fgP = [], bgP = [];
      const sub = Math.max(1, Math.floor(n / 60000));
      for (let i = 0; i < n; i += sub) (m[i] ? fgP : bgP).push(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]);
      if (fgP.length < 300 || bgP.length < 300) break;
      const fa = new Float32Array(fgP), ba = new Float32Array(bgP);
      const F = ajustarGMM(fa, fa.length / 3, kmeans(fa, fa.length / 3, K)), B = ajustarGMM(ba, ba.length / 3, kmeans(ba, ba.length / 3, K));
      const D = new Float32Array(n);
      for (let i = 0; i < n; i++) D[i] = zona[i] ? nlp(B, px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) - nlp(F, px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) : -30;
      /* El contorno de la IA empuja hacia adentro/afuera */
      if (poli && poli.length > 2) for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) D[y * w + x] += m[y * w + x] && vuelta < 2 ? 2 : 0;
      const S = caja(D, w, h, Math.max(2, Math.round(w / 140)));
      for (let i = 0; i < n; i++) m[i] = zona[i] && S[i] > 0 ? 1 : 0;
    }
    let mm = rellenarHuecos(mayorComponente(m, w, h), w, h);
    /* Cerrar pequeñas muescas del borde */
    const cerr = caja(Float32Array.from(mm), w, h, 2); for (let i = 0; i < n; i++) mm[i] = cerr[i] > .5 ? 1 : 0;
    /* Máscara a tamaño real con borde suave */
    const mc = document.createElement("canvas"); mc.width = w; mc.height = h; const mg = mc.getContext("2d"); const md = mg.createImageData(w, h);
    for (let i = 0; i < n; i++) { md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255; md.data[i * 4 + 3] = mm[i] ? 255 : 0; }
    mg.putImageData(md, 0, 0);
    const out = document.createElement("canvas"); out.width = IW; out.height = IH; const og = out.getContext("2d");
    og.filter = `blur(${Math.max(1.5, IW / 500)}px)`; og.drawImage(mc, 0, 0, IW, IH); og.filter = "none";
    out.area = mm.reduce((a, v) => a + v, 0) / n;
    return out;
  }
  /* Fondo sin "halo": se desenfoca solo el fondo (sin el mueble) y se rellena el hueco con los colores vecinos */
  function fondoSinMueble(img, mascara, r, W, H){
    const s = Math.max(1, Math.round(Math.max(W, H) / 900)); // se trabaja a menor tamaño: más rápido y igual de borroso
    const w = Math.round(W / s), h = Math.round(H / s);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h); g.globalCompositeOperation = "destination-out"; g.drawImage(mascara, 0, 0, w, h); g.globalCompositeOperation = "source-over";
    const b = document.createElement("canvas"); b.width = w; b.height = h; const bg = b.getContext("2d", { willReadFrequently: true });
    let rad = Math.max(2, r / s);
    bg.filter = `blur(${rad}px)`; bg.drawImage(c, 0, 0); bg.filter = "none";
    /* Rellenar el hueco del mueble con desenfoques cada vez más grandes */
    for (let i = 0; i < 4; i++) {
      rad *= 2.2; const t = document.createElement("canvas"); t.width = w; t.height = h; const tg = t.getContext("2d");
      tg.filter = `blur(${rad}px)`; tg.drawImage(b, 0, 0); tg.filter = "none";
      bg.globalCompositeOperation = "destination-over"; bg.drawImage(t, 0, 0); bg.globalCompositeOperation = "source-over";
    }
    const d = bg.getImageData(0, 0, w, h); for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255; bg.putImageData(d, 0, 0);
    return b;
  }
  /* Aplica el fondo: modo "desenfoque" | "oscuro" | "estudio"; fuerza 0..1 */
  function componer(img, mascara, modo, fuerza){
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const out = document.createElement("canvas"); out.width = W; out.height = H; const g = out.getContext("2d");
    const r = W * (0.003 + 0.011 * fuerza);
    if (modo === "estudio") {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#f3f3f5"); gr.addColorStop(1, "#d4d5da"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const so = document.createElement("canvas"); so.width = W; so.height = H; const sg = so.getContext("2d");
      sg.drawImage(mascara, 0, 0); sg.globalCompositeOperation = "source-in"; sg.fillStyle = "#000"; sg.fillRect(0, 0, W, H);
      g.save(); g.filter = `blur(${W * .018}px)`; g.globalAlpha = .35 + .25 * fuerza; g.drawImage(so, 0, H * .018); g.restore();
    } else {
      const f = fondoSinMueble(img, mascara, r, W, H);
      g.filter = modo === "oscuro" ? `brightness(${.85 - .5 * fuerza})` : "none"; g.drawImage(f, 0, 0, W, H); g.filter = "none";
    }
    const fr = document.createElement("canvas"); fr.width = W; fr.height = H; const fg = fr.getContext("2d");
    fg.drawImage(img, 0, 0, W, H); fg.globalCompositeOperation = "destination-in"; fg.drawImage(mascara, 0, 0);
    g.drawImage(fr, 0, 0);
    return out;
  }
  /* Nitidez (máscara de enfoque) */
  function enfocar(img, cantidad){
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
    if (!cantidad) return c;
    const b = document.createElement("canvas"); b.width = W; b.height = H; const bg = b.getContext("2d", { willReadFrequently: true });
    bg.filter = `blur(${Math.max(1, W / 1400)}px)`; bg.drawImage(img, 0, 0); bg.filter = "none";
    const a = g.getImageData(0, 0, W, H), z = bg.getImageData(0, 0, W, H), k = cantidad / 40;
    for (let i = 0; i < a.data.length; i += 4) for (let j = 0; j < 3; j++) { const v = a.data[i + j] + k * (a.data[i + j] - z.data[i + j]); a.data[i + j] = v < 0 ? 0 : v > 255 ? 255 : v; }
    g.putImageData(a, 0, 0); return c;
  }
  window.MiRecorte = { recortar, componer, enfocar };
})();
