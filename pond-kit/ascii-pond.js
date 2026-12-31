/* Made by tools/build-kit.mjs from extension/ and tools/kit/. Change those, not this file.
   Built on ASCII Koi by pursurer (MIT); see licenses/. */
/*
 * ASCII Koi: a koi pond drawn in character cells.
 *
 * Each koi is a chain of spine nodes that trails its head, plus a travelling
 * body wave. Every character cell is sampled against the nearest point on the
 * spine (with sub-samples for soft edges), classified as body, fin, eye or
 * barbel, coloured by the fish's markings, and shaded by a light from the
 * upper left: light skin gets sparse glyphs, shadowed skin dense ones. Koi cast
 * a shadow on the pond floor and leave a short wake.
 *
 * Left click: a ripple with a crown of drops (or the animal's own effect, see
 * creatures.js). The koi scatter; a moment later the curious ones swim back to look.
 * Right click (or a long press): a handful of fish food. The pellets land with
 * small rings and float; the hungry koi rise and race over to eat them.
 *
 * The simulation only moves forward in fixed steps from time, so the same
 * events give the same pond. A page runs it live (start); a film seeks it to
 * any time (seek) and gets the same frame every time.
 *
 * Technique informed by stackedlol/ascii-sharks (MIT) and daoho.dev; the code
 * is written for this project. MIT licence.
 *
 * Modified for this extension: the pond can hold other animals too. Each one is
 * described in creatures.js; the parts marked "creatures" below move them and
 * draw them with the same cells, light, shadows and clock tint as the koi.
 */
(function (global) {
  "use strict";

  /* ── small maths ── */
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const lerp = (a, b, e) => a + (b - a) * e;
  const h2 = (a, b) => { let x = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = sstep(0, 1, x - xi), v = sstep(0, 1, y - yi);
    const a = h2(xi + seed * 131, yi), b = h2(xi + 1 + seed * 131, yi), c = h2(xi + seed * 131, yi + 1), d = h2(xi + 1 + seed * 131, yi + 1);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  const rgb = hex => { const m = String(hex).trim().match(/^#?([0-9a-f]{6})$/i); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mixC = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const pack = c => (clamp(c[0] | 0, 0, 255) << 16) | (clamp(c[1] | 0, 0, 255) << 8) | clamp(c[2] | 0, 0, 255);
  const css = n => `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`;
  const MONO = `"Geist Mono", ui-monospace, Menlo, monospace`;

  /* Deterministic randomness, so the pond looks the same on every load. */
  function seeded(str) {
    let h = 2166136261;
    for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  }

  /* ── koi body, as fractions of length: s runs from snout (0) to tail tip (1) ── */
  const BODY_END = 0.76;
  const halfW = s => s < 0.1 ? 0.118 * Math.pow(Math.sin(s / 0.1 * Math.PI / 2), 0.6)
    : s < 0.3 ? 0.118 + 0.02 * sstep(0.1, 0.3, s)
    : 0.03 + 0.108 * (1 - sstep(0.3, BODY_END, s));
  const tailW = s => 0.028 + 0.165 * Math.pow(sstep(0.72, 1, s), 0.85);
  const hit = { kind: 0, across: 0, rs: 1, ra: 0 };
  /* fin: an ellipse leaning back (by the angle whose cosine and sine are ca, sa) from a root on the body's edge, ra out from the spine */
  function fin(s, a, rootS, ra, ca, sa, reach, width) {
    const ds = s - rootS, da = a - ra;
    const along = ds * ca + da * sa - reach, perp = -ds * sa + da * ca;
    if ((along / reach) ** 2 + (perp / width) ** 2 > 1) return false;
    hit.kind = 2; hit.rs = ds; hit.ra = da;
    return true;
  }
  /* where the two fins are rooted, and the lean of the second; the first leans by the koi's flare (see finLean) */
  const ROOT1 = halfW(0.2) * 0.85, ROOT2 = halfW(0.47) * 0.85, COS2 = Math.cos(0.75), SIN2 = Math.sin(0.75);
  const finLean = flare => 0.9 + 0.45 * (flare - 1);
  /* 1 body, 2 fin, 3 eye, 4 ridge, 5 barbel; ca, sa: the cosine and sine of finLean(flare) */
  function classify(s, a, past, flare, ca, sa, ahead, lateral) {
    hit.kind = 0; hit.across = 1; hit.rs = 1; hit.ra = 0;
    if (ahead > 0) {
      if (ahead < 0.05 && Math.abs(lateral - (0.042 + ahead * 0.75)) < 0.015) { hit.kind = 5; return true; }
      return false;
    }
    const w = halfW(s);
    if (s <= BODY_END && a <= w) {
      hit.across = a / w;
      hit.kind = s > 0.056 && s < 0.084 && hit.across > 0.5 && hit.across < 0.78 ? 3 : s > 0.3 && s < 0.6 && hit.across < 0.13 ? 4 : 1;
      return true;
    }
    if (s > 0.7 && past <= 0) {
      const tw = tailW(s) * flare;
      if (a <= tw && s <= 0.88 + 0.12 * (a / tw)) { hit.kind = 2; hit.rs = 1; hit.ra = (a / tw) * 0.8; return true; }
    }
    return fin(s, a, 0.2, ROOT1, ca, sa, 0.07 * flare, 0.038) || fin(s, a, 0.47, ROOT2, COS2, SIN2, 0.038, 0.019);
  }

  /* ── markings: kohaku (red saddles), sanke (plus black spots), tancho (red crown) ── */
  function markings(variety, seed) {
    const r = j => h2(seed, j);
    if (variety === "tancho") return { red: [{ s: 0.1, v: 0, rs: 0.052, rv: 0.06 }], black: [] };
    const red = [];
    if (r(1) < 0.85) red.push({ s: 0.09, v: (r(2) - 0.5) * 0.03, rs: 0.05 + r(3) * 0.03, rv: 0.1 });
    /* Saddles of uneven length step from side to side, with white between them and on the flanks, so no koi reads as one solid colour or as stripes. */
    const n = r(4) < 0.25 ? 3 : 2, GAP = 0.05, w = [];
    for (let j = 0; j < n; j++) w.push(0.5 + r(30 + j));
    const unit = (0.45 - GAP * (n - 1)) / w.reduce((a, b) => a + b);
    let at = 0.23;
    for (let j = 0; j < n; j++) {
      const rs = unit * w[j] / 2;
      red.push({ s: at + rs, v: (j % 2 ? 1 : -1) * (0.022 + r(20 + j) * 0.018), rs: rs * 0.95, rv: 0.065 + rs * 0.3 + r(40 + j) * 0.02 });
      at += rs * 2 + GAP;
    }
    const black = [];
    if (variety === "sanke") for (let j = 0; j < 4 + Math.floor(r(50) * 3); j++) black.push({ s: 0.25 + r(60 + j) * 0.42, v: (r(70 + j) - 0.5) * 0.15, rs: 0.021, rv: 0.025 });
    return { red, black };
  }
  const inPatch = (m, s, vn, wob) => ((s - m.s) / m.rs) ** 2 + ((vn - m.v) / m.rv) ** 2 < 1 + wob;
  function skin(f, s, vn, across) {
    if (across > 0.9 || s > 0.74) return 0;
    const wob = (noise(s * 13 + f.seed, vn * 28, f.seed) - 0.5) * 0.65;
    for (const m of f.marks.black) if (inPatch(m, s, vn, wob)) return 2;
    for (const m of f.marks.red) if (inPatch(m, s, vn, wob)) return 1;
    return 0;
  }

  /*
   * Fourteen koi, each in one of four colour schemes taken in turn: orange,
   * vermilion, gold and sakura. All patterned: kohaku and sanke, with one tancho.
   */
  const VARIETY = ["kohaku", "sanke", "kohaku", "sanke", "kohaku", "sanke", "kohaku", "sanke", "kohaku", "tancho", "sanke", "kohaku", "sanke", "kohaku"];
  const COLOURS = ["course", "vermilion", "gold", "sakura"];
  /* the most one joint of a koi turns from the one in front of it, in radians */
  const BEND = 0.42;
  /* More koi in a bigger pond, by width or by area, up to `most` (opts.most; fourteen unless a host asks for more). */
  const room = (w, h, most) => clamp(Math.max(w / 210, w * h / 85000), 3, most);
  /* the i-th koi's variety: the fourteen above, then kohaku and sanke in turn (still one tancho) */
  const varietyOf = i => i < VARIETY.length ? VARIETY[i] : (i % 2 ? "sanke" : "kohaku");

  /* How long the rings of a touch last, and those of a drop. */
  const RING_LIFE = 2.6, DROP_LIFE = 1.2;
  /* Fish food: how long a pellet floats before it sinks out of sight, and how long it takes to sink. */
  const FLOAT = 16, SINKING = 2.5;
  const STEP = 1 / 60;

  /*
   * The graphics card as the brush. The pond still decides every cell itself,
   * exactly as before: its tile, its glyph, their colours, the shadow on it,
   * the water's own mark. What changes is who lays the paint. A frame was some
   * five thousand canvas calls; here the cell arrays go up as small textures
   * and one shader pass colours every pixel. It finds the pixel's cell (the
   * edges come from the same sums, snapped to whole device pixels), lays down
   * water, shadow and tile, and takes the glyph's coverage from an atlas that
   * a 2D canvas drew, at the size, the sub-pixel place and the weight it would
   * have drawn it with on the pond. The picture is then copied into the pond's
   * own canvas, which stays an ordinary 2D canvas for the food and
   * anyone who reads it.
   *
   * Painter(host) returns null where there is no WebGL 2 or the canvas is a
   * stand-in; fit() returns false at a zoom whose cells never repeat on the
   * pixel grid; paint() returns null once the context is lost. In each case
   * the pond paints the cells itself, as it always did.
   */
  const GLYPHS = Array.from({ length: 94 }, (_, j) => 33 + j).concat(183, 176, 127);
  /* one character of the grid; the spare code 127 is an animal's eye, a dot drawn by hand as fonts do not agree on one */
  const BEAD = 127;
  function letter(c, code, x, y, cw) {
    if (code !== BEAD) return c.fillText(String.fromCharCode(code), x, y);
    c.beginPath(); c.arc(x, y, cw * 0.27, 0, 6.2832); c.fill();
  }
  /*
   * A browser draws a glyph heavier or lighter by the colour of the ink (white
   * text comes out bolder than black), in a few steps. Which step a colour gets
   * differs from one system to the next, so ask the browser: draw one glyph in
   * each of 512 inks (three bits a channel, as fine as it tells them apart) and
   * group the inks whose glyph comes out the same. Returns { of, inks }: the
   * weight each of the 512 gets, and one ink of each weight.
   */
  let WEIGHTS = null;
  function weights() {
    if (WEIGHTS) return WEIGHTS;
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const x = c.getContext("2d", { willReadFrequently: true }), of = new Uint8Array(512), seen = new Map(), inks = [];
    x.font = `600 16px ${MONO}`; x.textAlign = "center"; x.textBaseline = "middle";
    for (let j = 0; j < 512; j++) {
      const ink = `rgb(${(j & 7) * 32 + 16},${((j >> 3) & 7) * 32 + 16},${(j >> 6) * 32 + 16})`;
      x.clearRect(0, 0, 24, 24); x.fillStyle = ink; x.fillText("@", 12, 12);
      const d = x.getImageData(0, 0, 24, 24).data;
      let h = 0;
      for (let i = 3; i < d.length; i += 4) h = (h * 31 + d[i]) | 0;
      if (!seen.has(h)) { seen.set(h, inks.length); inks.push(ink); }
      of[j] = seen.get(h);
    }
    return WEIGHTS = { of, inks };
  }
  const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;
  const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
uniform vec2 size, cell;
uniform ivec2 grid, phase, slot;
uniform vec3 water, shadow, speck;
uniform sampler2D colEdge, rowEdge, tile, tileA, ink, inkA, shade, markA, atlas;
uniform usampler2D inkCode, markCode, weight;
out vec4 o;
/* the cell a pixel is in: a first guess from the pitch, put right by the snapped edges */
int find(sampler2D edges, float p, float pitch, int n, out vec4 e) {
  int j = clamp(int(floor((p + 0.5) / pitch)), 0, n - 1);
  e = texelFetch(edges, ivec2(j, 0), 0);
  if (p < e.x && j > 0) e = texelFetch(edges, ivec2(--j, 0), 0);
  else if (p >= e.y && j < n - 1) e = texelFetch(edges, ivec2(++j, 0), 0);
  return j;
}
void main() {
  float x = floor(gl_FragCoord.x), y = floor(size.y - gl_FragCoord.y);
  vec4 ex, ey;
  int c = find(colEdge, x, cell.x, grid.x, ex), r = find(rowEdge, y, cell.y, grid.y, ey);
  ivec2 at = ivec2(c, r);
  vec3 col = water;
  float s = texelFetch(shade, at, 0).r, t = texelFetch(tileA, at, 0).r, g = texelFetch(inkA, at, 0).r;
  if (s > 0.0) col = mix(col, shadow, min(s, 1.0));
  if (t > 0.0 && x >= ex.z && x < ex.w && y >= ey.z && y < ey.w) col = mix(col, texelFetch(tile, at, 0).bgr, min(t, 1.0));
  uint code = 32u; vec3 paint = speck; float a = 0.0;
  if (g > 0.0) { code = texelFetch(inkCode, at, 0).r; paint = texelFetch(ink, at, 0).bgr; a = g; }
  else if (!(t > 0.0)) { a = texelFetch(markA, at, 0).r; code = texelFetch(markCode, at, 0).r; }
  if (a > 0.0 && code != 32u) {
    int k = code < 127u ? int(code) - 32 : code == 183u ? 95 : code == 176u ? 96 : code == 127u ? 97 : 0;
    ivec2 in_ = ivec2(int(x - floor(float(c) * cell.x)), int(y - floor(float(r) * cell.y)));
    ivec3 q = ivec3(paint * 255.0 + 0.5) >> 5;
    int ph = int(texelFetch(weight, ivec2(q.r + q.g * 8 + q.b * 64, 0), 0).r) * phase.x * phase.y + c % phase.x + (r % phase.y) * phase.x;
    col = mix(col, paint, texelFetch(atlas, ivec2(k * slot.x + in_.x, ph * slot.y + in_.y), 0).a * min(a, 1.0));
  }
  o = vec4(col, 1.0);
}`;
  function Painter(host) {
    if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined" || !(host instanceof HTMLCanvasElement)) return null;
    const cv = document.createElement("canvas");
    const gl = cv.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return null;
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const U = name => gl.getUniformLocation(prog, name);
    /* the kinds of texture: [internal format, format, type]. Each texture keeps its own unit, bound once. */
    const KIND = {
      rgb: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], one: [gl.R32F, gl.RED, gl.FLOAT],
      code: [gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT], four: [gl.RGBA32F, gl.RGBA, gl.FLOAT], byte: [gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE]
    };
    const CELLS = [["tile", "rgb"], ["tileA", "one"], ["ink", "rgb"], ["inkA", "one"], ["inkCode", "code"], ["shade", "one"], ["markA", "one"], ["markCode", "code"]];
    const UNITS = [...CELLS.map(c => c[0]), "colEdge", "rowEdge", "atlas", "weight"];
    UNITS.forEach((name, j) => gl.uniform1i(U(name), j));
    const made = [];
    const texture = (unit, w, h, kind) => {
      if (made[unit]) gl.deleteTexture(made[unit]);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, made[unit] = gl.createTexture());
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      if (kind) gl.texStorage2D(gl.TEXTURE_2D, 1, KIND[kind][0], w, h);
    };
    const fill = (unit, w, h, kind, data) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, KIND[kind][1], KIND[kind][2], data); };
    const W = weights();
    texture(11, 512, 1, "byte"); fill(11, 512, 1, "byte", W.of);
    let ok = false, stale = true, G = null;
    /* a web font that arrives later changes the glyphs: draw the atlas again */
    const freshen = () => { stale = true; };
    document.fonts?.addEventListener?.("loadingdone", freshen);
    const free = () => { document.fonts?.removeEventListener?.("loadingdone", freshen); gl.getExtension("WEBGL_lose_context")?.loseContext(); };

    /* how many cells until the grid falls on the same fraction of a pixel again (1 at a whole zoom), or 0 if not within eight */
    const period = v => { for (let n = 1; n <= 8; n++) if (Math.abs(n * v - Math.round(n * v)) < 1e-6) return n; return 0; };
    /* for each column or row, in device pixels: where the cell starts and ends, then where its tile does */
    const edges = (n, step, gap, dpr) => {
      const e = new Float32Array(n * 4);
      for (let j = 0; j < n; j++) e.set([Math.round(j * step * dpr), Math.round((j * step + step) * dpr), Math.round((j * step + gap) * dpr), Math.round((j * step + step - gap) * dpr)], j * 4);
      return e;
    };
    /* g: { cols, rows, cw, ch, dpr, gap, font }, with the host canvas already at its size */
    function fit(g) {
      const px = period(g.cw * g.dpr), py = period(g.ch * g.dpr), most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const sw = Math.ceil(g.cw * g.dpr) + 1, sh = Math.ceil(g.ch * g.dpr) + 1, n = GLYPHS.length + 1;
      ok = false;
      if (gl.isContextLost() || !px || !py || !host.width || !host.height || Math.max(host.width, host.height, n * sw, W.inks.length * px * py * sh, g.cols, g.rows) > most) return false;
      cv.width = host.width; cv.height = host.height;
      if (gl.drawingBufferWidth !== cv.width || gl.drawingBufferHeight !== cv.height) return false;
      gl.viewport(0, 0, cv.width, cv.height);
      /* the glyphs only change with their size or their place on the pixel grid, not with the window */
      if (!G || G.cw !== g.cw || G.ch !== g.ch || G.dpr !== g.dpr || G.font !== g.font) stale = true;
      G = { ...g, px, py, sw, sh, n };
      CELLS.forEach(([, kind], j) => texture(j, g.cols, g.rows, kind));
      texture(8, g.cols, 1, "four"); fill(8, g.cols, 1, "four", edges(g.cols, g.cw, g.gap, g.dpr));
      texture(9, g.rows, 1, "four"); fill(9, g.rows, 1, "four", edges(g.rows, g.ch, g.gap, g.dpr));
      gl.uniform2f(U("size"), cv.width, cv.height);
      gl.uniform2f(U("cell"), g.cw * g.dpr, g.ch * g.dpr);
      gl.uniform2i(U("grid"), g.cols, g.rows);
      gl.uniform2i(U("phase"), px, py);
      gl.uniform2i(U("slot"), sw, sh);
      return ok = true;
    }
    /* Every glyph once for each weight and each place a cell can fall on the pixel grid, drawn by the 2D canvas just as the pond would draw it there. */
    function drawAtlas() {
      const { cw, ch, dpr, px, py, sw, sh, n } = G, a = document.createElement("canvas");
      a.width = n * sw; a.height = W.inks.length * px * py * sh;
      const c = a.getContext("2d"), frac = v => v - Math.floor(v);
      c.font = G.font; c.textAlign = "center"; c.textBaseline = "middle";
      W.inks.forEach((ink, w) => { for (let v = 0; v < py; v++) for (let u = 0; u < px; u++) GLYPHS.forEach((code, j) => {
        const x = (j + 1) * sw, y = ((w * py + v) * px + u) * sh;
        c.fillStyle = ink;
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0); c.beginPath(); c.rect(x, y, sw, sh); c.clip();
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        letter(c, code, (x + frac(u * cw * dpr)) / dpr + cw / 2, (y + frac(v * ch * dpr)) / dpr + ch / 2, cw);
        c.restore();
      }); });
      texture(10);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a);
      stale = false;
    }
    const rgb3 = (name, n) => gl.uniform3f(U(name), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    /* cells: the pond's arrays in the order of CELLS (colours as bytes); water, shadow and speck as packed colours. Returns the canvas holding the picture. */
    function paint(cells, water, shadow, speck) {
      if (!ok || gl.isContextLost()) return null;
      if (stale) drawAtlas();
      CELLS.forEach(([, kind], j) => fill(j, G.cols, G.rows, kind, cells[j]));
      rgb3("water", water); rgb3("shadow", shadow); rgb3("speck", speck);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return cv;
    }
    return { fit, paint, free, get ready() { return ok && !gl.isContextLost(); } };
  }

  /*
   * createPond({ canvas, palette, width?, height?, dpr?, dim?, reduce?, most?, gpu? })
   * palette() returns the colours: { water, ink, accent, koiLight, koiDark, dark }
   * dim() returns the title's box in canvas pixels, or null: the koi fade under it, and the letters take on their colour.
   * gpu: false keeps the graphics card out of it (see Painter); the picture is the same either way.
   */
  function createPond(opts) {
    const canvas = opts.canvas, ctx = canvas.getContext("2d");
    const brush = opts.gpu === false ? null : Painter(canvas);
    const reduce = !!opts.reduce;
    const MOST = Math.max(3, Math.round(opts.most || VARIETY.length));
    const N = 10, RAMP = " .:-=+*#%@", SUB = [0.25, 0.25, 0.75, 0.25, 0.25, 0.75, 0.75, 0.75];
    let vw = 0, vh = 0, dpr = 1, cw = 10, ch = 13, cols = 0, rows = 0, K = 1.85;
    let t = 0, simT = 0, paused = false;
    let P = null;
    let tileRGB, tileA, glyphRGB, glyphA, glyphCode, shade, wake, wakeTmp, tintRGB, tintA;
    /* for the painter: the water's mark on each cell, and the arrays it takes, in its order */
    let markA, markCode, cells, painted = false;
    const touched = [];
    let fish = [];
    /* creatures: which animals share the pond; null is the koi */
    const speciesOf = names => { const m = [].concat(names || []).filter(n => n === "koi" || global.AsciiKoi.species[n]).map(n => global.AsciiKoi.species[n] || null); return m.length ? m : [null]; };
    let mix = speciesOf(opts.animals || opts.animal);
    /* the settings: how many, how big and how fast against the usual, cells and the surroundings against the usual, and the colours and koi patterns left out */
    const set = { amount: 1, size: 1, scene: 1, pace: 1, cell: 1, off: {}, scenery: true, power: "full", ...opts.settings };
    const POOL = 40;
    /* how much work a second it may take: ms between frames when busy and when calm, and the most device pixels per pixel */
    const POWER = { full: [12, 30, 4], balanced: [24, 48, 2], saver: [42, 80, 1.5] };
    const power = () => POWER[set.power] || POWER.full;
    const effects = [], rings = [], drops = [], food = [], bubbles = [];
    /* events for a film: { at, fn } run when the simulation passes them */
    const plan = [];
    let planAt = 0;
    /* Caustics: two drifting noise fields; where they meet, light gathers in a thin moving net, as on a pool floor. */
    const caus = (x, y) => 1 - Math.min(1, Math.abs(noise(x / 46 + t * 0.21, y / 46 - t * 0.13, 7) - noise(x / 39 - t * 0.17, y / 52 + t * 0.19, 11)) * 5.5);

    function makeFish() {
      /* the animals of a mix take turns; j counts within one kind */
      fish = Array.from({ length: POOL }, (_, i) => {
        const j = Math.floor(i / mix.length), sp = mix[i % mix.length];
        if (sp) return newCreature(sp, i, j);
        const variety = varietyOf(j);
        const r = seeded("koi" + i);
        const right = i % 2 === 0, a = right ? (r() - 0.5) * 0.3 : Math.PI + (r() - 0.5) * 0.3;
        const L0 = 128 + r() * 52, seg = L0 / (N - 1);
        const nodes = new Float32Array(N * 2);
        for (let j = 0; j < N; j++) { nodes[j * 2] = -Math.cos(a) * seg * j; nodes[j * 2 + 1] = -Math.sin(a) * seg * j; }
        const seed = i * 97 + 13;
        return {
          sp, j, variety, colour: COLOURS[j % 4], seen: 1, seed, marks: markings(variety, seed), a, nodes, seg, L0,
          cruise: 24 + r() * 12, nx: (i * 0.38 + 0.15) % 1, ny: 0.22 + r() * 0.56, depth: 0.35 + r() * 0.65, phase: r() * 6.28,
          beat: 0.5, turn: 0, flee: 0, fleeA: 0, seekX: 0, seekY: 0, seekFrom: 0, seekUntil: 0,
          /* feeding: how keen, how far it notices food, when it may eat again, how close to the surface */
          appetite: h2(seed, 5), fullUntil: 0, rise: 0, kick: 0, meal: null
        };
      });
      dress();
    }
    const allowed = (name, all) => { const off = set.off[name] || [], on = all.filter(n => !off.includes(n)); return on.length ? on : all; };
    /* gives each animal a colour (and each koi a pattern) from those switched on */
    function dress() {
      for (const f of fish) {
        if (f.sp) { const all = f.sp.kinds.map(k => k[0]), on = allowed(f.sp.name, all); f.scheme = all.indexOf(on[Math.floor(f.j / (f.sp.family || 1)) % on.length]); continue; }
        const on = allowed("koi", COLOURS), patterns = allowed("patterns", ["kohaku", "sanke", "tancho"]), own = varietyOf(f.j);
        f.colour = on[f.j % on.length];
        const variety = patterns.includes(own) ? own : patterns[f.j % patterns.length];
        if (variety !== f.variety) { f.variety = variety; f.marks = markings(variety, f.seed); }
      }
    }

    /* K is the scale of the animals, KS that of their surroundings */
    let KS = 1;
    const scale = () => { const usual = 1.85 * clamp(vw / 1000, 0.62, 1); K = usual * set.size; KS = usual * set.scene; };
    function size(w, h) {
      dpr = opts.dpr ? opts.dpr() : Math.min(power()[2], global.devicePixelRatio || 1);
      vw = w; vh = h;
      cw = Math.max(5, Math.round(clamp(Math.round(vw / 150), 7, 10) * set.cell)); ch = cw + (cw < 7 ? 2 : 3); scale();
      canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
      cols = Math.ceil(vw / cw); rows = Math.ceil(vh / ch);
      const n = cols * rows;
      tileRGB = new Uint32Array(n); tileA = new Float32Array(n); glyphRGB = new Uint32Array(n); glyphA = new Float32Array(n);
      glyphCode = new Uint16Array(n); shade = new Float32Array(n); wake = new Float32Array(n); wakeTmp = new Float32Array(n);
      ground = new Uint8Array(n); tintRGB = new Uint32Array(n); tintA = new Float32Array(n);
      touched.length = 0;
      painted = !!brush && brush.fit({ cols, rows, cw, ch, dpr, gap: cw * 0.05, font: `600 ${Math.round(ch * 0.74)}px ${MONO}` });
      if (painted) { markA = new Float32Array(n); markCode = new Uint16Array(n); cells = [new Uint8Array(tileRGB.buffer), tileA, new Uint8Array(glyphRGB.buffer), glyphA, glyphCode, shade, markA, markCode]; }
    }
    const count = () => clamp(Math.round(room(vw, vh, MOST) * mix.reduce((n, s) => n + (s ? s.crowd : 1), 0) / mix.length * set.amount), Math.min(mix.length, POOL), POOL);
    /* the seen animal nearest to a point: it decides what a click and a handful of food are */
    function nearest(x, y) {
      let best = null, bd = Infinity;
      for (const f of fish) { const d = f.seen > 0 ? Math.hypot(headX(f) - x, headY(f) - y) : Infinity; if (d < bd) { bd = d; best = f; } }
      return best ? best.sp : mix[0];
    }
    const headX = f => f.nx * vw, headY = f => f.ny * vh;

    function stamp(x, y, rad, amt) {
      const c = Math.floor(x / cw), r = Math.floor(y / ch);
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        const cc = c + dc, rr = r + dr, d = Math.hypot(dc, dr * ch / cw);
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || d > rad) continue;
        wake[rr * cols + cc] = Math.min(1, wake[rr * cols + cc] + amt * (1 - d / (rad + 1)));
      }
    }

    /* The nearest pellet this koi can see; pellets other koi already chose count as farther, so the shoal spreads out over the food. */
    function mealFor(f, list, hx, hy) {
      if (f.appetite < 0.18 || t < f.fullUntil) return null;
      let best = null, bd = (240 + 320 * f.appetite) * K;
      for (const p of list) {
        if (p.sp !== f.sp) continue;
        const d = Math.hypot(p.x - hx, p.y - hy) + p.claim * 60 * K;
        if (d < bd) { bd = d; best = p; }
      }
      if (best) best.claim++;
      return best;
    }

    function eat(p, f) {
      p.eaten = t;
      f.fullUntil = t + 0.3 + 0.5 * h2(f.seed, Math.round(t * 10));
      f.kick = 1;
      f.ate = { x: p.x, y: p.y, at: t };
      if (p.sp && p.sp.food.air || dry()) return;
      rings.push({ x: p.x, y: p.y, born: t, k: K * 0.7, small: true });
      stamp(p.x, p.y, 1, 0.6);
      if (!p.sp || p.sp.layer < 2) for (let j = 0; j < 3; j++) bubbles.push({ x: p.x + (h2(p.seed, j) - 0.5) * 14 * K, y: p.y + (h2(p.seed, j + 9) - 0.5) * 10 * K, born: t + j * 0.09 });
    }

    function step(dt) {
      const zw = Math.max(1, vw), zh = Math.max(1, vh), k = K;
      const maxTilt = 1.0, yLo = 0.14, yHi = 1 - yLo;
      const menu = food.filter(p => p.eaten < 0 && t > p.land - 0.25 && t - p.land < FLOAT);
      for (const p of menu) p.claim = 0;
      const n = count();
      stepCreatures(dt, menu, n);
      fish.forEach((f, i) => {
        if (f.sp || (i >= n && !(f.seen > 0))) return;
        /* A koi that comes or goes as the window is resized fades over half a second. */
        const want = i < n ? 1 : 0;
        f.seen = clamp(f.seen + Math.sign(want - f.seen) * dt * 2, Math.min(f.seen, want), Math.max(f.seen, want));
        const right = Math.cos(f.a) > 0, base = right ? 0 : Math.PI;
        f.beat = 0.5 + 0.5 * Math.sin(t * 0.45 + f.seed);
        let turn = Math.sin(t * 0.29 + f.seed) * 0.32 + Math.sin(t * 0.11 + f.seed * 1.7) * 0.22;
        if (f.ny < yLo) turn += right ? 0.7 : -0.7;
        if (f.ny > yHi) turn += right ? -0.7 : 0.7;
        const tilt = Math.atan2(Math.sin(f.a - base), Math.cos(f.a - base));
        if (Math.abs(tilt) > maxTilt) turn -= Math.sign(tilt) * 1.4;
        f.turn = lerp(f.turn, turn, Math.min(1, dt * 2));
        const hx = headX(f), hy = headY(f);
        /* A touch on the water: dart away from it. Food: rise and race to it. Later the curious ones swim back to look. */
        let hurry = 1;
        f.meal = null;
        if (f.flee > 0.02) {
          const d = Math.atan2(Math.sin(f.fleeA - f.a), Math.cos(f.fleeA - f.a));
          f.turn = lerp(f.turn, clamp(d * 5, -4, 4), Math.min(1, dt * 8 * f.flee));
          hurry = 1 + 2.6 * f.flee;
          f.flee *= Math.exp(-1.3 * dt);
        } else if (menu.length && (f.meal = mealFor(f, menu, hx, hy))) {
          const p = f.meal, dist = Math.hypot(p.x - hx, p.y - hy);
          const d = Math.atan2(Math.sin(Math.atan2(p.y - hy, p.x - hx) - f.a), Math.cos(Math.atan2(p.y - hy, p.x - hx) - f.a));
          f.turn = lerp(f.turn, clamp(d * 3.6, -3.4, 3.4), Math.min(1, dt * 7));
          /* fast from afar, slower close in so it can turn onto the pellet */
          hurry = 1.2 + 1.3 * clamp(dist / (150 * k), 0, 1) * (Math.abs(d) < 1.1 ? 1 : 0.45);
          f.rise = Math.min(1, f.rise + dt * 1.6);
        } else if (t > f.seekFrom && t < f.seekUntil) {
          if (Math.hypot(f.seekX - hx, f.seekY - hy) < 26 * k) f.seekUntil = 0;
          else {
            const d = Math.atan2(Math.sin(Math.atan2(f.seekY - hy, f.seekX - hx) - f.a), Math.cos(Math.atan2(f.seekY - hy, f.seekX - hx) - f.a));
            f.turn = lerp(f.turn, clamp(d * 2.6, -2.4, 2.4), Math.min(1, dt * 3));
            hurry = 1.4;
          }
        }
        if (!f.meal) f.rise = Math.max(0, f.rise - dt * 0.3);
        hurry *= 1 + 0.9 * f.kick;
        f.kick *= Math.exp(-3.5 * dt);
        f.a += f.turn * dt;
        const speed = f.cruise * (0.65 + 0.7 * f.beat) * hurry;
        const dx = Math.cos(f.a) * speed * dt, dy = Math.sin(f.a) * speed * dt;
        f.nx += dx * k / zw;
        f.ny += dy * k / zh;
        /*
         * The head stays at the origin; the rest of the chain trails it. No joint
         * bends further than BEND, so a startled koi curls into a C and the tail
         * swings round after the head instead of folding the body over itself.
         */
        const nd = f.nodes;
        for (let j = 1; j < N; j++) { nd[j * 2] -= dx; nd[j * 2 + 1] -= dy; }
        let bx = -Math.cos(f.a), by = -Math.sin(f.a);
        for (let j = 1; j < N; j++) {
          const px = nd[(j - 1) * 2], py = nd[(j - 1) * 2 + 1];
          let vx = nd[j * 2] - px, vy = nd[j * 2 + 1] - py;
          const d = Math.hypot(vx, vy) || 1; vx /= d; vy /= d;
          const bend = Math.atan2(bx * vy - by * vx, bx * vx + by * vy);
          if (Math.abs(bend) > BEND) { const r = Math.sign(bend) * BEND, c = Math.cos(r), s = Math.sin(r); vx = bx * c - by * s; vy = bx * s + by * c; }
          nd[j * 2] = px + vx * f.seg; nd[j * 2 + 1] = py + vy * f.seg;
          bx = vx; by = vy;
        }
        f.phase += dt * (2.6 + 5 * f.beat) * (1 + 0.6 * f.kick);
        const m = (f.L0 * k * 1.45) / zw;
        if (f.nx > 1 + m) f.nx = -m;
        if (f.nx < -m) f.nx = 1 + m;
        /* the mouth reaches the pellet: one gulp */
        if (f.meal && Math.hypot(f.meal.x - headX(f), f.meal.y - headY(f)) < 14 * k) eat(f.meal, f);
        /* wake from the tail */
        if (f.seen > 0) {
          const tc = Math.floor((headX(f) + nd[(N - 1) * 2] * k) / cw), tr = Math.floor((headY(f) + nd[(N - 1) * 2 + 1] * k) / ch);
          if (tc >= 0 && tr >= 0 && tc < cols && tr < rows) wake[tr * cols + tc] = Math.min(1, wake[tr * cols + tc] + 0.18 * f.beat * dt * 30);
        }
      });
      /* wake: spreads a little and fades, the edge cells too: a neighbour beyond the edge counts as the cell
         itself, so a wake left by a koi passing the edge fades like any other instead of piling up there */
      const fade = Math.exp(-dt * 1.4);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c, w = wake[i];
        const n = (c > 0 ? wake[i - 1] : w) + (c < cols - 1 ? wake[i + 1] : w) + (r > 0 ? wake[i - cols] : w) + (r < rows - 1 ? wake[i + cols] : w);
        wakeTmp[i] = (w * 0.84 + n * 0.04) * fade;
      }
      [wake, wakeTmp] = [wakeTmp, wake];
    }

    /* ── rasterising one koi into the cell buffers ── */
    const spine = new Float32Array(N * 2), arc = new Float32Array(N);
    /* what sample() needs of the koi in hand, worked out once a koi instead of once a cell: each segment's start, vector, length squared and length, and each side's fin lean */
    const AX = new Float64Array(N - 1), AY = new Float64Array(N - 1), SX = new Float64Array(N - 1), SY = new Float64Array(N - 1), LEN2 = new Float64Array(N - 1), LEN = new Float64Array(N - 1);
    let cosL = 1, sinL = 0, cosR = 1, sinR = 0;
    function pose(flareL, flareR) {
      for (let n = 0; n < N - 1; n++) {
        const ax = spine[n * 2], ay = spine[n * 2 + 1], sx = spine[n * 2 + 2] - ax, sy = spine[n * 2 + 3] - ay, len2 = sx * sx + sy * sy || 1;
        AX[n] = ax; AY[n] = ay; SX[n] = sx; SY[n] = sy; LEN2[n] = len2; LEN[n] = Math.sqrt(len2);
      }
      cosL = Math.cos(finLean(flareL)); sinL = Math.sin(finLean(flareL)); cosR = Math.cos(finLean(flareR)); sinR = Math.sin(finLean(flareR));
    }
    let arcTotal = 1, S = 0, V = 0, D = 0, TX = 1, TY = 0, SEG = 0;
    function sample(px, py, L, flareL, flareR, from = 0, to = N - 2) {
      let best = Infinity, n = 0, u = 0, dot = 0;
      for (let j = from; j <= to; j++) {
        const dx = px - AX[j], dy = py - AY[j], sx = SX[j], sy = SY[j], d = dx * sx + dy * sy;
        /* how far along the segment the nearest point is: only a point between the two ends needs the division */
        const w = d <= 0 ? 0 : d >= LEN2[j] ? 1 : d / LEN2[j];
        const d2 = (dx - sx * w) ** 2 + (dy - sy * w) ** 2;
        if (d2 < best) { best = d2; n = j; u = w; dot = d; }
      }
      const sx = SX[n], sy = SY[n], len = LEN[n], raw = dot / LEN2[n], cross = sx * (py - AY[n]) - sy * (px - AX[n]);
      const sign = cross >= 0 ? 1 : -1;
      const past = n === N - 2 ? Math.max(0, raw - 1) * len : 0, ahead = n === 0 ? Math.max(0, -raw) * len : 0;
      TX = sx / len; TY = sy / len; SEG = n;
      D = Math.sqrt(best); S = (arc[n] + u * len) / arcTotal; V = D * sign;
      return sign > 0
        ? classify(S, D / L, past / L, flareL, cosL, sinL, ahead / L, Math.abs(cross) / len / L)
        : classify(S, D / L, past / L, flareR, cosR, sinR, ahead / L, Math.abs(cross) / len / L);
    }
    /* an eye: the cell keeps its colour, and a round dot in a deep shade of it sits in the middle */
    function bead(i, a) {
      const n = tileRGB[i];
      glyphRGB[i] = pack(mixC([n >> 16, (n >> 8) & 255, n & 255], P.eye, 0.86)); glyphA[i] = 0.92 * a; glyphCode[i] = BEAD;
    }
    const lineGlyph = (dx, dy) => { const d = Math.hypot(dx, dy) || 1; return Math.abs(dy) < 0.38 * d ? "-" : Math.abs(dx) < 0.38 * d ? "|" : dx * dy > 0 ? "\\" : "/"; };

    function rasterize(f, dimAt) {
      const k = K, hx = headX(f), hy = headY(f), L = f.L0 * k;
      const swim = 0.25 + 0.9 * f.beat;
      for (let n = 0; n < N; n++) {
        const s = n / (N - 1), a = Math.max(0, n - 1), b = Math.min(N - 1, n + 1);
        let tx = f.nodes[a * 2] - f.nodes[b * 2], ty = f.nodes[a * 2 + 1] - f.nodes[b * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const off = L * 0.045 * (0.05 + 0.95 * Math.pow(s, 2.2)) * swim * Math.sin(f.phase - s * 4.6);
        spine[n * 2] = hx + f.nodes[n * 2] * k - ty * off;
        spine[n * 2 + 1] = hy + f.nodes[n * 2 + 1] * k + tx * off;
      }
      arc[0] = 0;
      for (let n = 1; n < N; n++) arc[n] = arc[n - 1] + Math.hypot(spine[n * 2] - spine[n * 2 - 2], spine[n * 2 + 1] - spine[n * 2 - 1]);
      arcTotal = arc[N - 1] || 1;
      const bank = clamp(f.turn * 0.5, -0.3, 0.3), scull = 0.15 * (1 - f.beat) * Math.sin(f.phase * 0.5);
      const flareL = 1 + scull - bank, flareR = 1 - scull + bank;
      pose(flareL, flareR);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let n = 0; n < N; n++) { x0 = Math.min(x0, spine[n * 2]); x1 = Math.max(x1, spine[n * 2]); y0 = Math.min(y0, spine[n * 2 + 1]); y1 = Math.max(y1, spine[n * 2 + 1]); }
      const reach = L * 0.27;
      const c0 = Math.max(0, Math.floor(Math.max(x0 - reach, 0) / cw)), c1 = Math.min(cols - 1, Math.floor(Math.min(x1 + reach, vw) / cw));
      const r0 = Math.max(0, Math.floor(Math.max(y0 - reach, 0) / ch)), r1 = Math.min(rows - 1, Math.floor(Math.min(y1 + reach, vh) / ch));
      if (c0 > c1 || r0 > r1) return;
      const diag = Math.hypot(cw, ch);
      /* A koi rising for food comes up toward the surface: brighter, its shadow further below it. */
      const depth = lerp(f.depth, 1, f.rise * 0.85);
      const Kc = P.koi[f.colour], alphaBase = (P.dark ? 0.82 : 0.9) * (0.55 + 0.45 * depth) * f.seen;
      const sdc = 1 + Math.round(depth * 2), sdr = 1 + Math.round(depth);
      const lx = -0.6, ly = -0.8;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cw, y = r * ch;
          const got = sample(x + cw / 2, y + ch / 2, L, flareL, flareR);
          if (!got && D > L * (S > 0.4 && S < 0.62 ? 0.15 : 0.26) + diag) { c += Math.max(0, Math.floor((D - L * 0.26 - diag) / cw)); continue; }
          let kind = hit.kind, across = hit.across, rs = hit.rs, ra = hit.ra, s = S, v = V, tx = TX, ty = TY;
          const from = Math.max(0, SEG - 2), to = Math.min(N - 2, SEG + 2);
          let hits = got ? 1 : 0;
          const deep = got && kind === 1 && s > 0.05 && s < 0.7 && halfW(s) * L - D > diag * 0.4;
          if (deep) hits = 5;
          for (let q = 0; !deep && q < SUB.length; q += 2) {
            if (!sample(x + SUB[q] * cw, y + SUB[q + 1] * ch, L, flareL, flareR, from, to)) continue;
            if (hits === 0) { kind = hit.kind; across = hit.across; rs = hit.rs; ra = hit.ra; s = S; v = V; tx = TX; ty = TY; }
            hits++;
          }
          if (!hits) continue;
          if (kind === 3) kind = 1;
          const cover = hits / 5, i = r * cols + c, dim = dimAt(x + cw / 2, y + ch / 2);
          const side = v >= 0 ? 1 : -1;
          let tile = null, tA = 0, g = " ", gC = null, gA = 0;
          if (kind === 5) {
            g = lineGlyph(tx, ty); gC = Kc.fin; gA = 0.7 * alphaBase;
          } else if (kind === 2) {
            /* Fins and tail: see-through tiles with a ray glyph */
            const nx = -ty * side, ny = tx * side;
            g = lineGlyph(rs * tx + ra * nx, rs * ty + ra * ny);
            tile = Kc.fin; tA = (P.dark ? 0.26 : 0.42) * cover * alphaBase;
            gC = mul(Kc.fin, P.dark ? 1.1 : 0.8); gA = (P.dark ? 0.55 : 0.6) * alphaBase;
          } else {
            const nz = Math.sqrt(Math.max(0, 1 - across * across));
            const nxs = -ty * side * across, nys = tx * side * across;
            /* where the caustic net crosses a koi's back, its scales glint */
            const gl = sstep(0.62, 0.96, caus(x + cw / 2, y + ch / 2)) * nz;
            const lit = clamp(0.76 + 0.26 * nz + 0.2 * (nxs * lx + nys * ly) + 0.3 * gl, 0.62, 1.34);
            const sk = skin(f, s, v / L, across);
            const base = sk === 1 ? Kc.red : sk === 2 ? Kc.black : Kc.white;
            tile = mul(base, lit); tA = (cover >= 0.6 ? 1 : cover * 1.4) * alphaBase;
            /* The koi's back as the title takes it on, before the dimming under the title: the red saddles most, then white or black by the theme. */
            tintRGB[i] = pack(tile); tintA[i] = tA * (sk === 1 ? 1 : sk === 2 ? (P.dark ? 0.4 : 0.6) : (P.dark ? 0.7 : 0.25)) * (1 + 0.6 * gl);
            const idx = clamp(1 + Math.round((1.08 - lit) / 0.46 * 6) + (kind === 4 ? 2 : 0), 1, RAMP.length - 1);
            g = RAMP[idx]; gC = mul(base, P.dark ? (sk === 0 ? 0.55 : 1.35) : 0.5); gA = 0.62 * alphaBase;
            if (gl > 0.5 && kind !== 4) { g = "*"; gC = mixC(base, [255, 255, 255], 0.75); gA = (0.45 + 0.4 * gl) * alphaBase; }
            if (cover >= 0.6) {
              const si = (r + sdr) * cols + (c + sdc);
              if (r + sdr < rows && c + sdc < cols) shade[si] = Math.max(shade[si], (P.dark ? 0.55 : 0.22) * (0.5 + 0.5 * depth) * dim * f.seen);
            }
          }
          if (!tileA[i] && !glyphA[i]) touched.push(i);
          if (tile) { tileRGB[i] = pack(tile); tileA[i] = tA * dim; }
          if (gC) { glyphRGB[i] = pack(gC); glyphA[i] = gA * dim; glyphCode[i] = g.charCodeAt(0); }
        }
      }
      /* the eyes go in last, one cell each side, so a koi never shows a pair on one side or none */
      const hl = arc[1] || 1, hx1 = (spine[2] - spine[0]) / hl, hy1 = (spine[3] - spine[1]) / hl;
      for (const side of [1, -1]) {
        const back = L * 0.07, out = side * halfW(0.07) * 0.64 * L;
        const c = Math.floor((spine[0] + hx1 * back - hy1 * out) / cw), r = Math.floor((spine[1] + hy1 * back + hx1 * out) / ch), i = r * cols + c;
        if (c >= 0 && r >= 0 && c < cols && r < rows && tileA[i]) bead(i, alphaBase * dimAt((c + 0.5) * cw, (r + 0.5) * ch));
      }
    }

    /* ── creatures: the other animals ── */
    /*
     * Where the animals of the mix live: "under" the water (koi, jellyfish), at its "surface"
     * (frogs, dragonflies, ducks), on a "beach", in the "snow", in a "meadow", in long grass at
     * "night", or in the "sky" with the pond far below.
     * In a mix the wettest place wins, and the others fly over it.
     */
    let place = "under";
    const has = name => mix.some(s => (s ? s.name : "koi") === name), dry = () => place !== "under" && place !== "surface" && place !== "sky";
    function settle() {
      place = has("koi") || has("jellyfish") || has("turtles") ? "under" : !set.scenery || has("frogs") || has("dragonflies") || has("ducks") ? "surface" : has("crabs") ? "beach" : has("foxes") ? "snow" : has("butterflies") ? "meadow" : has("fireflies") ? "night" : "sky";
    }
    /* above the water nothing gets the dancing light of the pond bed */
    let still = false;
    /* cells of the scenery an animal may cast its shadow on: 1, or 2 once it has */
    let ground = new Uint8Array(0);

    /* what floats: mossy logs for the turtles to bask on, big lily pads for the frogs to sit on (turtles swim under them), small ones with a flower; each new one takes the emptiest spot */
    let pads = [], padKey = "", known = 0;
    /* paw prints, oldest first, until the snow or the sand has filled them */
    let tracks = [];
    const FILL = 20;
    /* how thick a log is, for its length */
    const LOG = 0.27;
    function layPads() {
      const frogs = set.scenery && has("frogs") ? fish.slice(0, count()).filter(f => f.sp && f.sp.name === "frogs").length : 0;
      const turtles = set.scenery && has("turtles"), logs = turtles ? 2 : 0, cover = turtles ? 2 : 0, small = set.scenery && (frogs || turtles || has("dragonflies")) ? 3 : 0, boxes = [opts.dim && opts.dim(), opts.veil && opts.veil()].filter(Boolean);
      /* the clock comes a moment after the pond: once it is known where it is, everything is laid again, clear of it */
      known = Math.max(known, boxes.length);
      /* never too small for whoever sits there, nor so big that there is not one for each */
      const seat = clamp(KS, K * 0.85, K * 1.3), key = [vw, vh, seat, KS, frogs, logs, small, known].join();
      if (key === padKey) return;
      padKey = key; pads = [];
      const add = (i, r, bloom, log = false) => {
        /* a log lies more or less level, all of it in view if there is room beside the clock, else with an end out of the picture */
        const edge = log ? 0.45 : 0.75, near = log ? 0.65 : 0.5;
        let best = null, top = 1.04;
        for (let j = 0; j < 90; j++) {
          const x = lerp(r * edge, vw - r * edge, h2(i * 131 + 7, j)), y = lerp(r * 0.75, vh - r * 0.75 - 40, h2(i * 131 + 7, j + 500));
          let s = 3;
          for (const p of pads) s = Math.min(s, Math.hypot(p.x0 - x, p.y0 - y) / (p.r + r));
          /* rather not under the clock or the search */
          if (s > 1.04 && boxes.some(b => x > b.left - r * near && x < b.right + r * near && y > b.top - r * 0.5 && y < b.bottom + r * 0.5)) s = 1.04 + (s - 1.04) * 0.12;
          if (log && s > 1.04 && Math.min(x, vw - x) < r * 1.05) s = 1.04 + (s - 1.04) * (0.3 + 0.4 * Math.min(x, vw - x) / r);
          if (s > top) { top = s; best = { x0: x, y0: y, x, y, r, bloom, log, half: log ? r * LOG : r, seed: i, a: log ? (h2(i, 77) - 0.5) * 0.9 + (h2(i, 78) < 0.5 ? Math.PI : 0) : h2(i, 77) * 6.283, dip: -9 }; }
        }
        if (best) pads.push(best);
      };
      for (let i = 0; i < logs; i++) add(400 + i, (128 + 14 * h2(i, 35)) * seat, false, true);
      const big = (frogs ? frogs + Math.ceil(frogs * 0.4) + 1 : 0) + cover;
      for (let i = 0; i < big; i++) add(i, (61 + 10 * h2(i, 31)) * seat, false);
      for (let i = 0; i < small; i++) add(200 + i, (30 + 6 * h2(i, 33)) * KS, true);
    }
    const floatPads = () => { for (const p of pads) { p.x = p.x0 + 5 * K * Math.sin(t * 0.21 + p.seed * 2.3); p.y = p.y0 + 4 * K * Math.cos(t * 0.17 + p.seed * 1.7); } };

    /* one cell of scenery, straight into the grid: a tile, a glyph, or both */
    function plot(i, tile, tA, g, gC, gA) {
      if (!tileA[i] && !glyphA[i]) touched.push(i);
      if (tA > 0) { tileRGB[i] = pack(tile); tileA[i] = tA; ground[i] = 1; }
      if (gA > 0) { glyphRGB[i] = pack(gC); glyphA[i] = gA; glyphCode[i] = g.charCodeAt(0); }
    }
    /* sets the pencil down at a point of the pond */
    function stage(x, y, size, a, cast, alpha) { fx = x; fy = y; U = size; fc = Math.cos(a); fs = Math.sin(a); castC = castR = cast; aBase = alpha; castA = P.dark ? 0.5 : 0.2; }
    function drawScenery(dimAt) {
      dimOf = dimAt; still = true;
      const art = global.AsciiKoi.scenery, solid = P.dark ? 0.88 : 0.94;
      if (!art || !set.scenery) return;
      if (dry() || place === "sky") {
        const cell = art[place](P, { t, vw, vh, K: KS, z: set.scene, warm: has("dragons") });
        for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
          const x = c * cw + cw / 2, y = r * ch + ch / 2;
          cell(x, y, c, r, 0.15 + 0.85 * dimAt(x, y), (...a) => plot(i, ...a));
        }
        ground.fill(0);
      }
      const at = (x, y) => { const c = Math.floor(x / cw), r = Math.floor(y / ch); return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c; };
      if (dry()) for (const p of tracks) {
        const i = at(p.x, p.y), left = 1 - (t - p.born) / FILL;
        if (i >= 0 && left > 0) plot(i, art.print(P, place), Math.min(1, left * 1.6) * (P.dark ? 0.62 : 0.5) * dimAt(p.x, p.y), ".", P.dot, 0);
      }
      ground.fill(0);
      const put1 = (x, y, size, a, cast) => stage(x, y, size, a, cast, solid);
      if (place === "beach") art.shells(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (place === "meadow") art.flowers(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (place === "snow") art.firs(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (place === "night") art.mushrooms(pen, P, { t, vw, vh, K: KS, put: put1 });
      /* foxes over a pond walk on its ice */
      if (has("foxes") && !dry()) for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
        if (tileA[i] > 0 || glyphA[i] > 0) continue;
        const g = art.ice(c * cw, r * ch, KS); if (g) plot(i, null, 0, g, P.dot, (P.dark ? 0.34 : 0.3) * dimAt(c * cw, r * ch));
      }
      if (pads.length) {
        floatPads();
        for (const p of pads) {
          const dip = Math.exp(-(t - p.dip) * 2.2) * Math.sin((t - p.dip) * 9);
          put1(p.x, p.y, p.r * (1 + 0.03 * dip), p.a + 0.06 * Math.sin(t * 0.15 + p.seed), 1);
          art[p.log ? "log" : "pad"](pen, P, p, t);
        }
      }
      if (has("koi")) art.garden(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (has("ducks")) art.banks(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (has("jellyfish")) art.reef(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (has("dragons") && place === "sky") art.lanterns(pen, P, { t, vw, vh, K: KS, put: put1 });
      if (has("dragonflies")) art.reeds(pen, P, { t, vw, vh, K: KS, put: put1 });
    }

    /* what lies on the bottom, swims, floats, flutters or soars, from below to above */
    const layer = f => !f.sp ? 1 : f.sp.tier ? f.sp.tier(f) : f.sp.layer;
    const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
    function newCreature(kind, i, j) {
      const r = seeded(kind.name + i), seed = i * 97 + 13;
      /* spread over the pond by the golden ratio, so no two start on the same spot */
      const f = {
        sp: kind, j, seen: 1, seed, scheme: 0, L0: lerp(kind.size[0], kind.size[1], r()), a: r() * 6.283,
        nx: 0.06 + 0.88 * ((i * 0.618034 + 0.17) % 1), ny: 0.1 + 0.8 * ((i * 0.754878 + 0.31) % 1),
        depth: lerp(kind.depth[0], kind.depth[1], r()), phase: r() * 6.283, cruise: lerp(kind.speed[0], kind.speed[1], r()),
        beat: 0.5, turn: 0, flee: 0, fleeA: 0, seekX: 0, seekY: 0, seekFrom: 0, seekUntil: 0,
        appetite: 0.2 + 0.8 * h2(seed, 5), fullUntil: 0, rise: 0, kick: 0, meal: null
      };
      if (kind.make) kind.make(f, r);
      return f;
    }
    const world = {
      get t() { return t; }, get K() { return K; },
      /* the one it follows: the animal of its kind n before it */
      lead(f, n) { const o = fish[fish.indexOf(f) - n * mix.length]; return o && o.sp === f.sp && o.seen > 0 ? o : null; },
      track(x, y) { if (place !== "snow" && place !== "beach") return; tracks.push({ x, y, born: t }); while (tracks.length > 700 || (tracks[0] && t - tracks[0].born > FILL)) tracks.shift(); },
      get place() { return place; },
      get pads() { return pads; }, get vw() { return vw; }, get vh() { return vh; },
      /* is this one for its kind (a log for a turtle, a pad for a frog), with nobody on it or on the way to it? */
      free(j, f) { return !pads[j].bloom && pads[j].log === !!f.sp.logs && !fish.some(o => o !== f && o.sp && o.sp.perches && o.seen > 0 && (o.pad === j || o.goal === j)); },
      /* is there room for it `far` ahead? */
      clear(f, far) {
        const x = headX(f) + Math.cos(f.a) * far * K, y = headY(f) + Math.sin(f.a) * far * K;
        return !fish.some(o => o !== f && o.seen > 0 && Math.hypot(headX(o) - x, headY(o) - y) < f.L0 * 0.95 * K);
      },
      ring(f, size) { rings.push({ x: headX(f), y: headY(f), born: t, k: K * size, small: true }); stamp(headX(f), headY(f), 1, 0.5); }
    };
    function stepCreatures(dt, menu, n) {
      const zw = Math.max(1, vw), zh = Math.max(1, vh), k = K;
      layPads(); floatPads();
      fish.forEach((f, i) => {
        const kind = f.sp, want = i < n ? 1 : 0;
        if (!kind || (!want && !(f.seen > 0))) return;
        f.seen = clamp(f.seen + Math.sign(want - f.seen) * dt * 2, Math.min(f.seen, want), Math.max(f.seen, want));
        const hx = headX(f), hy = headY(f);
        f.beat = 0.5 + 0.5 * Math.sin(t * 0.45 + f.seed);
        /* where it wants to go: `aim` is the angle still to turn, `urge` how badly */
        let aim = (Math.sin(t * 0.31 + f.seed) * 0.5 + Math.sin(t * 0.13 + f.seed * 1.7) * 0.4) * kind.wander, urge = 0;
        const edge = 0.09;
        if (kind.home === "up") {
          const off = wrapA(f.a + Math.PI / 2);
          if (Math.abs(off) > 0.55) aim = -off;
          if (f.nx < edge) aim = 0.6 - off; else if (f.nx > 1 - edge) aim = -0.6 - off;
        } else if (kind.home === "side") {
          const right = Math.cos(f.a) > 0, off = wrapA(f.a - (right ? 0 : Math.PI));
          if (Math.abs(off) > 0.6) aim = -off;
          if (f.ny < 0.14) aim = right ? 0.5 : -0.5; else if (f.ny > 0.86) aim = right ? -0.5 : 0.5;
        } else if (f.nx < edge || f.nx > 1 - edge || f.ny < edge || f.ny > 1 - edge) {
          aim = wrapA(Math.atan2(vh / 2 - hy, vw / 2 - hx) - f.a); urge = 0.2;
        }
        f.meal = null;
        if (f.flee > 0.02) {
          aim = wrapA(f.fleeA - f.a); urge = f.flee;
          f.flee *= Math.exp(-1.3 * dt);
        } else if (menu.length && (f.meal = mealFor(f, menu, hx, hy))) {
          aim = wrapA(Math.atan2(f.meal.y - hy, f.meal.x - hx) - f.a); urge = 0.55;
          f.rise = Math.min(1, f.rise + dt * 1.6);
        } else if (t > f.seekFrom && t < f.seekUntil) {
          if (Math.hypot(f.seekX - hx, f.seekY - hy) < 40 * k) f.seekUntil = 0;
          else { aim = wrapA(Math.atan2(f.seekY - hy, f.seekX - hx) - f.a); urge = 0.3; }
        }
        if (!f.meal) f.rise = Math.max(0, f.rise - dt * 0.3);
        f.kick *= Math.exp(-3.5 * dt);
        const speed = kind.move(f, dt, aim, urge, world, f.meal ? Math.hypot(f.meal.x - hx, f.meal.y - hy) / k : Infinity);
        let dx = Math.cos(f.a) * speed * dt, dy = Math.sin(f.a) * speed * dt;
        /* they keep a little room between them, so each one reads on its own */
        if (f.seen > 0 && kind.space && !f.meal && urge < 0.5) for (let j = 0; j < fish.length; j++) {
          const o = fish[j];
          if (o === f || !(o.seen > 0) || layer(o) !== layer(f)) continue;
          const ox = (hx - headX(o)) / k, oy = (hy - headY(o)) / k, d = Math.hypot(ox, oy) || 1, near = (f.L0 + o.L0) * 0.5 * kind.space;
          if (d < near) { const push = (1 - d / near) * 95 * dt; dx += ox / d * push; dy += oy / d * push; }
        }
        /* swimmers on the surface go round the lily pads and the logs */
        if (kind.skirts) for (const p of pads) {
          /* for a log, round the nearest bit of it */
          const ca = Math.cos(p.a), sa = Math.sin(p.a), u = p.log ? clamp((hx - p.x) * ca + (hy - p.y) * sa, p.half - p.r, p.r - p.half) : 0;
          const ox = hx - p.x - ca * u, oy = hy - p.y - sa * u, d = Math.hypot(ox, oy) || 1, near = p.half + f.L0 * 0.45 * k;
          if (d < near) { const push = (1 - d / near) * 260 * dt, way = ox * Math.sin(f.a) < oy * Math.cos(f.a) ? -1.1 : 1.1; dx += (ox - oy * way) / d * push; dy += (oy + ox * way) / d * push; }
        }
        f.nx += dx * k / zw; f.ny += dy * k / zh;
        /* out of sight once the tail has gone; it comes in again head first, so from closer by */
        const mx = f.L0 * k / zw, my = f.L0 * k / zh, back = kind.enter || 0.7;
        if (f.nx > 1 + mx) f.nx = -mx * back; else if (f.nx < -mx) f.nx = 1 + mx * back;
        if (f.ny > 1 + my) f.ny = -my * back; else if (f.ny < -my) f.ny = 1 + my * back;
        if (f.meal && Math.hypot(f.meal.x - headX(f), f.meal.y - headY(f)) < f.L0 * (kind.reach || 0.3) * k) eat(f.meal, f);
        if (kind.wake && f.seen > 0) stamp(headX(f) - Math.cos(f.a) * f.L0 * 0.3 * k, headY(f) - Math.sin(f.a) * f.L0 * 0.3 * k, 0, kind.wake * speed * dt * 0.06);
      });
    }

    /*
     * Drawing one: creatures.js calls pen.shape, pen.limb, pen.line and pen.eye,
     * back to front, in the animal's own frame (x ahead, y to its right, one unit
     * is its length). Each cell takes five samples, as the koi do. Solid parts are
     * lit from the upper left and get a glyph by their shade; glass parts (wings,
     * bells) are see-through tiles with a stroke along their rays.
     */
    let fx = 0, fy = 0, fc = 1, fs = 0, U = 1, aBase = 1, castC = 1, castR = 1, castA = 0, dimOf = null;
    const lum = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    /* how far the clock may take on a colour: not one that would vanish into the water */
    const shows = c => { const L = lum(c); return P.dark ? sstep(35, 110, L) : 1 - sstep(140, 205, L); };
    let onGround = false;
    const darker = n => { const k = P.dark ? 0.66 : 0.82; return pack([(n >> 16) * k, ((n >> 8) & 255) * k, (n & 255) * k]); };
    function put(c, r, cover, m, col, nx, ny, nz, gx, gy) {
      const i = r * cols + c, x = c * cw + cw / 2, y = r * ch + ch / 2, dim = dimOf(x, y);
      const under = tileA[i], had = under > 0 || glyphA[i] > 0;
      if (cover < 0.6 && under > 0.5 && (onGround || !ground[i])) return;
      const k = m.light || 1;
      let tile, tA, g, gC, gA;
      if (m.glass) {
        tile = mul(col, k); tA = m.glass * cover * aBase;
        g = lineGlyph(gx, gy); gC = mul(col, P.dark ? 1.15 : 0.72); gA = (m.ink || 0.55) * aBase * Math.min(1, cover + 0.2);
        /* over something solid the glass tints it instead of cutting a hole */
        if (under > 0.5) { const n = tileRGB[i]; tile = mixC([n >> 16, (n >> 8) & 255, n & 255], tile, m.glass); tA = under / Math.max(0.01, dim); }
        if (!tintA[i]) { tintRGB[i] = pack(tile); tintA[i] = tA * 0.9 * shows(tile); }
      } else {
        const gl = still ? 0 : sstep(0.62, 0.96, caus(x, y)) * nz;
        const lit = clamp(0.76 + 0.26 * nz - 0.2 * (nx * 0.6 + ny * 0.8) + 0.3 * gl, 0.58, 1.34);
        tile = mul(col, lit * k); tA = (cover >= 0.6 ? 1 : cover * 1.4) * aBase;
        g = RAMP[clamp(1 + Math.round((1.08 - lit) / 0.46 * 6), 1, RAMP.length - 1)];
        const L = lum(col);
        gC = mul(col, !P.dark ? 0.5 : L > 150 ? 0.55 : 1.35); if (P.dark && L < 50) gC = mixC(col, [255, 255, 255], 0.2);
        gA = 0.62 * aBase;
        if (gl > 0.5) { g = "*"; gC = mixC(col, [255, 255, 255], 0.75); gA = (0.45 + 0.4 * gl) * aBase; }
        /* an edge on a leaf shows the leaf through it, not the water */
        if (ground[i] && !onGround && cover < 0.6 && under > 0.5) { const n = tileRGB[i]; tile = mixC([n >> 16, (n >> 8) & 255, n & 255], tile, Math.min(1, cover * 1.5)); tA = under / Math.max(0.01, dim); }
        tintRGB[i] = pack(tile); tintA[i] = tA * 0.8 * (1 + 0.5 * gl) * shows(tile);
      }
      if (cover >= 0.6) {
        const c2 = c + castC, r2 = r + castR;
        if (r2 < rows && c2 < cols) { const si = r2 * cols + c2; shade[si] = Math.max(shade[si], castA * (m.glass ? 0.45 : 1) * dim);
          if (ground[si] === 1 && !onGround) { ground[si] = 2; tileRGB[si] = darker(tileRGB[si]); glyphRGB[si] = darker(glyphRGB[si]); } }
      }
      ground[i] = onGround ? 1 : 0;
      if (!had) touched.push(i);
      tileRGB[i] = pack(tile); tileA[i] = tA * dim;
      glyphRGB[i] = pack(gC); glyphA[i] = gA * dim; glyphCode[i] = g.charCodeAt(0);
    }
    const pen = {
      /* how small the cells are for the animals: the finer, the more there is room for */
      get grain() { return K / cw; },
      get t() { return t; }, get dark() { return P.dark; }, get dry() { return dry(); },
      /* a point of the pond in the animal's own frame */
      local(x, y) { const dx = (x - fx) / U, dy = (y - fy) / U; return [dx * fc + dy * fs, dy * fc - dx * fs]; },
      /* a sculpted outline from creatures.js, put at (ox, oy), turned by ang and stretched by sx, sy (a negative sy is the other side) */
      shape(sh, ox, oy, ang, sx, sy, m) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        /* shape to screen: [A C; B D] and where its origin lands */
        const a0 = ca * sx, b0 = sa * sx, c0 = -sa * sy, d0 = ca * sy;
        const A = (fc * a0 - fs * b0) * U, B = (fs * a0 + fc * b0) * U, C = (fc * c0 - fs * d0) * U, Dd = (fs * c0 + fc * d0) * U;
        const X = fx + (fc * ox - fs * oy) * U, Y = fy + (fs * ox + fc * oy) * U, det = A * Dd - B * C;
        if (Math.abs(det) < 1e-3) return;
        const ia = Dd / det, ib = -B / det, ic = -C / det, id = A / det;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let q = 0; q < 4; q++) {
          const u = q & 1 ? sh.x1 : sh.x0, v = q & 2 ? sh.y1 : sh.y0, x = X + A * u + C * v, y = Y + B * u + Dd * v;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const k0 = Math.max(0, Math.floor(x0 / cw)), k1 = Math.min(cols - 1, Math.floor(x1 / cw));
        const r0 = Math.max(0, Math.floor(y0 / ch)), r1 = Math.min(rows - 1, Math.floor(y1 / ch));
        const round = m.round || 0.1, e = 0.012;
        for (let r = r0; r <= r1; r++) for (let c = k0; c <= k1; c++) {
          let hits = 0, u = 0, v = 0, d = 0;
          for (let q = -2; q < 8; q += 2) {
            const px = (c + (q < 0 ? 0.5 : SUB[q])) * cw - X, py = (r + (q < 0 ? 0.5 : SUB[q + 1])) * ch - Y;
            const pu = px * ia + py * ic, pv = px * ib + py * id, pd = sh.at(pu, pv);
            if (pd <= 0) continue;
            if (!hits) { u = pu; v = pv; d = pd; }
            hits++;
          }
          if (!hits) continue;
          const col = m.skin ? m.skin(u, v, d) : m.c;
          if (!col) continue;
          let nx = 0, ny = 0, nz = 1;
          if (!m.glass) {
            const q = 1 - clamp(d / round, 0, 1);
            if (q > 0) {
              const gu = sh.at(u - e, v) - sh.at(u + e, v), gv = sh.at(u, v - e) - sh.at(u, v + e);
              const sx2 = A * gu + C * gv, sy2 = B * gu + Dd * gv, n = Math.hypot(sx2, sy2) || 1;
              nx = sx2 / n * q; ny = sy2 / n * q; nz = Math.sqrt(1 - q * q);
            }
          }
          put(c, r, hits / 5, m, col, nx, ny, nz, A * u + C * v, B * u + Dd * v);
        }
      },
      /* a tapering limb from one joint to the next */
      limb(ax, ay, bx, by, ra, rb, m) {
        const X0 = fx + (fc * ax - fs * ay) * U, Y0 = fy + (fs * ax + fc * ay) * U, X1 = fx + (fc * bx - fs * by) * U, Y1 = fy + (fs * bx + fc * by) * U;
        const least = cw * 0.5, R0 = Math.max(least, ra * U), R1 = Math.max(least, rb * U), R = Math.max(R0, R1);
        const dx = X1 - X0, dy = Y1 - Y0, l2 = dx * dx + dy * dy || 1, l = Math.sqrt(l2);
        const k0 = Math.max(0, Math.floor((Math.min(X0, X1) - R) / cw)), k1 = Math.min(cols - 1, Math.floor((Math.max(X0, X1) + R) / cw));
        const r0 = Math.max(0, Math.floor((Math.min(Y0, Y1) - R) / ch)), r1 = Math.min(rows - 1, Math.floor((Math.max(Y0, Y1) + R) / ch));
        for (let r = r0; r <= r1; r++) for (let c = k0; c <= k1; c++) {
          let hits = 0, u = 0, w = 0;
          for (let q = -2; q < 8; q += 2) {
            const px = (c + (q < 0 ? 0.5 : SUB[q])) * cw - X0, py = (r + (q < 0 ? 0.5 : SUB[q + 1])) * ch - Y0;
            const e = clamp((px * dx + py * dy) / l2, 0, 1), rad = lerp(R0, R1, e), d = Math.hypot(px - dx * e, py - dy * e);
            if (d > rad) continue;
            if (!hits) { u = e; w = (px * -dy + py * dx) / l / rad; }
            hits++;
          }
          if (!hits) continue;
          const col = m.skin ? m.skin(u, w) : m.c;
          if (col) { const q = clamp(w, -1, 1); put(c, r, hits / 5, m, col, -dy / l * q, dx / l * q, Math.sqrt(1 - q * q), dx, dy); }
        }
      },
      /* a hair-thin part (antenna, tentacle, toe): strokes only, behind anything solid */
      line(ax, ay, bx, by, col, a = 0.8) {
        const X0 = fx + (fc * ax - fs * ay) * U, Y0 = fy + (fs * ax + fc * ay) * U, X1 = fx + (fc * bx - fs * by) * U, Y1 = fy + (fs * bx + fc * by) * U;
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(X1 - X0) / cw, Math.abs(Y1 - Y0) / ch) * 1.5)), g = lineGlyph(X1 - X0, Y1 - Y0).charCodeAt(0);
        for (let q = 0; q <= n; q++) {
          const c = Math.floor(lerp(X0, X1, q / n) / cw), r = Math.floor(lerp(Y0, Y1, q / n) / ch), i = r * cols + c;
          if (c < 0 || r < 0 || c >= cols || r >= rows || tileA[i] > 0.3) continue;
          if (!tileA[i] && !glyphA[i]) touched.push(i);
          glyphRGB[i] = pack(col); glyphA[i] = a * aBase * dimOf((c + 0.5) * cw, (r + 0.5) * ch); glyphCode[i] = g;
        }
      },
      /* one character in open water: a bubble, a grain of sand */
      glyph(x, y, g, col, a) {
        const c = Math.floor((fx + (fc * x - fs * y) * U) / cw), r = Math.floor((fy + (fs * x + fc * y) * U) / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows) return;
        if (!tileA[i] && !glyphA[i]) touched.push(i);
        glyphRGB[i] = pack(col); glyphA[i] = a * aBase * dimOf((c + 0.5) * cw, (r + 0.5) * ch); glyphCode[i] = g.charCodeAt(0);
      },
      /* light falling on the pond: open cells glow, and whatever is there already takes on its colour */
      halo(x, y, r, col, a) {
        const X = fx + (fc * x - fs * y) * U, Y = fy + (fs * x + fc * y) * U, R = r * cw;
        const k0 = Math.max(0, Math.floor((X - R) / cw)), k1 = Math.min(cols - 1, Math.floor((X + R) / cw)), r0 = Math.max(0, Math.floor((Y - R) / ch)), r1 = Math.min(rows - 1, Math.floor((Y + R) / ch));
        const mix2 = (n, u) => pack(mixC([n >> 16, (n >> 8) & 255, n & 255], col, u));
        for (let q = r0; q <= r1; q++) for (let c = k0; c <= k1; c++) {
          const px = (c + 0.5) * cw, py = (q + 0.5) * ch, u = 1 - Math.hypot(px - X, py - Y) / R;
          if (u <= 0) continue;
          const l = u * u * a * aBase * dimOf(px, py), i = q * cols + c;
          if (l < 0.015) continue;
          if (!tileA[i] && !glyphA[i]) touched.push(i);
          if (tileA[i] > 0) { tileRGB[i] = mix2(tileRGB[i], Math.min(0.85, l * 1.1)); tileA[i] = Math.min(1, tileA[i] + l * 0.6); } else { tileRGB[i] = pack(col); tileA[i] = l * 0.62; }
          if (glyphA[i] > 0) { glyphRGB[i] = mix2(glyphRGB[i], Math.min(0.9, l * 1.4)); glyphA[i] = Math.min(1, glyphA[i] + l * 0.7); }
        }
      },
      /* one bright cell */
      spark(x, y, g, col, ink, a) {
        const X = fx + (fc * x - fs * y) * U, Y = fy + (fs * x + fc * y) * U, c = Math.floor(X / cw), r = Math.floor(Y / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows) return;
        if (!tileA[i] && !glyphA[i]) touched.push(i);
        const d = dimOf(X, Y) * aBase;
        tileRGB[i] = pack(col); tileA[i] = Math.max(tileA[i], a * d); glyphRGB[i] = pack(ink); glyphA[i] = Math.max(0.4, a) * d; glyphCode[i] = g.charCodeAt(0);
        tintRGB[i] = pack(col); tintA[i] = a * 0.8 * d;
      },
      /* one cell: a small soft bead on the animal's own colour; `bare` is that colour where there is no body under it, `clear` says the eye always stands off the body */
      eye(x, y, bare, clear) {
        const c = Math.floor((fx + (fc * x - fs * y) * U) / cw), r = Math.floor((fy + (fs * x + fc * y) * U) / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows) return;
        if (!tileA[i] && !glyphA[i]) touched.push(i);
        const dim = dimOf((c + 0.5) * cw, (r + 0.5) * ch);
        if (clear || tileA[i] < 0.5 * aBase * dim) { tileRGB[i] = pack(bare); tileA[i] = aBase * dim; }
        bead(i, aBase * dim);
      }
    };
    function drawCreature(f, dimAt) {
      const kind = f.sp, depth = lerp(f.depth, 1, f.rise * 0.85), high = kind.high ? kind.high(f) : 0, lift = kind.lift || 3;
      still = dry() || layer(f) >= 2;
      dimOf = dimAt; aBase = (P.dark ? 0.88 : 0.94) * (0.6 + 0.4 * depth) * f.seen;
      U = f.L0 * K * (1 + 0.14 * high);
      const face = kind.face ? kind.face(f) : f.a;
      fx = headX(f); fy = headY(f) - (kind.bob ? kind.bob(f, t) * K : 0); fc = Math.cos(face); fs = Math.sin(face);
      /* the higher above the water, the farther off and the fainter the shadow */
      castC = 1 + Math.round(depth * 2 + high * lift * 9 / cw); castR = 1 + Math.round(depth + high * lift * 9 / cw);
      if (kind.afloat) castC = castR = 1;
      castA = (P.dark ? 0.55 : 0.22) * (0.5 + 0.5 * depth) * (1 - 0.35 * high) * f.seen;
      kind.draw(f, pen, P.creatures[kind.name][f.scheme], P);
    }

    /* ── a touch ── */
    const water = (x, y) => !paused && !reduce && x >= 0 && x <= vw && y >= 0 && y <= vh;
    /* Those near (x, y) dart away; a moment later the two nearest come back to look, one from either side. */
    function startle(x, y, reach, curious = 2) {
      const near = fish.slice(0, count()).map(f => ({ f, d: Math.hypot(headX(f) - x, headY(f) - y), hx: headX(f), hy: headY(f) })).sort((a, b) => a.d - b.d);
      near.forEach(({ f, d, hx, hy }, i) => {
        /* some do something else than flee */
        if (d < reach && f.sp && f.sp.alarm) f.sp.alarm(f, t + d / (900 * K), t);
        else if (d < reach) { f.flee = Math.max(f.flee, 1 - d / reach * 0.7); f.fleeA = Math.atan2(hy - y, hx - x); }
        if (i < curious) { f.seekX = x + (i ? 1 : -1) * 34 * K; f.seekY = y; f.seekFrom = t + 1.3 + i * 0.5; f.seekUntil = f.seekFrom + 3.5; }
      });
    }
    /* What a click does is up to the animal: a ripple in the water, unless it brings an effect of its own (creatures.js). */
    function touch(x, y) {
      if (!water(x, y)) return false;
      const kind = nearest(x, y);
      if (kind && kind.effect) {
        if (effects.length >= 4) effects.shift();
        effects.push({ sp: kind, x, y, born: t, seed: Math.round(x) * 31 + Math.round(y) * 17 });
        if (kind.effect.calls) {
          /* it draws them near: each to its own side of the spot */
          fish.slice(0, count()).filter(f => f.sp === kind).map(f => ({ f, d: Math.hypot(headX(f) - x, headY(f) - y) })).sort((a, b) => a.d - b.d).slice(0, kind.effect.calls)
            .forEach(({ f }, i) => { const a = i * 2.1 + x; f.seekX = x + Math.cos(a) * 118 * K; f.seekY = y + Math.sin(a) * 118 * K; f.seekFrom = t + 0.3 + i * 0.25; f.seekUntil = f.seekFrom + 5; });
        } else startle(x, y, (kind.effect.reach || 330) * K, kind.effect.curious);
        return true;
      }
      /* three rings, one after the other, and a crown of drops that make small rings of their own */
      const k = K, seed = Math.round(x) * 31 + Math.round(y) * 17 + Math.round(t * 1000);
      for (let j = 0; j < 3; j++) rings.push({ x, y, born: t + j * 0.42, k: k * (1.25 - j * 0.2), small: false, bold: 1.5 - j * 0.25 });
      while (rings.length > 60) rings.shift();
      stamp(x, y, 4, 0.9);
      for (let j = 0; j < 7; j++) {
        const a = (j + h2(seed, j) * 0.7) / 7 * Math.PI * 2, d = (34 + 34 * h2(seed, j + 20)) * k;
        drops.push({ x0: x, y0: y, x1: x + Math.cos(a) * d, y1: y + Math.sin(a) * d, born: t + j * 0.012, dur: 0.36 + 0.16 * h2(seed, j + 40), k });
      }
      startle(x, y, 280 * k);
      return true;
    }
    function drawEffects(dimAt, over) {
      for (const e of effects) {
        const kind = e.sp;
        if (!!kind.effect.over !== over) continue;
        still = dry() || kind.layer >= 2;
        dimOf = dimAt; aBase = P.dark ? 0.9 : 0.96; U = kind.effect.size * K; fx = e.x; fy = e.y; fc = 1; fs = 0;
        castC = castR = 1; castA = P.dark ? 0.5 : 0.2;
        kind.effect.draw(e, t - e.born, pen, P);
      }
    }
    /* Drops in flight: the shadow parts from the drop and closes in again as it lands. */
    function rasterDrops() {
      for (const d of drops) {
        const u = (t - d.born) / d.dur;
        if (u < 0 || u >= 1) continue;
        const x = lerp(d.x0, d.x1, u), y = lerp(d.y0, d.y1, u), hh = 4 * u * (1 - u);
        const c = Math.floor(x / cw), r = Math.floor(y / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        if (!tileA[i] && !glyphA[i]) touched.push(i);
        glyphRGB[i] = pack(P.dot); glyphA[i] = 0.9; glyphCode[i] = (hh > 0.4 ? "o" : ".").charCodeAt(0);
        const sc = Math.round(hh * 3), sr = Math.round(hh * 2), si = (r + sr) * cols + (c + sc);
        if ((sc || sr) && r + sr < rows && c + sc < cols) shade[si] = Math.max(shade[si], P.dark ? 0.35 : 0.18);
      }
    }
    /* Rings spreading from the dip: the first drawn with glyphs along the ring, a fainter second one behind it. A landing drop or pellet makes one small ring. */
    function ringAt(px, py) {
      let best = null;
      for (const g of rings) {
        const age = t - g.born, life = 1 - age / (g.tiny ? 0.7 : g.small ? DROP_LIFE : RING_LIFE);
        if (life <= 0 || age < 0) continue;
        const dx = px - g.x, dy = py - g.y, d = Math.hypot(dx, dy);
        for (let j = 0; j < (g.small ? 1 : 2); j++) {
          const ag = age - j * 0.38;
          if (ag <= 0) continue;
          const R = (g.small ? ag * 34 + 4 : ag * 74 + 26) * g.k;
          if (Math.abs(d - R) > cw * (g.bold && !j ? 1.05 : 0.62)) continue;
          const a = life ** 1.5 * (j ? 0.32 : g.tiny ? 0.28 : g.small ? 0.45 : 0.62) * (g.bold || 1);
          if (!best || a > best.a) best = { a, g: j || g.tiny ? "\u00b7" : lineGlyph(-dy, dx) };
        }
      }
      return best;
    }

    /* ── fish food ── */
    /* A handful tossed at (x, y): ten or so pellets spray out from the hand and land around it. */
    function feed(x, y) {
      if (!water(x, y)) return false;
      const k = K, seed = (Math.round(t * 1000) * 7919) ^ (Math.round(x) * 31 + Math.round(y) * 17);
      const sp = nearest(x, y), own = sp && sp.food;
      const n = own ? own.count : 10 + Math.floor(h2(seed, 1) * 5), wide = own ? own.spread : 1;
      for (let j = 0; j < n; j++) {
        const a = h2(seed, j * 3 + 2) * Math.PI * 2, d = (12 + 46 * Math.sqrt(h2(seed, j * 3 + 3))) * k * wide;
        const tx = clamp(x + Math.cos(a) * d, 6, vw - 6), ty = clamp(y + Math.sin(a) * d * 0.8, 6, vh - 6);
        const born = t + j * 0.012, dur = 0.28 + 0.2 * h2(seed, j * 3 + 4);
        food.push({ sp, x0: x, y0: y, x: tx, y: ty, born, land: born + dur, seed: seed + j * 131, landed: false, eaten: -1, claim: 0 });
      }
      while (food.length > 90) food.shift();
      return true;
    }
    function stepFood(dt) {
      for (const p of food) {
        if (p.sp) {
          /* another animal's food moves in its own way */
          if (!p.landed && t >= p.land) { p.landed = true; p.hx = p.x; p.hy = p.y; if (!p.sp.food.air) rings.push({ x: p.x, y: p.y, born: t, k: K * 0.45, small: true, tiny: true }); }
          if (p.landed && p.eaten < 0) { p.sp.food.move(p, t - p.land, dt, K); p.x = clamp(p.x, 8, vw - 8); p.y = clamp(p.y, 8, vh - 8); }
          continue;
        }
        if (!p.landed && t >= p.land) { p.landed = true; rings.push({ x: p.x, y: p.y, born: t, k: K * 0.45, small: true, tiny: true }); stamp(p.x, p.y, 1, 0.25); }
        /* a floating pellet drifts a little on the surface */
        if (p.landed && p.eaten < 0) { p.x += Math.sin(t * 0.6 + p.seed) * 2.4 * K * dt; p.y += Math.cos(t * 0.45 + p.seed * 1.3) * 1.6 * K * dt; }
      }
      for (let j = food.length - 1; j >= 0; j--) {
        const p = food[j];
        if ((p.eaten >= 0 && t - p.eaten > 0.05) || (p.landed && t - p.land > FLOAT + SINKING)) food.splice(j, 1);
      }
      for (let j = bubbles.length - 1; j >= 0; j--) if (t - bubbles[j].born > 0.75) bubbles.splice(j, 1);
    }
    /* the pencil for the other foods: characters and small blocks, placed freely, with a little shadow */
    const crumb = {
      a: 1,
      text(x, y, g, col, a = 1, size = 1) {
        ctx.font = `600 ${(ch * 0.82 * size).toFixed(1)}px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.globalAlpha = a * this.a; ctx.fillStyle = css(pack(col)); ctx.fillText(g, x, y);
      },
      block(x, y, w, h, col, a = 1, lift = 0) {
        const px = v => Math.round(v * dpr) / dpr, X = px(x - w * cw / 2), Y = px(y - h * ch / 2);
        if (lift) { ctx.globalAlpha = a * this.a * (P.dark ? 0.5 : 0.18); ctx.fillStyle = P.dark ? "#000" : css(pack(mul(P.water, 0.45))); ctx.fillRect(px(X + lift * cw), px(Y + lift * ch), px(w * cw), px(h * ch)); }
        ctx.globalAlpha = a * this.a; ctx.fillStyle = css(pack(col)); ctx.fillRect(X, Y, px(w * cw), px(h * ch));
      }
    };
    /* A pellet is a small warm-brown block with a lighter top edge and a shadow on the water. In the air it is bigger and its shadow lags behind. */
    function drawFood() {
      if (!food.length && !bubbles.length) return;
      const px = v => Math.round(v * dpr) / dpr;
      const body = css(pack(P.food)), top = css(pack(mixC(P.food, [255, 236, 200], 0.35))), shadow = P.dark ? "#000" : css(pack(mul(P.water, 0.5)));
      const pw = cw * 0.62, ph = ch * 0.48;
      for (const p of food) {
        if (t < p.born || p.eaten >= 0) continue;
        if (p.sp) {
          const u = clamp((t - p.born) / (p.land - p.born), 0, 1), age = Math.max(0, t - p.land);
          crumb.a = 1 - clamp((age - FLOAT) / SINKING, 0, 1);
          p.sp.food.draw(p, u < 1 ? lerp(p.x0, p.x, u) : p.x, u < 1 ? lerp(p.y0, p.y, u) : p.y, t, crumb, P);
          continue;
        }
        let x = p.x, y = p.y, hh = 0, a = 1, big = 1;
        if (!p.landed) { const u = clamp((t - p.born) / (p.land - p.born), 0, 1); x = lerp(p.x0, p.x, u); y = lerp(p.y0, p.y, u); hh = 4 * u * (1 - u); big = 1 + 0.9 * (1 - u); }
        else {
          const age = t - p.land;
          a = 1 - clamp((age - FLOAT) / SINKING, 0, 1);
          /* bobs as it lands */
          hh = age < 0.3 ? 0.25 * Math.sin(age / 0.3 * Math.PI) : 0;
        }
        const w = pw * big, h = ph * big, X = px(x - w / 2), Y = px(y - h / 2);
        ctx.globalAlpha = a * (P.dark ? 0.55 : 0.28);
        ctx.fillStyle = shadow;
        ctx.fillRect(px(X + pw * (0.7 + hh * 5)), px(Y + ph * (0.8 + hh * 4)), px(w), px(h));
        ctx.globalAlpha = a * (p.landed && t - p.land > FLOAT * 0.6 ? 0.85 : 1);
        ctx.fillStyle = body;
        ctx.fillRect(X, Y, px(w), px(h));
        ctx.fillStyle = top;
        ctx.fillRect(X, Y, px(w), px(Math.max(1, h * 0.34)));
      }
      /* a gulp leaves bubbles: o, then °, then a dot */
      if (bubbles.length) {
        ctx.font = `600 ${Math.round(ch * 0.74)}px ${MONO}`;
        ctx.fillStyle = css(pack(P.dot));
        for (const b of bubbles) {
          const u = (t - b.born) / 0.75;
          if (u < 0 || u >= 1) continue;
          ctx.globalAlpha = 0.85 * (1 - u * u);
          ctx.fillText(u < 0.35 ? "o" : u < 0.7 ? "\u00b0" : "\u00b7", b.x, b.y - u * ch * 0.8);
        }
      }
      ctx.globalAlpha = 1;
    }

    /* Moves the drops, rings and effects on by one step. */
    function stepTouches() {
      for (let j = drops.length - 1; j >= 0; j--) {
        const d = drops[j];
        if (t - d.born < d.dur) continue;
        rings.push({ x: d.x1, y: d.y1, born: t, k: d.k, small: true });
        stamp(d.x1, d.y1, 1, 0.5);
        drops.splice(j, 1);
      }
      for (let j = rings.length - 1; j >= 0; j--) if (t - rings[j].born >= (rings[j].tiny ? 0.7 : rings[j].small ? DROP_LIFE : RING_LIFE)) rings.splice(j, 1);
      for (let j = effects.length - 1; j >= 0; j--) if (t - effects[j].born >= effects[j].sp.effect.life) effects.splice(j, 1);
    }

    /* One fixed step of the whole pond. */
    function advance(dt) {
      t += dt;
      step(dt * set.pace);
      stepTouches();
      stepFood(dt);
    }

    /* ── colours ── */
    function colors() {
      const c = opts.palette();
      const dark = !!c.dark, water = rgb(c.water), accent = rgb(c.accent), light = rgb(c.koiLight), black = rgb(c.koiDark), ink = rgb(c.ink);
      P = {
        dark, water, ink,
        white: dark ? light : mixC(light, [255, 255, 255], 0.4),
        red: dark ? mixC(accent, [232, 92, 52], 0.5) : mixC(accent, [214, 72, 34], 0.7),
        black: dark ? mixC(black, [0, 0, 0], 0.2) : black,
        eye: dark ? [16, 15, 14] : [30, 27, 24],
        /* fins read by value, as grey sharks do: lighter than dark water, darker than light water */
        fin: dark ? mixC(light, water, 0.25) : mixC(water, black, 0.34),
        dot: dark ? light : ink,
        food: dark ? [206, 142, 74] : [150, 92, 40]
      };
      const scheme = (red, white, black) => ({ red, white, black, fin: dark ? mixC(white, water, 0.25) : P.fin });
      P.koi = {
        course: scheme(P.red, P.white, P.black),
        vermilion: scheme([214, 58, 36], [246, 242, 234], [24, 22, 20]),
        gold: scheme([230, 164, 52], [222, 228, 232], [98, 74, 42]),
        sakura: scheme([238, 132, 128], [250, 240, 228], [66, 60, 70])
      };
      P.creatures = {};
      for (const s of mix) if (s) P.creatures[s.name] = s.colours(P);
    }

    function render() {
      for (const i of touched) { tileA[i] = 0; glyphA[i] = 0; tintA[i] = 0; }
      touched.length = 0;
      shade.fill(0);
      /* Koi fade under the title and ease back in around it: a clear space for the clock, and the letters take on their colour. */
      const box = opts.dim ? opts.dim() : null, pad = cw * 8;
      const dimClock = box ? (x, y) => {
        const d = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
        return 0.1 + 0.9 * sstep(0, pad, d);
      } : () => 1;
      /* a second, lighter clearing under the search and shortcuts, so their labels can be read */
      const veil = opts.veil ? opts.veil() : null;
      const dimAt = veil ? (x, y) => {
        const d = Math.hypot(Math.max(veil.left - x, 0, x - veil.right), Math.max(veil.top - y, 0, y - veil.bottom));
        return Math.min(dimClock(x, y), 0.22 + 0.78 * sstep(0, cw * 5, d));
      } : dimClock;
      ground.fill(0);
      const order = fish.filter(f => f.seen > 0).sort((a, b) => layer(a) - layer(b) || a.depth - b.depth);
      /* the scenery goes over what swims and under what sits, walks or flies */
      const sunk = dry() ? 0 : order.filter(f => layer(f) < 2).length;
      const draw = f => f.sp ? drawCreature(f, dimAt) : rasterize(f, dimAt);
      for (const f of order.slice(0, sunk)) draw(f);
      onGround = true; drawScenery(dimAt); onGround = false;
      drawEffects(dimAt, false);
      for (const f of order.slice(sunk)) draw(f);
      drawEffects(dimAt, true);
      if (place === "snow" && global.AsciiKoi.scenery) { stage(0, 0, 1, 0, 1, 1); global.AsciiKoi.scenery.snowfall(pen, P, { t, vw, vh, K }); }
      rasterDrops();

      const picture = painted ? brushed() : null;
      if (picture) {
        /* the painter's picture, pixel for pixel, then the state the food draws in */
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.drawImage(picture, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
      } else byHand();
      drawFood();
      ctx.globalAlpha = 1;
    }

    /* The water's own mark on an open cell: a ring, a wake, the caustic net or a spark. Returns how strong it is (0 for none); the glyph is left in MARK. */
    let MARK = "";
    function mark(i, c, r, x, y) {
      if (dry()) return 0;
      if (rings.length) { const g = ringAt(x, y); if (g) { MARK = g.g; return g.a; } }
      const w = wake[i];
      if (w > 0.03) { MARK = w > 0.25 ? ":" : "\u00b7"; return Math.min(0.5, w * 1.2); }
      if (place !== "under") {
        /* the surface from above: long low wavelets sliding by, and a glint here and there */
        const far = place === "sky" ? 0.6 : 1, s = noise((x + t * 9) / (74 * far), (y + 5 * Math.sin(x / 90 + t * 0.5)) / (10.5 * far), 23) * 0.7 + noise((x - t * 6) / 150, y / 46, 5) * 0.3;
        if (s > 0.665) { MARK = s > 0.76 ? "~" : "-"; return Math.min(0.34, 0.1 + (s - 0.665) * 1.7) * (0.55 + 0.45 * far); }
        const h = h2(c, r), tw = Math.sin(t * 1.3 + h * 5000);
        if (h < 0.012 && tw > 0.55) { MARK = "+"; return (tw - 0.55) * 0.7 * far; }
        return 0;
      }
      /* the caustic net on open water, as faint strokes that drift and fold */
      const cl = caus(x, y);
      if (cl > 0.8) { MARK = cl > 0.94 ? "~" : cl > 0.87 ? "-" : "\u00b7"; return (cl - 0.8) * 1.3; }
      const h = h2(c, r);
      if (h < 0.022) { MARK = "\u00b7"; return 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 0.9 + h * 900)); }
      return 0;
    }

    /* The cells handed to the painter: the water's marks go into arrays, where the other way draws them straight onto the canvas. */
    function brushed() {
      for (let r = 0, i = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++, i++) {
          const a = tileA[i] > 0 || glyphA[i] > 0 ? 0 : mark(i, c, r, c * cw + cw / 2, r * ch + ch / 2);
          markA[i] = a;
          if (a > 0) markCode[i] = MARK.charCodeAt(0);
        }
      }
      return brush.paint(cells, pack(P.water), P.dark ? 0 : pack(mul(P.water, 0.55)), pack(P.dot));
    }

    /* The cells painted by the pond itself, one canvas call each. */
    function byHand() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = css(pack(P.water));
      ctx.fillRect(0, 0, vw, vh);
      ctx.font = `600 ${Math.round(ch * 0.74)}px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const dot = css(pack(P.dot)), shadeFill = P.dark ? "#000" : css(pack(mul(P.water, 0.55)));
      /* cell edges land on whole device pixels, so tiles stay crisp at any zoom */
      const snap = v => Math.round(v * dpr) / dpr, gap = cw * 0.05;
      /*
       * Every rectangle first, then every glyph. Each glyph stays inside its own cell, so the picture is the
       * same as drawing cell by cell, but the GPU gets a few long runs of one kind instead of thousands of switches.
       */
      ctx.fillStyle = shadeFill;
      for (let i = 0; i < shade.length; i++) {
        if (!(shade[i] > 0)) continue;
        const x = (i % cols) * cw, y = ((i / cols) | 0) * ch;
        ctx.globalAlpha = shade[i]; ctx.fillRect(snap(x), snap(y), snap(x + cw) - snap(x), snap(y + ch) - snap(y));
      }
      let fill = -1;
      for (const i of touched) {
        if (!(tileA[i] > 0)) continue;
        const x = (i % cols) * cw, y = ((i / cols) | 0) * ch, x0 = snap(x + gap), y0 = snap(y + gap);
        if (tileRGB[i] !== fill) { fill = tileRGB[i]; ctx.fillStyle = css(fill); }
        ctx.globalAlpha = tileA[i]; ctx.fillRect(x0, y0, snap(x + cw - gap) - x0, snap(y + ch - gap) - y0);
      }
      ctx.fillStyle = dot;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c, x = c * cw + cw / 2, y = r * ch + ch / 2;
          if (tileA[i] > 0 || glyphA[i] > 0) continue;
          const a = mark(i, c, r, x, y);
          if (a > 0) { ctx.globalAlpha = a; ctx.fillText(MARK, x, y); }
        }
      }
      fill = -1;
      for (const i of touched) {
        if (!(glyphA[i] > 0) || glyphCode[i] === 32) continue;
        if (glyphRGB[i] !== fill) { fill = glyphRGB[i]; ctx.fillStyle = css(fill); }
        ctx.globalAlpha = glyphA[i]; letter(ctx, glyphCode[i], (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2, cw);
      }
    }

    /* From scratch: the shoal, then a few seconds of swimming so it starts in natural curves. */
    function reset() {
      settle();
      makeFish();
      padKey = ""; layPads(); tracks = [];
      effects.length = rings.length = drops.length = food.length = bubbles.length = 0;
      wake.fill(0); wakeTmp.fill(0);
      t = 0;
      const n = count();
      fish.forEach((f, i) => { f.seen = i < n ? 1 : 0; });
      for (let j = 0; j < 90; j++) { t += 1 / 30; step(1 / 30); }
      simT = 0; planAt = 0;
    }

    /* Film mode: the pond at film time T, stepped forward in fixed steps; the same T always gives the same frame. draw = false only steps it. */
    function seek(T, draw = true) {
      if (!fish.length || T < simT - 1e-6) reset();
      while (simT + STEP <= T + 1e-6) {
        simT += STEP;
        while (planAt < plan.length && plan[planAt].at <= simT + 1e-6) plan[planAt++].fn();
        advance(STEP);
      }
      if (draw) render();
    }

    /*
     * Live mode: one animation frame. The pond moves at the display's rate.
     * While something is happening (a touch, food, a koi darting off or coming
     * back to look) it draws a frame at most every 12 ms: a 60 Hz screen gets
     * every frame, a 120 Hz screen every other one. Left alone the koi only
     * drift, a character cell changes a few times a second, and a frame every
     * 30 ms shows the same pond for half the work: a new tab stays open far
     * longer than anyone plays with it. A slow machine simply gets fewer
     * frames from the browser; the time a draw call takes is no guide, as it
     * includes waiting for the GPU to finish the frame before.
     */
    const SETTLE = 2000;
    let last = 0, drawn = 0, stirred = -SETTLE, running = false, dirty = true;
    const lively = () => effects.length > 0 || drops.length > 0 || rings.length > 0 || food.length > 0 || bubbles.length > 0 ||
      fish.some(f => f.seen > 0 && (f.flee > 0.02 || f.kick > 0.02 || (t > f.seekFrom && t < f.seekUntil)));
    function frame(now) {
      if (!running) return;
      requestAnimationFrame(frame);
      const [busy, calm] = power();
      /* saving power: between frames it does nothing at all, not even swim */
      if (busy > 12 && !dirty && now - drawn < (now - stirred < SETTLE ? busy : calm) - 4) return;
      const dt = Math.min(busy > 12 ? 0.11 : 0.05, (now - last) / 1000 || 0);
      last = now;
      const moving = !paused && !reduce;
      if (moving && dt > 0) for (let n = Math.ceil(dt / 0.05), j = 0; j < n; j++) advance(dt / n);
      if (!moving && !dirty) return;
      /* full rate for two seconds after the last of it, so the water has settled before the pond slows */
      if (lively()) stirred = now;
      if (now - drawn < (now - stirred < SETTLE ? busy : calm) - (busy > 12 ? 4 : 0) && !dirty) return;
      dirty = false;
      drawn = now;
      render();
    }

    return {
      size(w, h) { size(w, h); colors(); dirty = true; },
      colors() { colors(); dirty = true; },
      reset,
      start() {
        reset();
        running = true;
        requestAnimationFrame(now => { last = now; frame(now); });
      },
      stop() { running = false; },
      /* for a page that takes the pond away again: stop, and give back the graphics card */
      dispose() { running = false; brush?.free(); },
      seek,
      /* film events: at simulation time `at`, run fn */
      at(at, fn) { plan.push({ at, fn }); plan.sort((a, b) => a.at - b.at); return this; },
      touch: (x, y) => touch(x, y),
      feed: (x, y) => feed(x, y),
      pause(v) { paused = v === undefined ? !paused : !!v; dirty = true; return paused; },
      get paused() { return paused; },
      /* creatures: change which animals are in the pond; "koi" is the koi */
      animals(names) {
        mix = speciesOf(names);
        if (vw) { colors(); reset(); }
        dirty = true;
      },
      /* change settings as the pond runs: { amount, size, scene, pace, cell, off, scenery, power } */
      adjust(changes) {
        const cell = set.cell, sharp = power()[2];
        Object.assign(set, changes);
        if (vw) {
          if (set.cell !== cell || power()[2] !== sharp) { size(vw, vh); colors(); } else scale();
          settle(); dress();
        }
        dirty = true;
      },
      /* how many animals the pond holds now */
      get count() { return fish.slice(0, count()).reduce((n, f) => n + (f.sp && f.sp.swarm || 1), 0); },
      get time() { return t; },
      /* whether the graphics card is painting the cells */
      get gpu() { return painted && brush.ready; },
      /* for tests: the koi and the food */
      get fish() { return fish; },
      get food() { return food; },
      render() { render(); },
      /* The colour of the koi under canvas point (x, y), as [r, g, b, weight], or null: the title takes it on. */
      tint(x, y) {
        const c = Math.floor(x / cw), r = Math.floor(y / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows || !(tintA[i] > 0)) return null;
        const n = tintRGB[i];
        return [n >> 16, (n >> 8) & 255, n & 255, tintA[i]];
      },
      /* The water's light at canvas point (x, y), 0 to 1, from the caustic net: the title catches it as it plays over. */
      light: (x, y) => caus(x, y)
    };
  }

  /*
   * A word drawn in character cells like the koi. The letters are sampled from
   * the real font outline. A cell the outline crosses gets a stroke along it
   * (| / - \, from the coverage gradient), moved a little toward the ink, so
   * the contour reads as one clean line; a cell inside a stroke is a tile with
   * a glyph pressed into it in the water's colour. A koi passing under takes
   * the cell to its colour, and where the caustic net crosses, the cell
   * brightens. A blurred glow canvas behind the letters carries that light.
   * New cells flicker through random glyphs and settle into the word; when the
   * text changes (the clock ticks), only the cells that changed flicker.
   *
   * spec() returns { text, font, cw, ch, maxW, tone, edge, glow }. look.tint(x, y)
   * and look.light(x, y) give the koi colour and the water's light under a cell
   * centre, in viewport pixels (a full-window pond's own). The colours are read from CSS:
   * --title-from, --title-to (left to right), --title-glow and --pond.
   */
  function AsciiMark(canvas, spec, look = {}) {
    const ctx = canvas.getContext("2d");
    const NOISE = "/\\|=+*%#@", EDGE = " |/-\\";
    let cols = 0, rows = 0, cw = 6, ch = 8, cov = null, born = null, edge = null, ex = null, ey = null;
    let tone = 1, glowK = 0, ready = false, dpr = 1, glow = null, gctx = null, gimg = null;
    /* the glyphs of one frame, drawn after the tiles */
    const Q = { g: [], x: [], y: [], a: [], f: [] };
    async function build(now) {
      const o = spec();
      cw = o.cw; ch = o.ch; tone = o.tone || 1; glowK = o.glow || 0;
      try { await document.fonts.load(o.font, o.text); } catch (e) { /* draw with the fallback font */ }
      const m = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      m.font = o.font;
      const met = m.measureText(o.text);
      const asc = Math.ceil(met.actualBoundingBoxAscent), desc = Math.ceil(met.actualBoundingBoxDescent);
      const left = Math.ceil(met.actualBoundingBoxLeft), tw = Math.ceil(met.actualBoundingBoxLeft + met.actualBoundingBoxRight);
      const pad = Math.ceil(asc * 0.05), mw = Math.max(1, tw + pad * 2), mh = Math.max(1, asc + desc + pad * 2);
      m.canvas.width = mw; m.canvas.height = mh;
      m.font = o.font; m.fillStyle = "#000";
      m.fillText(o.text, pad + left, pad + asc);
      const data = m.getImageData(0, 0, mw, mh).data;
      const s = Math.min(1, o.maxW / mw);
      const nc = Math.ceil(mw * s / cw), nr = Math.ceil(mh * s / ch);
      /* a window with no width yet (a hidden or prerendered tab): nothing to draw until it is resized */
      if (!nc || !nr) { ready = false; return; }
      const next = new Float32Array(nc * nr);
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        let a = 0;
        for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
          const px = Math.min(mw - 1, ((c + (i + 0.5) / 3) * cw / s) | 0), py = Math.min(mh - 1, ((r + (j + 0.5) / 3) * ch / s) | 0);
          a += data[(py * mw + px) * 4 + 3];
        }
        next[r * nc + c] = a / (9 * 255);
      }
      /* the same grid: only cells that changed settle again */
      if (cov && nc === cols && nr === rows) for (let i = 0; i < next.length; i++) { if (Math.abs(next[i] - cov[i]) > 0.08) born[i] = now; }
      else born = new Float32Array(nc * nr).fill(now);
      cols = nc; rows = nr; cov = next;
      /* the outline: a stroke by the direction of the coverage gradient; thin serif hairlines keep theirs down to 6 % coverage */
      edge = null;
      if (o.edge) {
        edge = new Uint8Array(cols * rows); ex = new Float32Array(cols * rows); ey = new Float32Array(cols * rows);
        const at = (c, r) => c < 0 || r < 0 || c >= cols || r >= rows ? 0 : cov[r * cols + c];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = r * cols + c, v = cov[i];
          if (v < 0.06 || v >= 0.62) continue;
          const gx = (at(c + 1, r - 1) + 2 * at(c + 1, r) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c - 1, r) - at(c - 1, r + 1)) / cw;
          const gy = (at(c - 1, r + 1) + 2 * at(c, r + 1) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c, r - 1) - at(c + 1, r - 1)) / ch;
          const n = Math.hypot(gx, gy);
          if (n * Math.min(cw, ch) < 0.4) continue;
          let a = Math.atan2(gy, gx) * 180 / Math.PI;
          if (a < 0) a += 180;
          edge[i] = a < 22.5 || a >= 157.5 ? 1 : a < 67.5 ? 2 : a < 112.5 ? 3 : 4;
          const k = (0.5 - v) * 0.7;
          ex[i] = gx / n * k * cw; ey[i] = gy / n * k * ch;
        }
      }
      dpr = Math.min(4, global.devicePixelRatio || 1);
      canvas.width = Math.round(cols * cw * dpr); canvas.height = Math.round(rows * ch * dpr);
      canvas.style.width = cols * cw + "px"; canvas.style.height = rows * ch + "px";
      /* the glow: one pixel per cell in the light the letters take on; CSS blurs it behind them */
      if (glowK && !glow) {
        glow = document.createElement("canvas");
        glow.className = "mark-glow"; glow.setAttribute("aria-hidden", "true");
        canvas.before(glow);
        gctx = glow.getContext("2d");
      }
      if (glow) {
        glow.width = cols; glow.height = rows; gimg = gctx.createImageData(cols, rows);
        glow.style.width = cols * cw + "px"; glow.style.height = rows * ch + "px";
      }
      ready = true;
    }
    function draw(now) {
      if (!ready) return;
      const cs = getComputedStyle(canvas);
      const from = rgb(cs.getPropertyValue("--title-from")), to = rgb(cs.getPropertyValue("--title-to")), water = cs.getPropertyValue("--pond").trim();
      const gv = parseFloat(cs.getPropertyValue("--title-glow")), gk = glowK * (isNaN(gv) ? 1 : gv);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cols * cw, rows * ch);
      if (glow) { glow.style.left = canvas.offsetLeft + "px"; glow.style.top = canvas.offsetTop + "px"; gimg.data.fill(0); }
      ctx.font = `700 ${(ch * (edge ? 0.95 : 1.1)).toFixed(1)}px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const snap = v => Math.round(v * dpr) / dpr, gap = cw * 0.06, G = gimg ? gimg.data : null, tick = Math.floor(now * 24);
      /* where each cell is on screen, to find the koi under it */
      const box = look.tint || look.light ? canvas.getBoundingClientRect() : null, sx = box ? box.width / (cols * cw) : 1, sy = box ? box.height / (rows * ch) : 1;
      /* the tiles are drawn as they come and the glyphs queued, then drawn in one run (as in the pond) */
      let n = 0;
      const glyph = (g, x, y, a, fill) => { Q.g[n] = g; Q.x[n] = x; Q.y[n] = y; Q.a[n] = a; Q.f[n] = fill; n++; };
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c, v = cov[i], e = edge ? edge[i] : 0;
        if (v < (e ? 0.06 : 0.12)) continue;
        const h = h2(c + 7, r + 3), x = c / cols, age = now - born[i], settle = 0.15 + h * 0.95;
        if (age < 0) continue;
        if (age < settle) {
          glyph(NOISE[(h2(i, tick) * NOISE.length) | 0], c * cw + cw / 2, r * ch + ch / 2, tone * (0.25 + 0.5 * (age / settle)), css(pack(mixC(from, to, x))));
          continue;
        }
        const px = box ? box.left + (c + 0.5) * cw * sx : 0, py = box ? box.top + (r + 0.5) * ch * sy : 0;
        const k = look.tint && look.tint(px, py), w = k ? Math.min(1, k[3] * 1.15) : 0;
        const l = look.light ? clamp((look.light(px, py) - 0.72) / 0.28, 0, 1) : 0, L = l * l * (3 - 2 * l);
        const col = from.map((f, j) => {
          let n = f + (to[j] - f) * x;
          if (k) n += (k[j] - n) * w;
          return n + (255 - n) * 0.45 * L;
        });
        const fill = css(pack(col));
        if (e) glyph(EDGE[e], c * cw + cw / 2 + ex[i], r * ch + ch / 2 + ey[i], tone * Math.min(1, 0.5 + v + 0.3 * L), fill);
        else if (v >= 0.62) {
          /* inside a stroke: a tile like the koi's, with a glyph pressed into it in the water's colour */
          ctx.globalAlpha = tone * (0.68 + 0.27 * Math.min(1, (v - 0.62) / 0.3) + 0.1 * w + 0.12 * L);
          ctx.fillStyle = fill;
          const x0 = snap(c * cw + gap), y0 = snap(r * ch + gap);
          ctx.fillRect(x0, y0, snap((c + 1) * cw - gap) - x0, snap((r + 1) * ch - gap) - y0);
          glyph(v > 0.9 ? (h < 0.5 ? "#" : "@") : "%", c * cw + cw / 2, r * ch + ch / 2, 0.24 * tone, water);
        } else glyph(v > 0.32 ? "+" : ":", c * cw + cw / 2, r * ch + ch / 2, tone * 0.85, fill);
        if (G) {
          const q = i * 4, ga = gk * tone * (v >= 0.62 ? 1 : v) * (0.16 + 0.6 * w + 0.32 * L);
          G[q] = col[0]; G[q + 1] = col[1]; G[q + 2] = col[2]; G[q + 3] = Math.min(255, ga * 255);
        }
      }
      let fill = "";
      for (let j = 0; j < n; j++) {
        if (Q.f[j] !== fill) { fill = Q.f[j]; ctx.fillStyle = fill; }
        ctx.globalAlpha = Q.a[j]; ctx.fillText(Q.g[j], Q.x[j], Q.y[j]);
      }
      ctx.globalAlpha = 1;
      if (glow) gctx.putImageData(gimg, 0, 0);
    }
    return { build, draw, get glow() { return glow; }, get size() { return { w: cols * cw, h: rows * ch }; } };
  }

  global.AsciiKoi = { createPond, AsciiMark, seeded, species: {}, kit: { clamp, sstep, lerp, h2, noise, mixC, mul } };
})(typeof window !== "undefined" ? window : globalThis);

/*
 * The other animals of the pond: butterfly, dragonfly, frog, crab, jellyfish,
 * crane, duck, turtle, firefly, fox and dragon. Each is drawn by the koi's engine (pond.js) from sculpted
 * outlines, so it gets the same cells, light, shadow and clock tint.
 *
 * An animal gives: its size and pace, how it moves (`move` returns its speed)
 * and how it is drawn (`draw`, back to front). `effect`, if any, is what a
 * click does in place of the ripple; `food` is what a right click throws to it;
 * `kinds` names its colours for the settings, in the order of `colours`. In its own frame x points ahead,
 * y to its right, and one unit is its length.
 *
 * The choice of animals follows ascii-animals (MIT, drewdi) and
 * ascii-animals-extension (Sushil Kumar); the drawing and movement are new.
 */
(function (global) {
  "use strict";
  const { species, kit: { clamp, sstep, lerp, h2, noise, mixC, mul } } = global.AsciiKoi;
  const TAU = Math.PI * 2, { sin, cos, abs, hypot, atan2, max, min, PI } = Math;

  /*
   * An outline through the given points, rounded off, kept as a grid of
   * distances to its edge: positive inside, so a cell can ask both whether it
   * is in the shape and how far in. `mirror` takes the right half, front to
   * back, and adds the left.
   */
  function outline(pts, mirror) {
    if (mirror) pts = pts.concat(pts.filter(p => p[1] > 0.0001).reverse().map(p => [p[0], -p[1]]));
    const n = pts.length, poly = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], d = pts[(i + 2) % n];
      for (let q = 0; q < 5; q++) {
        const u = q / 5, f = j => 0.5 * (2 * b[j] + (c[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * u * u * u);
        poly.push(f(0), f(1));
      }
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < poly.length; i += 2) { x0 = min(x0, poly[i]); x1 = max(x1, poly[i]); y0 = min(y0, poly[i + 1]); y1 = max(y1, poly[i + 1]); }
    const G = 72, sx = (G - 1) / (x1 - x0), sy = (G - 1) / (y1 - y0), grid = new Float32Array(G * G);
    for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) {
      const x = x0 + c / sx, y = y0 + r / sy;
      let best = Infinity, inside = false;
      for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
        const ax = poly[j], ay = poly[j + 1], bx = poly[i], by = poly[i + 1], dx = bx - ax, dy = by - ay;
        const u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        best = min(best, (x - ax - dx * u) ** 2 + (y - ay - dy * u) ** 2);
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      }
      grid[r * G + c] = (inside ? 1 : -1) * Math.sqrt(best);
    }
    return {
      x0, y0, x1, y1,
      at(x, y) {
        const gx = (x - x0) * sx, gy = (y - y0) * sy;
        if (gx < 0 || gy < 0 || gx > G - 1 || gy > G - 1) return -1;
        const c = min(G - 2, gx | 0), r = min(G - 2, gy | 0), u = gx - c, v = gy - r, i = r * G + c;
        return (grid[i] * (1 - u) + grid[i + 1] * u) * (1 - v) + (grid[i + G] * (1 - u) + grid[i + G + 1] * u) * v;
      }
    };
  }
  const oval = (rx, ry, x = 0, y = 0) => outline(Array.from({ length: 10 }, (_, i) => [x + rx * cos(i / 10 * TAU), y + ry * sin(i / 10 * TAU)]));
  const toward = (f, aim, rate, dt, most) => { f.turn = lerp(f.turn, clamp(aim * rate, -most, most), min(1, dt * 6)); f.a += f.turn * dt; };
  const both = fn => { fn(1); fn(-1); };

  /* ── butterfly ── */
  const FORE = outline([[0.03, 0.02], [0.15, 0.13], [0.29, 0.33], [0.37, 0.5], [0.34, 0.58], [0.23, 0.57], [0.1, 0.5], [-0.01, 0.4], [-0.07, 0.2], [-0.05, 0.02]]);
  const HIND = outline([[0.0, 0.02], [-0.02, 0.2], [-0.05, 0.36], [-0.15, 0.44], [-0.28, 0.4], [-0.38, 0.28], [-0.4, 0.16], [-0.28, 0.07], [-0.12, 0.02]]);
  const PETAL = outline([[0.1, 0], [0.24, 0.13], [0.5, 0.22], [0.8, 0.19], [1, 0]], true);
  const HEART = oval(0.2, 0.2);
  /* a flower opens where you click, petal by petal, and the nearest butterflies come to it */
  const flower = {
    size: 74, life: 8, calls: 4,
    draw(e, age, pen, P) {
      const hues = [[[240, 128, 150], [255, 206, 212]], [[250, 236, 226], [255, 214, 150]], [[172, 128, 226], [222, 200, 250]], [[244, 150, 72], [255, 216, 140]]];
      const [out, inn] = hues[e.seed % hues.length], shut = sstep(6.9, 8, age), turn = (e.seed % 7) * 0.2 + age * 0.03;
      const ring = (n, from, len, col) => {
        for (let j = 0; j < n; j++) {
          const u = clamp((age - from - j * 0.05) / 0.55, 0, 1), open = (1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2) * (1 - shut);
          if (u > 0 && open > 0.08) pen.shape(PETAL, 0, 0, turn + j / n * TAU, len * open, len * (0.55 + 0.45 * open), { round: 0.16, light: col, skin: (x, y, d) => d < 0.03 ? mul(out, 0.72) : mixC(inn, out, sstep(0.25, 0.85, x)) });
        }
      };
      ring(6, 0, 1, 0.84); ring(5, 0.3, 0.62, 1.06);
      const heart = clamp(age / 0.35, 0, 1) * (1 - shut);
      if (heart > 0.1) pen.shape(HEART, 0, 0, 0, heart, heart, { round: 0.15, skin: (x, y) => noise(x * 14, y * 14, e.seed) > 0.6 ? [188, 112, 34] : [250, 200, 70] });
    }
  };
  /* nectar: amber drops that glisten */
  const nectar = {
    count: 7, spread: 1.6,
    move(p, age, dt, K) { p.x += sin(age * 0.7 + p.seed) * 1.6 * K * dt; p.y += cos(age * 0.5 + p.seed) * 1.2 * K * dt; },
    draw(p, x, y, t, c) { c.block(x, y, 0.95, 0.5, [232, 150, 40], 1, 0.35); c.block(x, y, 0.6, 0.8, [246, 176, 58], 1); c.block(x - 2, y - 2, 0.24, 0.2, [255, 240, 196], 0.65 + 0.35 * sin(t * 3 + p.seed)); }
  };
  species.butterflies = {
    food: nectar, layer: 3, reach: 0.42, kinds: [["orange", "#ec8026"], ["blue", "#3480e2"], ["yellow", "#f6ce54"], ["pink", "#e26086"]],
    effect: flower,
    name: "butterflies", size: [100, 138], depth: [0.75, 1], speed: [34, 48], crowd: 0.62, space: 1.3, wander: 1.1,
    lift: 5, high: () => 0.8, bob: (f, t) => 7 * sin(t * 2.1 + f.seed) + 4 * sin(f.phase),
    colours: P => [
      { a: [236, 128, 38], b: [250, 176, 70], edge: [34, 26, 26], dot: [250, 244, 230] },
      { a: [52, 128, 226], b: [116, 196, 250], edge: [20, 26, 48], dot: [226, 240, 255] },
      { a: [246, 206, 84], b: [252, 232, 150], edge: [58, 42, 26], dot: [236, 110, 60] },
      { a: [226, 96, 134], b: [250, 176, 190], edge: [52, 24, 44], dot: [255, 240, 236] }
    ],
    move(f, dt, aim, urge) {
      /* a few quick beats, then a short glide with the wings held open */
      const gliding = urge < 0.2 && sin(f.phase * 0.09 + f.seed) > 0.45;
      f.open = lerp(f.open ?? 1, gliding ? 1 : 0, min(1, dt * 5));
      f.phase += dt * (8.5 + 9 * urge);
      toward(f, aim + 0.5 * sin(f.phase * 0.31 + f.seed), 1.6 + 4 * urge, dt, 1.2 + 3.5 * urge);
      return f.cruise * (1 + 3 * urge) * (0.85 + 0.3 * sin(f.phase));
    },
    draw(f, pen, C) {
      const up = (0.5 + 0.5 * sin(f.phase)) * (1 - f.open), span = cos(0.12 + 1.02 * up), light = 0.86 + 0.2 * span;
      const wing = (rootX, veins, hind) => (u, v, d) => {
        const ang = atan2(v, u - rootX), r = hypot(u - rootX, v);
        if (d < 0.052) { const k = Math.round(ang * 9 + 0.5); return d > 0.014 && d < 0.044 && abs(ang * 9 + 0.5 - k) < 0.24 ? C.dot : C.edge; }
        if (r > 0.13 && abs(sin(ang * veins)) < 0.17) return C.edge;
        if (hind && hypot(u + 0.23, v - 0.27) < 0.045) return C.edge;
        return mixC(C.b, C.a, sstep(0.08, 0.4, r));
      };
      const fore = { skin: wing(0, 5, false), light, round: 0.03 }, back = { skin: wing(0.02, 4, true), light: light * 0.94, round: 0.03 };
      both(s => pen.shape(HIND, -0.01, 0, s * 0.1 * up, 1, s * span, back));
      both(s => pen.shape(FORE, 0.01, 0, -s * 0.14 * up, 1, s * span, fore));
      both(s => { pen.line(0.16, s * 0.02, 0.3, s * 0.1, C.dot, 0.75); pen.line(0.3, s * 0.1, 0.35, s * 0.14, C.dot, 0.95); });
      pen.limb(0.15, 0, -0.24, 0, 0.034, 0.018, { c: C.edge });
    }
  };

  /* ── dragonfly ── */
  const BLADE = outline([[0, 0.0], [0.03, 0.1], [0.05, 0.3], [0.05, 0.46], [0.02, 0.54], [-0.03, 0.53], [-0.07, 0.42], [-0.08, 0.24], [-0.04, 0.06]]);
  const BLADE2 = outline([[0.02, 0.0], [0.03, 0.12], [0.04, 0.34], [0.01, 0.48], [-0.05, 0.48], [-0.11, 0.36], [-0.13, 0.18], [-0.07, 0.03]]);
  const HEAD = oval(0.055, 0.085), THORAX = oval(0.125, 0.082);
  /* gnats: a loose swarm of specks, wheeling round and round */
  const gnats = {
    air: true, count: 15, spread: 1.5,
    move(p, age, dt, K) { const s = p.seed, r = 8 + 9 * h2(s, 3), w = 2.4 + 2.6 * h2(s, 4); p.x = p.hx + cos(age * w + s) * r * K; p.y = p.hy + sin(age * w * 1.3 + s) * r * 0.7 * K; },
    draw(p, x, y, t, c, P) { c.block(x, y, 0.26, 0.2, P.dark ? [226, 222, 206] : [48, 46, 44], 0.95, 1.6); if (sin(t * 40 + p.seed) > 0) c.text(x, y - 3, "~", P.dark ? [180, 196, 202] : [120, 126, 130], 0.6, 0.6); }
  };
  species.dragonflies = {
    food: gnats, layer: 3, reach: 0.42, kinds: [["teal", "#2caac4"], ["red", "#d64230"], ["green", "#68ba50"], ["gold", "#e8ac3e"]],
    name: "dragonflies", size: [112, 150], depth: [0.75, 1], speed: [16, 24], crowd: 0.54, space: 1.25, wander: 0.9,
    lift: 7, high: () => 0.7, bob: (f, t) => 3 * sin(t * 3.1 + f.seed),
    colours: P => [
      { body: [44, 170, 196], band: [18, 62, 86], eye: [128, 226, 214], wing: P.dark ? [186, 222, 230] : [92, 132, 146] },
      { body: [214, 66, 48], band: [98, 24, 26], eye: [244, 140, 90], wing: P.dark ? [240, 214, 196] : [156, 112, 92] },
      { body: [104, 186, 80], band: [30, 74, 42], eye: [196, 232, 120], wing: P.dark ? [206, 230, 200] : [104, 138, 96] },
      { body: [232, 172, 62], band: [92, 56, 24], eye: [250, 214, 130], wing: P.dark ? [244, 226, 186] : [150, 124, 74] }
    ],
    make(f, r) { f.v = 0; f.next = r() * 3; f.goal = 0; },
    move(f, dt, aim, urge, w) {
      /* hangs in the air, picks a line, then darts along it */
      if (w.t > f.next) { f.goal = (h2(f.seed, Math.round(w.t * 10)) - 0.5) * 2.2; f.next = w.t + 1.6 + 2.6 * h2(f.seed + 1, Math.round(w.t * 10)); f.dart = w.t + 0.35; }
      const darting = w.t > (f.dart || 0) && w.t < (f.dart || 0) + 0.5;
      const near = darting ? 0 : f.goal; f.goal -= f.goal * min(1, dt * 3);
      toward(f, aim * (urge ? 1 : 0.4) + near, 2.5 + 5 * urge, dt, 2 + 4 * urge);
      f.v = lerp(f.v, darting ? 250 : f.cruise + 260 * urge, min(1, dt * (darting ? 9 : 3)));
      f.phase += dt * 34;
      return f.v;
    },
    draw(f, pen, C) {
      const beat = 0.09 * sin(f.phase), sweep = 0.16 * clamp(f.v / 250, 0, 1), curl = clamp(f.turn, -2, 2) * 0.05;
      const glass = {
        glass: pen.dark ? 0.4 : 0.46, ink: 0.7,
        skin: (u, v, d) => v > 0.41 && v < 0.475 && u > -0.01 ? C.band : d < 0.016 ? mixC(C.wing, C.band, 0.25) : C.wing
      };
      both(s => pen.shape(BLADE2, 0.13, s * 0.04, s * (0.2 + sweep - beat), 1, s, glass));
      both(s => pen.shape(BLADE, 0.21, s * 0.04, s * (-0.13 + sweep + beat), 1, s, glass));
      const seg = { skin: u => (u * 4) % 1 > 0.7 ? C.band : C.body };
      let x = 0.08, y = 0;
      for (let j = 0; j < 3; j++) {
        const nx = x - 0.21, ny = y + curl * (j + 1) * 0.6;
        pen.limb(x, y, nx, ny, 0.036 - j * 0.004, 0.031 - j * 0.003, seg); x = nx; y = ny;
      }
      pen.limb(x, y, x - 0.05, y, 0.036, 0.024, { c: C.band });
      pen.shape(THORAX, 0.17, 0, 0, 1, 1, { round: 0.08, skin: (u, v) => abs(abs(v) - 0.035) < 0.014 ? C.band : C.body });
      pen.shape(HEAD, 0.325, 0, 0, 1, 1, { round: 0.05, skin: (u, v) => abs(v) > 0.022 ? C.eye : C.band });
    }
  };

  /* ── frog ── */
  const FROG = outline([[0.37, 0], [0.345, 0.07], [0.27, 0.13], [0.18, 0.145], [0.08, 0.135], [-0.04, 0.155], [-0.16, 0.14], [-0.27, 0.085], [-0.33, 0.035], [-0.34, 0]], true);
  const WEB = outline([[-0.02, 0.0], [0.03, 0.045], [0.15, 0.1], [0.115, 0.045], [0.185, 0.02], [0.125, -0.02], [0.16, -0.075], [0.03, -0.045]]);
  const HAND = outline([[-0.02, 0], [0.02, 0.03], [0.09, 0.07], [0.07, 0.02], [0.12, 0], [0.07, -0.02], [0.09, -0.07], [0.02, -0.03]]);
  const BULGE = oval(0.055, 0.05);
  /* flies: they buzz about on the spot; the frog's tongue does the rest */
  const flies = {
    air: true, count: 7, spread: 1.7,
    move(p, age, dt, K) { const s = p.seed; p.x = p.hx + (sin(age * 5.1 + s) * 9 + sin(age * 11.7 + s * 2) * 5) * K; p.y = p.hy + (cos(age * 6.3 + s) * 7 + sin(age * 13.1 + s) * 4) * K; },
    draw(p, x, y, t, c, P) {
      const flap = sin(t * 60 + p.seed) > 0, wing = P.dark ? [206, 220, 226] : [120, 130, 138];
      c.text(x - 5, y - 4, flap ? "\\" : "-", wing, 0.9, 0.8); c.text(x + 5, y - 4, flap ? "/" : "-", wing, 0.9, 0.8);
      c.block(x, y, 0.55, 0.42, P.dark ? [92, 100, 112] : [38, 40, 46], 1, 1.1);
    }
  };
  species.frogs = {
    perches: true, food: flies, layer: 2, reach: 0.95, kinds: [["green", "#68ac3e"], ["blue", "#3f8fd0"], ["brown", "#b08c4a"], ["lime", "#9ebe3a"]],
    name: "frogs", size: [104, 122], depth: [0.7, 1], speed: [130, 175], crowd: 0.5, space: 0, wander: 0.8,
    high: f => f.high || 0, bob: f => 16 * (f.high || 0),
    colours: P => [
      { skin: [112, 190, 62], spot: [34, 82, 34], line: [206, 214, 106] },
      { skin: [62, 142, 208], spot: [22, 44, 88], line: [168, 224, 246] },
      { skin: [176, 140, 74], spot: [92, 62, 36], line: [230, 206, 140] },
      { skin: [158, 190, 58], spot: [82, 104, 30], line: [236, 236, 150] }
    ],
    make(f, r) { f.rest = 0.8 + r() * 5; f.leap = -9; f.pad = f.goal = null; },
    /*
     * A frog sits on a lily pad (`pad` is its number, -1 is the open water) and leaps to
     * the next free one; for a fly out of reach, or in a fright, it will take to the water.
     */
    pick(f, w, L) {
      const x = f.nx * w.vw, y = f.ny * w.vh, far = 3.4 * L, to = (gx, gy) => { f.goal = -1; f.gx = clamp(gx, L * 0.4, w.vw - L * 0.4); f.gy = clamp(gy, L * 0.4, w.vh - L * 0.4); };
      let best = Infinity, goal = null;
      const n = Math.floor(w.t * 3);
      w.pads.forEach((p, j) => {
        if (j === f.pad || !w.free(j, f)) return;
        const dx = p.x - x, dy = p.y - y, d = hypot(dx, dy) || 1;
        if (d > far * (f.pad === -1 ? 2 : 1)) return;
        const s = f.meal ? hypot(p.x - f.meal.x, p.y - f.meal.y) : f.flee > 0.02 ? -(dx * cos(f.fleeA) + dy * sin(f.fleeA)) / d * far + d * 0.3 : d * (0.6 + 0.9 * h2(f.seed + j, n));
        if (s < best) { best = s; goal = j; }
      });
      if (f.meal && !(best < 0.85 * L)) {
        const dx = f.meal.x - x, dy = f.meal.y - y, d = hypot(dx, dy) || 1, go = min(far, d - 0.55 * L);
        return to(x + dx / d * go, y + dy / d * go);
      }
      if (f.flee > 0.02 && best > 0) return to(x + cos(f.fleeA) * 1.6 * L, y + sin(f.fleeA) * 1.6 * L);
      if (goal !== null) { f.goal = goal; f.gx = w.pads[goal].x; f.gy = w.pads[goal].y; return; }
      if (f.pad === -1) { const a = f.a + (h2(f.seed, n) - 0.5) * 2; to(x + cos(a) * 1.3 * L, y + sin(a) * 1.3 * L); }
    },
    move(f, dt, aim, urge, w, near) {
      const L = f.L0 * w.K, pads = w.pads, set = (x, y) => { f.nx = x / w.vw; f.ny = y / w.vh; };
      if (f.pad === null || f.pad >= pads.length) {
        /* a new pond: straight onto the nearest free pad */
        let best = Infinity; f.pad = -1;
        pads.forEach((p, j) => { const d = hypot(p.x - f.nx * w.vw, p.y - f.ny * w.vh); if (d < best && w.free(j, f)) { best = d; f.pad = j; } });
        f.air = false; f.goal = null;
      }
      if (f.goal !== null && f.goal >= pads.length) { f.goal = null; f.air = false; }
      f.breath = sin(w.t * 5 + f.seed);
      if (f.goal >= 0 && f.goal !== null) { f.gx = pads[f.goal].x; f.gy = pads[f.goal].y; }
      if (f.air) {
        /* legs kick out at once, trail through the air and gather for the landing */
        const u = min(1, (w.t - f.leap) / f.time);
        f.high = 4 * u * (1 - u); f.kickOut = sstep(0, 0.16, u) * (1 - sstep(0.7, 1, u));
        set(lerp(f.x0, f.gx, u), lerp(f.y0, f.gy, u));
        if (u < 1) return 0;
        f.air = false; f.pad = f.goal; f.goal = null;
        if (f.pad >= 0) { pads[f.pad].dip = w.t; w.ring(f, 1.3); } else w.ring(f, 1);
        f.rest = f.pad >= 0 ? 2.5 + 6 * h2(f.seed, Math.round(w.t * 10)) : 1.2;
        return 0;
      }
      f.high = 0; f.kickOut = lerp(f.kickOut || 0, 0, min(1, dt * 12));
      if (f.pad >= 0) set(pads[f.pad].x, pads[f.pad].y);
      /* sits; before it leaps it turns to face where it is going */
      const stirred = f.meal || f.flee > 0.02;
      f.rest -= dt * (stirred ? 5 : 1);
      if (f.meal && near < f.L0 * 0.95) return 0;
      if (f.rest < 0.7) {
        if (f.goal === null || stirred) { f.goal = null; this.pick(f, w, L); }
        if (f.goal === null) { f.rest = 2; return 0; }
        const x = f.nx * w.vw, y = f.ny * w.vh, off = atan2(sin(atan2(f.gy - y, f.gx - x) - f.a), cos(atan2(f.gy - y, f.gx - x) - f.a));
        toward(f, off, 5 + 5 * urge, dt, 3 + 6 * urge);
        if (f.rest < 0 && abs(off) < 0.12) {
          f.x0 = x; f.y0 = y; f.leap = w.t; f.air = true; f.time = 0.42 + 0.3 * min(1, hypot(f.gx - x, f.gy - y) / (3 * L));
          if (f.pad >= 0) pads[f.pad].dip = w.t;
          w.ring(f, 0.7); f.pad = -1;
        }
      } else f.turn = 0;
      return 0;
    },
    draw(f, pen, C) {
      const e = f.kickOut || 0, mix = (a, b) => [lerp(a[0], b[0], e), lerp(a[1], b[1], e)];
      const hide = (u, v, d) => {
        const n = noise(u * 11 + f.seed, v * 13 + 40, f.seed);
        if (d < 0.018) return C.spot;
        return abs(abs(v) - 0.088 - 0.1 * max(0, -u) * 0.2) < 0.016 && u < 0.2 && u > -0.27 ? C.line : n > 0.66 && d > 0.02 ? C.spot : C.skin;
      };
      const limb = mul(C.skin, 0.86), leg = { skin: u => (u * 2.6 + 0.2) % 1 > 0.72 ? C.spot : limb }, web = { c: mul(C.skin, 0.74), round: 0.03 };
      both(s => {
        const hip = [-0.23, 0.1], knee = mix([0.03, 0.36], [-0.42, 0.21]), heel = mix([-0.35, 0.33], [-0.66, 0.15]), toe = mix([-0.24, 0.45], [-0.8, 0.2]);
        pen.shape(WEB, toe[0], s * toe[1], s * lerp(0.75, 2.85, e), 1.15, s * 1.15, web);
        pen.limb(heel[0], s * heel[1], toe[0], s * toe[1], 0.03, 0.028, leg);
        pen.limb(knee[0], s * knee[1], heel[0], s * heel[1], 0.038, 0.028, leg);
        pen.limb(hip[0], s * hip[1], knee[0], s * knee[1], 0.06, 0.04, leg);
        const elbow = mix([0.16, 0.28], [0.06, 0.24]), hand = mix([0.32, 0.3], [-0.06, 0.27]);
        pen.shape(HAND, hand[0], s * hand[1], s * lerp(0.25, 2.9, e), 1.1, s * 1.1, web);
        pen.limb(elbow[0], s * elbow[1], hand[0], s * hand[1], 0.034, 0.027, leg);
        pen.limb(0.16, s * 0.12, elbow[0], s * elbow[1], 0.045, 0.034, leg);
      });
      pen.shape(FROG, 0, 0, 0, 1, 1 + 0.025 * f.breath * (1 - e), { round: 0.12, skin: hide });
      /* the tongue: out to the fly and back in a quarter of a second */
      const lick = f.ate ? (pen.t - f.ate.at) / 0.26 : 1;
      if (lick < 1) { const [x, y] = pen.local(f.ate.x, f.ate.y), u = 1 - lick ** 2; pen.limb(0.33, 0, lerp(0.33, x, u), y * u, 0.02, 0.03, { c: [238, 112, 128] }); }
      both(s => { pen.shape(BULGE, 0.235, s * 0.115, 0, 1, 1, { round: 0.05, c: mixC(C.skin, C.line, 0.45) }); pen.eye(0.25, s * 0.135, C.line); });
    }
  };

  /* ── crab ── */
  const SHELL = outline([[0.17, 0], [0.175, 0.09], [0.15, 0.17], [0.11, 0.25], [0.05, 0.33], [-0.02, 0.29], [-0.1, 0.2], [-0.17, 0.11], [-0.18, 0]], true);
  const CLAW = outline([[-0.05, 0], [-0.02, 0.065], [0.07, 0.085], [0.15, 0.06], [0.215, 0.01], [0.13, 0.018], [0.075, 0.0], [0.12, -0.035], [0.18, -0.045], [0.11, -0.075], [0.03, -0.06]]);
  const DISC = oval(1, 0.86);
  /* a puff of sand off the bottom, grains flying, and a string of bubbles that wobble up and pop */
  const puff = {
    size: 78, life: 4, curious: 2,
    draw(e, age, pen, P) {
      const sand = P.dark ? [214, 184, 132] : [206, 172, 116], deep = P.dark ? [140, 112, 76] : [160, 126, 78];
      /* billows roll outward, each fraying into grains at its rim and thinning as it settles */
      const u0 = 1 - Math.exp(-age * 2.6), thin = 1 - sstep(0.35, 2.7, age);
      if (thin > 0.02) for (let j = 0; j < 9; j++) {
        const h = q => h2(e.seed + j * 17, q), a = j / 9 * TAU + h(1), far = j ? (0.3 + 0.55 * h(2)) * u0 : 0, r = (0.26 + 0.2 * h(3)) * (0.5 + 0.9 * u0), tone = mixC(deep, sand, 0.35 + 0.65 * h(4));
        pen.shape(DISC, cos(a) * far, sin(a) * far * 0.85 - 0.05 * age, 0, r, r, {
          glass: (0.3 + 0.25 * h(5)) * (0.3 + 0.7 * thin), ink: 0.5 * thin,
          skin: (x, y, d) => noise(x * r * 26 + j * 9, y * r * 26, 5) < sstep(0, 0.6, d) * 0.75 + thin * 0.5 - 0.22 ? tone : null
        });
      }
      for (let j = 0; j < 34; j++) {
        const h = q => h2(e.seed + j * 13, q), a = h(1) * TAU, u = 1 - Math.exp(-age * 3), r = (0.7 + 1.1 * h(2)) * u, k = 1 - sstep(0.8, 1.9, age);
        if (k > 0) pen.glyph(cos(a) * r, sin(a) * r * 0.85, h(3) > 0.5 ? "." : "*", sand, 0.9 * k);
      }
      /* bubbles, unless the crabs are out on the beach */
      if (!pen.dry) for (let j = 0; j < 13; j++) {
        const h = q => h2(e.seed + j * 29, q), b = age - 0.15 - j * 0.13, last = 1.3 + 0.9 * h(1);
        if (b < 0 || b > last) continue;
        const x = (h(2) - 0.5) * 0.9 + 0.12 * sin(b * 6 + j), y = -b * (0.95 + 0.5 * h(3));
        pen.glyph(x, y, b > last - 0.15 ? "*" : h(4) > 0.6 ? "O" : b < 0.3 ? "." : "o", P.dot, 0.95);
      }
    }
  };
  /* shrimp: small pink curls that flick themselves along */
  const shrimp = {
    count: 8, spread: 1.5,
    move(p, age, dt, K) { const s = p.seed, a = h2(s, 1) * TAU, flick = max(0, sin(age * 2.2 + s)) ** 10; p.x += cos(a + age * 0.3) * flick * 42 * K * dt; p.y += sin(a + age * 0.3) * flick * 42 * K * dt; },
    draw(p, x, y, t, c, P) {
      const s = h2(p.seed, 1) < 0.5 ? 1 : -1, pink = [244, 148, 124], deep = [206, 92, 78];
      c.block(x, y, 0.62, 0.42, pink, 1, 0.3); c.block(x - s * 5, y + 2, 0.42, 0.4, deep, 1); c.block(x - s * 8, y + 5, 0.3, 0.26, pink, 1);
      c.text(x + s * 8, y - 3, s > 0 ? "/" : "\\", P.dark ? pink : deep, 0.9, 0.7); c.block(x + s * 2, y - 1, 0.18, 0.14, [30, 24, 26], 1);
    }
  };
  species.crabs = {
    food: shrimp, layer: 0, reach: 0.4, kinds: [["red", "#de5430"], ["blue", "#4680b0"], ["sand", "#e29a48"], ["plum", "#aa4862"]],
    effect: puff,
    name: "crabs", size: [112, 148], depth: [0.45, 0.9], speed: [46, 66], crowd: 0.48, space: 1.45, wander: 0.35,
    colours: P => [
      { shell: [222, 84, 48], deep: [146, 40, 30], pale: [250, 178, 128], tip: [52, 28, 30] },
      { shell: [70, 128, 176], deep: [32, 66, 108], pale: [176, 214, 232], tip: [226, 104, 62] },
      { shell: [226, 154, 72], deep: [150, 84, 38], pale: [250, 222, 164], tip: [84, 44, 30] },
      { shell: [170, 72, 98], deep: [98, 32, 60], pale: [240, 176, 180], tip: [44, 22, 36] }
    ],
    make(f, r) { f.side = r() < 0.5 ? 1 : -1; f.v = 0; f.gait = r() * 6; },
    face: f => f.a - f.side * PI / 2,
    move(f, dt, aim, urge, w) {
      /* it goes sideways: to turn back it just runs the other way */
      if (abs(aim) > PI * 0.6 || (urge < 0.1 && sin(w.t * 0.37 + f.seed * 2.3) > 0.985)) { if (w.t > (f.flip || 0)) { f.a += PI; f.side = -f.side; aim = atan2(sin(aim - PI), cos(aim - PI)); f.v = 0; f.flip = w.t + 1.5; } }
      toward(f, aim, 1.2 + 4 * urge, dt, 0.6 + 3 * urge);
      const go = urge > 0.1 || sin(w.t * 0.9 + f.seed) + 0.5 * sin(w.t * 0.37 + f.seed * 1.7) > -0.1;
      f.v = lerp(f.v, go ? f.cruise * (1 + 2.6 * urge) : 0, min(1, dt * 7));
      f.gait += dt * f.v * 0.17 * f.side; f.snap = max(0, sin(w.t * 1.3 + f.seed)) ** 8 + urge * 0.5 * (1 + sin(w.t * 14));
      return f.v;
    },
    draw(f, pen, C) {
      const joint = { skin: u => u > 0.82 ? C.pale : C.shell }, end = { skin: u => u > 0.7 ? C.tip : C.deep }, still = 0.35 + 0.65 * clamp(f.v / 30, 0, 1);
      both(s => {
        for (let j = 0; j < 4; j++) {
          /* neighbouring legs step in turn; the ones ahead pull while the ones behind push */
          const ph = f.gait + j * PI * 0.75 + (s > 0 ? 0 : PI / 2), step = sin(ph) * 0.05 * still, lift = max(0, cos(ph)) * 0.05 * still;
          const x0 = 0.04 - j * 0.055, lean = 0.19 - j * 0.145, kx = x0 + lean * 0.75, ky = 0.43 - abs(j - 1.4) * 0.02 - lift;
          pen.limb(kx, s * ky, x0 + lean * 1.25 - 0.05, s * (0.6 - abs(j - 1.3) * 0.035 + step), 0.026, 0.012, end);
          pen.limb(x0, s * 0.2, kx, s * ky, 0.036, 0.03, joint);
        }
        const open = clamp(f.snap || 0, 0, 1) * 0.35, big = s > 0 ? 1.18 : 1;
        pen.limb(0.1, s * 0.22, 0.2, s * 0.36, 0.04, 0.042, joint);
        pen.limb(0.2, s * 0.36, 0.3, s * 0.31, 0.042, 0.045, joint);
        pen.shape(CLAW, 0.33, s * 0.285, s * (-0.42 + open), big, s * big, { round: 0.06, skin: (u, v) => u > 0.15 ? C.tip : u > 0.09 ? C.pale : C.shell });
      });
      pen.shape(SHELL, 0, 0, 0, 1, 1, {
        round: 0.13, skin: (u, v, d) => {
          if (d < 0.02 && u > 0) return C.pale;
          /* the H-shaped groove and a few spots on the back */
          if ((abs(abs(v) - 0.075) < 0.017 && u > -0.12 && u < 0.09) || (abs(u + 0.015) < 0.018 && abs(v) < 0.075)) return C.deep;
          if (d < 0.022) return C.deep;
          return noise(u * 15, v * 15, f.seed) > 0.84 && d > 0.04 ? mixC(C.shell, C.pale, 0.55) : C.shell;
        }
      });
      both(s => { pen.limb(0.16, s * 0.055, 0.215, s * 0.065, 0.016, 0.02, { c: C.deep }); pen.eye(0.225, s * 0.068, C.shell, true); });
    }
  };

  /* ── jellyfish ── */
  const BELL = outline([[0.36, 0], [0.345, 0.1], [0.285, 0.2], [0.18, 0.275], [0.05, 0.305], [-0.035, 0.3], [-0.05, 0.25], [-0.02, 0.2], [-0.06, 0.15], [-0.025, 0.1], [-0.065, 0.05], [-0.03, 0]], true);
  /* plankton: a drifting cloud of glimmering specks */
  const plankton = {
    count: 24, spread: 2.1,
    move(p, age, dt, K) { const s = p.seed; p.x += sin(age * 0.5 + s) * 5 * K * dt; p.y += (cos(age * 0.4 + s) * 4 + 2) * K * dt; },
    draw(p, x, y, t, c, P) { const g = 0.5 + 0.5 * sin(t * 2.6 + p.seed), col = P.dark ? mixC([92, 206, 168], [226, 255, 214], g) : mixC([30, 132, 110], [96, 176, 90], g); c.text(x, y, h2(p.seed, 2) > 0.66 ? "*" : h2(p.seed, 2) > 0.33 ? "+" : "\u00b0", col, 0.45 + 0.55 * g, 0.7 + 0.35 * h2(p.seed, 5)); }
  };
  species.jellyfish = {
    food: plankton, layer: 1, reach: 0.5, kinds: [["pink", "#e284b0"], ["blue", "#70a0ec"], ["amber", "#eca05c"], ["mint", "#68ccbe"]],
    name: "jellyfish", size: [122, 172], depth: [0.4, 1], speed: [20, 30], crowd: 0.5, space: 1.3, wander: 0.5, home: "up", enter: 0.45,
    colours: P => [
      { bell: [226, 132, 176], rim: [255, 206, 226], core: [250, 170, 110], arm: [246, 186, 206] },
      { bell: [112, 160, 236], rim: [204, 228, 255], core: [186, 140, 240], arm: [176, 208, 250] },
      { bell: [236, 160, 92], rim: [255, 226, 178], core: [226, 92, 70], arm: [250, 206, 160] },
      { bell: [104, 204, 190], rim: [206, 250, 236], core: [250, 226, 150], arm: [170, 234, 222] }
    ].map(c => P.dark ? c : { bell: mul(c.bell, 0.84), rim: mul(c.bell, 0.6), core: mul(c.core, 0.85), arm: mul(c.bell, 0.72) }),
    make(f) { f.a = -PI / 2 + (h2(f.seed, 2) - 0.5) * 0.8; f.v = 0; f.bend = 0; f.squeeze = 0; },
    move(f, dt, aim, urge) {
      /* one squeeze pushes it on, then it coasts while the bell opens again */
      f.phase += dt * (0.42 + 0.7 * urge);
      const p = f.phase % 1;
      f.squeeze = p < 0.28 ? sstep(0, 0.28, p) : 1 - sstep(0.28, 0.95, p);
      if (p < 0.28) f.v = lerp(f.v, f.cruise * (2.7 + 5 * urge), min(1, dt * 5)); else f.v *= Math.exp(-dt * 1.3);
      toward(f, aim, 0.7 + 2.5 * urge, dt, 0.4 + 2 * urge);
      f.bend = lerp(f.bend, clamp(f.turn, -1, 1), min(1, dt * 1.4));
      return f.v + 3;
    },
    draw(f, pen, C) {
      const q = f.squeeze, w = 1.06 - 0.27 * q, l = 0.94 + 0.16 * q, t = pen.t;
      /* tentacles: each trails the bell, so a wave runs down it and a turn swings its end */
      const trail = (y0, len, amp, k, ph, draw) => {
        const n = 7; let px = -0.03 * l, py = y0 * w;
        for (let j = 1; j <= n; j++) {
          const u = j / n, x = -0.03 * l - len * u * (0.9 + 0.14 * q), y = y0 * w * (1 - 0.35 * u) + amp * u * sin(u * k - t * 1.7 + ph) - f.bend * u * u * 0.3;
          draw(px, py, x, y, u); px = x; py = y;
        }
      };
      for (let j = 0; j < 8; j++) {
        const y = (j / 7 - 0.5) * 0.54;
        trail(y, 0.62 + 0.26 * h2(f.seed, j + 20), 0.05, 6.5, j * 0.8 + f.seed, (a, b, c, d, u) => pen.line(a, b, c, d, C.arm, 0.8 * (1 - 0.65 * u)));
      }
      for (let j = 0; j < 4; j++) {
        const y = (j - 1.5) * 0.075;
        trail(y, 0.44 + 0.1 * (j % 2), 0.055, 7, j * 1.6 + f.seed, (a, b, c, d, u) => pen.limb(a, b, c, d, 0.036 * (1.1 - u), 0.036 * (1 - u), { glass: 0.78 * (1.1 - 0.7 * u), ink: 0.7, c: mixC(C.arm, C.core, 0.25) }));
      }
      pen.shape(BELL, 0, 0, 0, l, w, {
        glass: pen.dark ? 0.8 : 0.82, ink: 0.42, light: 0.94 + 0.12 * q,
        skin: (u, v, d) => {
          if (d < 0.026) return C.rim;
          /* four rings of gonads seen through the bell, then the ribs toward the rim */
          const g = hypot((u - 0.13) * 1.05, abs(abs(v) - 0.085) * 1.15);
          if (g > 0.032 && g < 0.066) return C.core;
          if (u < 0.05 && abs(sin(v * 34)) < 0.3) return C.rim;
          /* a soft highlight up on the left of the dome */
          return mixC(C.bell, C.rim, 0.75 * sstep(0.12, 0.02, hypot(u - 0.24, v + 0.09)) + 0.25 * sstep(0.1, 0.36, u));
        }
      });
    }
  };

  /* ── red-crowned crane ── */
  const PLUME = outline([[0.1, 0], [0.13, 0.12], [0.17, 0.27], [0.12, 0.45], [0.06, 0.62], [-0.02, 0.76], [-0.05, 0.74], [-0.04, 0.68], [-0.11, 0.7], [-0.095, 0.6], [-0.17, 0.6], [-0.14, 0.5], [-0.2, 0.46], [-0.17, 0.3], [-0.19, 0.12], [-0.13, 0]]);
  const TORSO = outline([[0.2, 0], [0.16, 0.055], [0.05, 0.095], [-0.08, 0.09], [-0.19, 0.055], [-0.3, 0.06], [-0.33, 0]], true);
  const FEATHER = outline([[0.5, 0], [0.42, 0.075], [0.2, 0.125], [-0.08, 0.13], [-0.3, 0.08], [-0.42, 0.02], [-0.42, -0.02], [-0.3, -0.07], [-0.08, -0.1], [0.2, -0.09], [0.42, -0.05]]);
  /* a gust: curls of wind fly out from the click and a few feathers come rocking down */
  const gust = {
    size: 66, life: 4.6, over: true, curious: 0,
    draw(e, age, pen, P) {
      if (age < 1.3) for (let j = 0; j < 12; j++) {
        /* four curls of three strands each */
        const strand = j % 3, a0 = (j / 3 | 0) / 4 * TAU + e.seed + strand * 0.16, r = 0.4 + 3.2 * (1 - (1 - age / 1.3) ** 2) + strand * 0.24, fade = 1 - (age / 1.3) ** 2;
        for (let q = 0; q < 9 - strand * 2; q++) {
          const p = u => [cos(a0 + u * 0.12) * (r + u * 0.14), sin(a0 + u * 0.12) * (r + u * 0.14)], a = p(q), b = p(q + 1);
          pen.line(a[0], a[1], b[0], b[1], P.dot, fade * (0.35 + 0.08 * q));
        }
      }
      for (let j = 0; j < 5; j++) {
        const h = q => h2(e.seed + j * 7, q), a = (j + h(1) * 0.6) / 5 * TAU, u = 1 - Math.exp(-age * 2.4), far = 1.1 + 1.5 * h(2);
        /* thrown out, then falling slowly from side to side, smaller as it nears the water */
        const rock = age * (1.9 + h(3)) + h(4) * TAU, x = cos(a) * far * u + 0.3 * sin(rock) * u, y = sin(a) * far * u * 0.8 + 0.2 * age;
        const gone = 1 - sstep(3.5, 4.6, age), size = (1.05 + 0.3 * h(5)) * (0.45 + 0.55 * min(1, age * 5)) * (1.12 - 0.07 * age) * (0.25 + 0.75 * gone);
        const dark = j % 3 === 2, vane = dark ? (P.dark ? [70, 76, 84] : [44, 46, 50]) : P.dark ? [246, 244, 238] : [198, 210, 222], shaft = dark ? [150, 154, 160] : P.dark ? [178, 180, 182] : [120, 132, 146];
        pen.shape(FEATHER, x, y, h(6) * TAU + 0.55 * sin(rock), size, size * (0.75 + 0.4 * cos(rock)), { round: 0.06, skin: (px, py, d) => abs(py) < 0.022 ? shaft : d < 0.018 && !P.dark ? shaft : vane });
      }
    }
  };
  /* little fish, just under the surface, for a crane to pick out */
  const minnows = {
    count: 7, spread: 2,
    move(p, age, dt, K) { const s = p.seed, a = (h2(s, 1) < 0.5 ? 0 : PI) + 0.5 * sin(age * 0.8 + s), v = (9 + 12 * max(0, sin(age * 1.7 + s))) * K; p.a = a; p.x += cos(a) * v * dt; p.y += sin(a) * v * dt; },
    draw(p, x, y, t, c, P) {
      const right = cos(p.a ?? (h2(p.seed, 1) < 0.5 ? 0 : PI)) > 0, s = right ? 1 : -1, body = P.dark ? [196, 212, 220] : [92, 116, 132], back = P.dark ? [120, 146, 160] : [58, 78, 92], wag = 1.6 * sin(t * 13 + p.seed);
      c.block(x, y, 1.3, 0.42, body, 1, 0.5); c.block(x, y - 2, 1.05, 0.2, back, 1); c.block(x + s * 7, y, 0.4, 0.3, body, 1); c.block(x + s * 6, y - 1, 0.17, 0.13, [18, 20, 22], 1);
      c.text(x - s * 10, y + wag, right ? ">" : "<", body, 1, 0.8);
    }
  };
  species.cranes = {
    food: minnows, layer: 4, reach: 0.55, kinds: [["white", "#f0eee6"], ["grey", "#8f9aa3"], ["rust", "#b98d6a"]],
    effect: gust,
    name: "cranes", size: [150, 184], depth: [0.85, 1], speed: [58, 74], crowd: 0.35, space: 1.5, wander: 0.35, home: "side",
    lift: 11, high: f => 1 - 0.75 * f.rise, bob: f => 5 * sin(f.phase - 0.6) * (1 - (f.glide || 0)),
    colours: P => {
      const base = { black: P.dark ? [44, 48, 54] : [34, 34, 36], red: [214, 50, 38], beak: [196, 176, 120], leg: P.dark ? [122, 128, 132] : [60, 60, 62] };
      return [
        { ...base, white: P.dark ? [240, 238, 230] : [252, 250, 244], rim: P.dark ? [240, 238, 230] : [172, 176, 180] },
        { ...base, white: [158, 170, 180], rim: [128, 140, 150] },
        { ...base, white: [198, 158, 124], black: P.dark ? [84, 64, 52] : [92, 68, 52], rim: [164, 124, 92] }
      ];
    },
    make(f, r) { f.a = (r() < 0.5 ? 0 : PI) + (r() - 0.5) * 0.4; f.glide = 0; },
    move(f, dt, aim, urge, w) {
      f.glide = lerp(f.glide, urge < 0.1 && sin(w.t * 0.42 + f.seed) > 0.15 ? 1 : 0, min(1, dt * 2));
      f.phase += dt * (3.6 + 4 * urge) * (1 - 0.85 * f.glide);
      toward(f, aim, 0.6 + 2 * urge, dt, 0.35 + 1.4 * urge);
      return f.cruise * (1 + 1.4 * urge) * (1 + 0.12 * cos(f.phase) * (1 - f.glide));
    },
    draw(f, pen, C) {
      const up = lerp(0.5 + 0.5 * sin(f.phase), 0.1, f.glide), span = cos(0.95 * up), bank = clamp(f.turn, -1, 1) * 0.12;
      const feathers = {
        round: 0.05, light: 0.9 + 0.12 * span,
        skin: (u, v, d) => {
          /* black secondaries along the back of the inner wing; the long outer feathers are white with dark gaps */
          const back = -0.055 - 0.05 * v;
          if (v < 0.5 && u < back) return abs(sin(v * 40)) < 0.2 ? mixC(C.black, C.white, 0.25) : C.black;
          if (v > 0.44 && abs(sin((v * 0.8 + u) * 30)) < 0.24 && u < 0.05) return mul(C.white, 0.66);
          if (d < 0.02) return C.rim;
          return u < 0.02 - 0.03 * v && abs(sin(v * 26)) < 0.2 ? mul(C.white, 0.78) : C.white;
        }
      };
      both(s => { pen.limb(-0.28, s * 0.022, -0.6, s * 0.026, 0.013, 0.01, { c: C.leg }); pen.line(-0.6, s * 0.026, -0.68, s * 0.045, C.leg, 0.9); });
      both(s => pen.shape(PLUME, 0.02, s * 0.03, -s * 0.2 * up, 1, s * span * (1 - s * bank), feathers));
      pen.shape(TORSO, 0, 0, 0, 1, 1, { round: 0.09, skin: (u, v, d) => u < -0.24 ? C.black : d < 0.016 ? C.rim : C.white });
      const sway = 0.012 * sin(f.phase * 0.5) - bank * 0.25;
      pen.limb(0.17, 0, 0.32, sway, 0.042, 0.03, { c: C.white });
      pen.limb(0.32, sway, 0.5, sway * 0.6, 0.03, 0.025, { c: C.black });
      pen.limb(0.55, sway * 0.6, 0.68, sway * 0.6, 0.016, 0.008, { c: C.beak });
      pen.limb(0.5, sway * 0.6, 0.555, sway * 0.6, 0.032, 0.026, { skin: u => u > 0.25 ? C.red : C.white });
    }
  };

  /* ── duck ── */
  const DUCK = outline([[0.3, 0], [0.27, 0.1], [0.14, 0.175], [-0.05, 0.185], [-0.22, 0.125], [-0.34, 0.05], [-0.43, 0]], true);
  const FOLD = outline([[0.15, 0.03], [0.12, 0.13], [-0.02, 0.165], [-0.2, 0.12], [-0.36, 0.03], [-0.2, 0.015], [0, 0.01]]);
  const POLL = oval(0.105, 0.088);
  /* bread: torn bits with a brown crust, bobbing */
  const bread = {
    count: 9, spread: 1.7,
    move(p, age, dt, K) { p.x += sin(age * 0.6 + p.seed) * 3 * K * dt; p.y += cos(age * 0.5 + p.seed) * 2 * K * dt; },
    draw(p, x, y, t, c) { const h = h2(p.seed, 1), bob = sin(t * 2 + p.seed) * 0.8; c.block(x, y + bob, 1.15, 0.8, [178, 116, 58], 1, 0.35); c.block(x + (h > 0.5 ? 1.4 : -1.4), y + bob - 1, 0.85, 0.6, [246, 226, 178], 1); c.block(x, y + bob, 0.2, 0.16, [214, 180, 122], 1); }
  };
  const FAMILY = 5, DIVE = 1.9;
  species.ducks = {
    food: bread, layer: 2, reach: 0.5, skirts: true, afloat: true, family: FAMILY, kinds: [["mallard", "#2f8a5e"], ["brown", "#a3774c"], ["white", "#f2f0e8"]],
    name: "ducks", size: [138, 154], depth: [0.85, 1], speed: [26, 34], crowd: 0.72, space: 0.62, wander: 0.55, wake: 3.2,
    bob: (f, t) => 1.2 * sin(t * 1.7 + f.seed),
    colours: P => {
      const rim = P.dark ? [226, 224, 214] : [150, 156, 162];
      return [
        { head: [38, 128, 84], ring: [244, 242, 234], breast: [122, 74, 48], back: [168, 164, 154], wing: [132, 122, 108], bar: [70, 96, 196], tail: [40, 40, 44], bill: [236, 190, 62] },
        { head: [138, 100, 66], ring: [170, 130, 90], breast: [160, 116, 74], back: [150, 108, 68], wing: [112, 78, 50], bar: [70, 96, 196], tail: [196, 164, 120], bill: [226, 140, 60], fleck: [84, 56, 38] },
        { head: [246, 244, 236], ring: [246, 244, 236], breast: [246, 244, 236], back: [240, 238, 230], wing: [222, 222, 216], bar: [204, 206, 204], tail: [232, 230, 222], bill: [244, 150, 48], rim }
      ];
    },
    make(f, r) { f.chick = f.j % FAMILY; f.lap = Math.floor(f.j / FAMILY) * 2.9 + 3.6; f.dive = -9; if (!f.chick) { f.nx = 0.5 + 0.34 * cos(f.lap); f.ny = 0.5 + 0.3 * sin(f.lap); f.a = f.lap + PI / 2; } if (f.chick) { f.L0 = 58 + 8 * r(); f.cruise *= 1.1; } },
    /* a click: down they go, one after the other */
    alarm(f, at) { if (f.dive < at - DIVE - 0.4) f.dive = at + 0.12 * h2(f.seed, 3); },
    move(f, dt, aim, urge, w) {
      const u = w.t - f.dive, lead = f.chick ? w.lead(f, f.chick) : null, X = f.nx * w.vw / w.K, Y = f.ny * w.vh / w.K;
      if (!f.chick) {
        /* the mother leaves a trail, a point every few strokes, and her ducklings swim along it */
        const p = f.trail && f.trail[0];
        if (!p || hypot(p[0] - X, p[1] - Y) > 90) f.trail = Array.from({ length: 90 }, (_, q) => [X - cos(f.a) * q * 4, Y - sin(f.a) * q * 4]);
        else if (hypot(p[0] - X, p[1] - Y) > 4) { f.trail.unshift([X, Y]); f.trail.length = 90; }
      }
      if (u > 0 && u < DIVE) { f.under = true; f.v = 0; f.phase += dt * 16; return 14; }
      if (f.under) { f.under = false; w.ring(f, f.chick ? 0.7 : 1.1); f.shake = w.t; }
      if (lead && !f.meal && f.flee < 0.02) {
        const q = min(88, Math.round((lead.L0 * 0.62 + (f.chick - 1) * 60) / 4)), p = lead.trail ? lead.trail[q] : [X, Y], ahead = lead.trail ? lead.trail[max(0, q - 5)] : p;
        if (!f.placed) { f.placed = true; f.nx = p[0] * w.K / w.vw; f.ny = p[1] * w.K / w.vh; f.a = lead.a; }
        const dx = p[0] - X, dy = p[1] - Y, d = hypot(dx, dy), to = d > 22 ? atan2(dy, dx) : atan2(ahead[1] - Y, ahead[0] - X), off = atan2(sin(to - f.a), cos(to - f.a));
        toward(f, off, 4, dt, 4);
        /* paddles hard when it has dropped back, and slows to turn */
        f.v = lerp(f.v || 0, (lead.v || 0) * 0.95 + clamp((dx * cos(f.a) + dy * sin(f.a)) * 1.4, -20, 120) * max(0.2, cos(off)), min(1, dt * 6));
        f.v = max(0, f.v);
      } else {
        if (!f.chick && !f.meal && f.flee < 0.02) {
          /* each family makes slow laps of the pond on its own side, round the clock and not beneath it */
          const lap = f.lap + 0.25 + w.t * 0.045, dx = (0.5 + 0.35 * cos(lap)) * w.vw / w.K - X, dy = (0.5 + (0.3 + 0.05 * sin(w.t * 0.05 + f.seed)) * sin(lap)) * w.vh / w.K - Y;
          const to = atan2(dy, dx) - f.a;
          aim += clamp(atan2(sin(to), cos(to)), -1.4, 1.4) * 0.8 * clamp(hypot(dx, dy) / 120, 0, 1);
        }
        toward(f, aim, 0.9 + 3 * urge, dt, 0.5 + 3 * urge);
        f.v = lerp(f.v || 0, f.cruise * (1 + 3.6 * urge), min(1, dt * 3));
      }
      f.phase += dt * (2.5 + f.v * 0.12);
      return f.v;
    },
    draw(f, pen, C) {
      const chick = f.chick > 0, u = pen.t - f.dive, tip = u > 0 && u < DIVE ? sstep(0, 0.28, u) * (1 - sstep(DIVE - 0.3, DIVE, u)) : 0;
      if (chick) C = { ...C, head: [250, 214, 92], ring: [250, 214, 92], breast: [250, 210, 84], back: [214, 160, 66], wing: [196, 140, 58], bar: [226, 176, 76], tail: [222, 170, 70], bill: [232, 140, 60], fleck: null, rim: null };
      const long = lerp(1, 0.42, tip), wag = 0.05 * sin(f.phase * 1.6), quiver = pen.t - (f.shake || -9) < 0.6 ? 0.1 * sin(pen.t * 44) : 0;
      if (tip > 0.3) {
        /* upside down: only the tail is out, and two feet paddling at the air */
        both(s => { const k = 0.05 * sin(f.phase + s); pen.limb(0.04, s * 0.07, 0.13 + k, s * 0.12, 0.02, 0.034, { c: [238, 136, 48] }); });
        for (let j = 0; j < 4; j++) { const b = (u * 1.3 + j * 0.27) % 1; pen.glyph(0.3 + 0.25 * b, (h2(f.seed, j) - 0.5) * 0.4, b < 0.5 ? "." : "o", pen.dark ? [220, 236, 240] : [70, 100, 116], 0.8 * tip * (1 - b)); }
      } else both(s => { const k = 0.09 * sin(f.phase * 1.4 + (s > 0 ? 0 : PI)); pen.limb(-0.12, s * 0.11, -0.2 + k, s * 0.215, 0.018, 0.022, { c: [238, 136, 48] }); });
      const plume = (u2, v, d) => {
        if (C.rim && d < 0.022) return C.rim;
        if (u2 < -0.3) return C.tail;
        if (u2 > 0.12) return C.fleck && noise(u2 * 30, v * 30, f.seed) > 0.6 ? C.fleck : C.breast;
        return C.fleck && noise(u2 * 26, v * 26, f.seed) > 0.58 ? C.fleck : C.back;
      };
      pen.shape(DUCK, -0.06 * tip + (chick ? 0.02 : 0), 0, wag * 0.3, long * (chick ? 0.86 : 1), (chick ? 1.3 : 1) * (1 - 0.12 * tip), { round: 0.13, skin: plume });
      if (tip < 0.75) both(s => pen.shape(FOLD, -0.06 * tip, s * 0.012, s * (0.05 + abs(quiver)), long * (chick ? 0.6 : 1), s * (chick ? 1.2 : 1), {
        round: 0.05, skin: (a, b, d) => C.rim && d < 0.014 ? C.rim : a < -0.04 && a > -0.13 && b > 0.09 ? C.bar : (a * 14 + b * 5) % 1 < -0.72 ? mul(C.wing, 0.78) : C.wing
      }));
      if (tip > 0.5) return;
      const hx = lerp(0.36, 0.2, tip) - (chick ? 0.03 : 0) + 0.012 * sin(f.phase * 2), hy = clamp(f.turn, -1, 1) * 0.05 + quiver * 0.4, big = chick ? 1.75 : 1.08;
      pen.limb(0.2, 0, hx, hy, 0.088, 0.07, { skin: q => q > 0.35 && q < 0.75 ? C.ring : C.breast });
      pen.limb(hx + 0.07 * big, hy, hx + (chick ? 0.21 : 0.2), hy, 0.036, 0.042, { c: C.bill });
      pen.shape(POLL, hx, hy, 0, big, big, { round: 0.07, skin: (a, b, d) => C.rim && d < 0.014 ? C.rim : C.head });
      if (!chick) both(s => pen.eye(hx + 0.035, hy + s * 0.066, C.head));
    }
  };

  /* ── turtle ── */
  const CARAPACE = outline([[0.29, 0], [0.265, 0.12], [0.14, 0.215], [-0.04, 0.235], [-0.2, 0.18], [-0.3, 0.08], [-0.32, 0]], true);
  const SKULL = outline([[0.12, 0], [0.09, 0.045], [0.02, 0.066], [-0.07, 0.05], [-0.1, 0]], true);
  /* lettuce: crinkled scraps of leaf */
  const lettuce = {
    count: 7, spread: 1.6,
    move(p, age, dt, K) { p.x += sin(age * 0.5 + p.seed) * 3 * K * dt; p.y += cos(age * 0.4 + p.seed) * 2.4 * K * dt; },
    draw(p, x, y, t, c) { const s = h2(p.seed, 1) < 0.5 ? 1 : -1; c.block(x, y, 1.35, 0.7, [104, 178, 66], 1, 0.35); c.block(x + s * 3, y - 2.5, 0.8, 0.55, [152, 212, 92], 1); c.block(x - s * 1, y, 0.9, 0.16, [222, 240, 178], 0.9); c.block(x - s * 6, y + 2, 0.4, 0.35, [128, 196, 78], 1); }
  };
  const TUCK = 3.2;
  species.turtles = {
    food: lettuce, layer: 1, reach: 0.46, perches: true, logs: true, kinds: [["green", "#4f8f58"], ["olive", "#8f8a46"], ["painted", "#c8503a"], ["sandy", "#c99b5c"]],
    tier: f => f.perch > 0.35 ? 2 : 1,
    name: "turtles", size: [136, 164], depth: [0.6, 1], speed: [20, 28], crowd: 0.44, space: 1.2, wander: 0.6,
    high: f => 0.12 * (f.perch || 0),
    colours: P => [
      { shell: [78, 142, 88], seam: [34, 74, 52], rim: [150, 190, 96], skin: [122, 168, 92], stripe: [224, 226, 120] },
      { shell: [142, 138, 70], seam: [76, 70, 36], rim: [196, 184, 104], skin: [128, 128, 78], stripe: [232, 214, 126] },
      { shell: [58, 74, 66], seam: [206, 176, 84], rim: [214, 82, 58], skin: [92, 108, 84], stripe: [240, 196, 74] },
      { shell: [202, 156, 94], seam: [122, 84, 48], rim: [232, 200, 140], skin: [170, 142, 96], stripe: [240, 220, 170] }
    ],
    make(f, r) { f.pad = f.goal = null; f.perch = 0; f.off = 0; f.walk = 0; f.tuck = -9; f.next = 3 + 16 * r(); },
    /* a click: into the shell */
    alarm(f, at) { if (f.tuck < at - TUCK) f.tuck = at; },
    move(f, dt, aim, urge, w) {
      const u = w.t - f.tuck, hid = u > 0 && u < TUCK, near = a => atan2(sin(a - f.a), cos(a - f.a));
      /* a log in its own terms: how far off its middle the turtle is, and how far from the nearest bit of it */
      const from = q => {
        const dx = f.nx * w.vw - q.x, dy = f.ny * w.vh - q.y, along = dx * cos(q.a) + dy * sin(q.a), side = dy * cos(q.a) - dx * sin(q.a);
        return { dx, dy, side, d: hypot(dx, dy), bark: hypot(max(0, abs(along) - q.r + q.half), side) - q.half };
      };
      f.in = lerp(f.in || 0, hid ? 1 : 0, min(1, dt * (hid ? 14 : 3.5)));
      let p = f.pad !== null ? w.pads[f.pad] : null;
      if (f.pad !== null && (!p || !p.log || from(p).bark > f.L0 * w.K)) { f.pad = p = null; f.off = 0; f.next = w.t + 12; }
      if (f.goal !== null && (!w.pads[f.goal] || !w.pads[f.goal].log || f.meal)) f.goal = null;
      if (p) {
        /* up on the log in the sun: it crawls to the middle and lies along it; later it walks off the side it faces */
        const at = from(p);
        f.perch = min(1, f.perch + dt * 1.6);
        if (hid) { f.v = 0; f.walk = 0; return 0; }
        if (!f.off && (f.meal || w.t > f.next)) f.off = sin(f.meal ? atan2(f.meal.y - p.y, f.meal.x - p.x) - p.a : f.a - p.a) >= 0 ? 1 : -1;
        let off, pace;
        if (f.off) { off = near(p.a + f.off * PI / 2); pace = f.meal ? 70 : 34; }
        else if (at.d > 7 * w.K) { off = near(atan2(-at.dy, -at.dx)); pace = min(34, 5 + at.d / w.K); }
        else { off = near(cos(f.a - p.a) >= 0 ? p.a : p.a + PI); pace = 0; }
        toward(f, off, 2.4, dt, f.meal ? 2.6 : 1.3);
        f.v = lerp(f.v || 0, pace * max(0, cos(off)) ** 3, min(1, dt * 5));
        f.walk = lerp(f.walk, clamp((f.v + abs(f.turn) * 18) / 24, 0, 1), min(1, dt * 6)); f.phase += dt * 7 * f.walk;
        if (f.off && at.bark > f.L0 * 0.2 * w.K) { f.pad = null; f.off = 0; f.next = w.t + 16 + 22 * h2(f.seed, Math.round(w.t)); w.ring(f, 1.1); p.dip = w.t; }
        return f.v;
      }
      f.walk = 0;
      if (hid) { f.v = (f.v || 0) * Math.exp(-dt * 2); f.a += 0.25 * dt * (f.seed % 2 ? 1 : -1); f.perch = max(0, f.perch - dt); return f.v; }
      if (f.goal === null && w.t > f.next && !f.meal) {
        let best = 900 * w.K;
        w.pads.forEach((q, j) => { const d = hypot(q.x - f.nx * w.vw, q.y - f.ny * w.vh); if (d < best && w.free(j, f)) { best = d; f.goal = j; } });
        if (f.goal === null) f.next = w.t + 6;
      }
      f.perch = max(0, f.perch - dt * 0.9);
      if (f.goal !== null) {
        const q = w.pads[f.goal], at = from(q);
        aim = near(atan2(-at.dy, -at.dx)); urge = max(urge, 0.12);
        /* nose against the bark: up it goes */
        if (at.bark < f.L0 * 0.36 * w.K) { f.pad = f.goal; f.goal = null; f.next = w.t + 17 + 16 * h2(f.seed, Math.round(w.t)); q.dip = w.t; w.ring(f, 1); }
      }
      toward(f, aim, 0.9 + 3 * urge, dt, 0.5 + 2.4 * urge);
      f.phase += dt * (2.2 + 7 * urge);
      f.v = lerp(f.v || 0, f.cruise * (1 + 3 * urge) * (0.75 + 0.5 * max(0, sin(f.phase))), min(1, dt * 4));
      return f.v;
    },
    draw(f, pen, C) {
      const out = 1 - (f.in || 0), row = sin(f.phase) * (1 - f.perch * (1 - f.walk)), leg = { c: C.skin };
      if (out > 0.06) {
        both(s => {
          const reach = 0.27 * out + 0.12, a = 0.95 + 0.42 * row, b = 2.35 - 0.3 * row;
          pen.limb(0.15, s * 0.13, 0.13 + cos(a) * reach * 0.62, s * (0.12 + sin(a) * reach * 0.72), 0.062, 0.046, leg);
          pen.limb(-0.17, s * 0.12, -0.15 + cos(b) * reach * 0.44, s * (0.1 + sin(b) * reach * 0.62), 0.054, 0.04, leg);
        });
        pen.limb(-0.28, 0, -0.28 - 0.12 * out, 0.03 * sin(f.phase * 0.7), 0.022, 0.008, { c: C.skin });
        const look = clamp(f.turn, -1, 1) * 0.07 + 0.03 * f.perch * sin(pen.t * 0.6 + f.seed), hx = 0.24 + 0.17 * out;
        pen.limb(0.2, 0, hx, look, 0.05, 0.046, leg);
        pen.shape(SKULL, hx + 0.02, look, look, 1.15 * out, 1.3 * out, { round: 0.06, skin: (a, b) => abs(b) < 0.018 ? C.stripe : C.skin });
        if (out > 0.6) both(s => pen.eye(hx + 0.06, look + s * 0.052, C.skin));
      }
      /* scutes: five along the spine, four down each side, and a bright margin */
      pen.shape(CARAPACE, 0, 0, 0, 1, 1, { round: 0.16, light: 1 + 0.08 * f.perch, skin: (a, b, d) => {
        if (d < 0.04) return (atan2(b, a) * 2.4 + 20) % 1 < 0.2 ? C.seam : C.rim;
        const v = abs(b), mid = v < 0.08, q = ((mid ? a / 0.165 + 10.5 : a / 0.19 + 10) % 1 + 1) % 1;
        if (abs(v - 0.092) < 0.017 || q < 0.2) return C.seam;
        return mixC(C.shell, C.rim, mid ? 0.42 * (1 - abs(q * 2 - 1.2)) : 0.12);
      } });
    }
  };

  /* ── firefly ── */
  const SWARM = 7;
  /* dew: clear beads that catch the light */
  const dew = {
    count: 10, spread: 1.8,
    move() {},
    draw(p, x, y, t, c, P) { const g = 0.5 + 0.5 * sin(t * 2.4 + p.seed); c.block(x, y, 0.6, 0.46, P.dark ? [128, 190, 214] : [96, 158, 190], 0.9, 0.2); c.block(x - 1, y - 1.4, 0.26, 0.2, [255, 255, 255], 0.5 + 0.5 * g); }
  };
  /* a flash runs out over the grass from where you click, and each one answers as it passes */
  const flash = {
    size: 1, life: 1.9, over: true, curious: 0, reach: 1500,
    draw(e, age, pen, P) {
      const r = 60 + age * 900, a = (1 - age / 1.9) ** 1.6, n = Math.round(clamp(r / 16, 14, 64)), warm = P.dark ? [214, 240, 120] : [250, 214, 80];
      if (age < 0.5) pen.halo(0, 0, 13, warm, (1 - age / 0.5) * 0.9);
      for (let j = 0; j < n; j++) { const q = j / n * TAU; pen.halo(cos(q) * r, sin(q) * r, 3.4, warm, 0.5 * a); }
    }
  };
  /* each of these is a little swarm; every light in it has its own path */
  const blink = (t, own) => {
    /* they start out of step, and every minute or so fall into time with one another */
    const together = sstep(0.35, 0.85, 0.5 - 0.5 * cos(t * TAU / 56)), u = ((t / 2.7 + own * (1 - together)) % 1 + 1) % 1;
    return u < 0.1 ? u / 0.1 : Math.exp(-(u - 0.1) * 6);
  };
  species.fireflies = {
    food: dew, layer: 5, reach: 0.4, swarm: SWARM, effect: flash, kinds: [["yellow", "#d6ee6a"], ["amber", "#ffb84a"], ["blue", "#86d8ff"]],
    name: "fireflies", size: [140, 190], depth: [0.9, 1], speed: [14, 22], crowd: 0.95, space: 0.8, wander: 1.2,
    face: () => 0,
    colours: P => P.dark
      ? [{ glow: [206, 236, 92], hot: [252, 255, 206] }, { glow: [255, 176, 62], hot: [255, 240, 196] }, { glow: [104, 204, 255], hot: [226, 248, 255] }]
      : [{ glow: [222, 206, 30], hot: [255, 240, 110] }, { glow: [250, 160, 34], hot: [255, 214, 120] }, { glow: [66, 176, 236], hot: [176, 230, 255] }],
    make(f) { f.lit = -99; },
    alarm(f, at) { f.lit = at; },
    move(f, dt, aim, urge) { toward(f, aim, 1.2 + 2 * urge, dt, 1 + 2 * urge); return f.cruise * (1 + 4 * urge); },
    draw(f, pen, C) {
      for (let q = 0; q < SWARM; q++) {
        const h = k => h2(f.seed + q * 41, k), t = pen.t, r = 0.18 + 0.62 * h(1), w = (0.16 + 0.3 * h(2)) * (h(3) < 0.5 ? 1 : -1);
        const x = r * cos(t * w + h(4) * TAU) + 0.09 * sin(t * (0.9 + h(5)) + h(6) * 9), y = 0.85 * r * sin(t * w * 1.2 + h(4) * TAU) + 0.08 * cos(t * (1.1 + h(6)) + h(5) * 9);
        const hit = t - f.lit - 0.12 * h(7) - r * 0.1, on = max(blink(t, h(8)), hit > 0 && hit < 4 ? min(1, hit * 14) * Math.exp(-hit * 1.3) * 1.25 : 0);
        if (on > 0.05) pen.halo(x, y, 2.4 + 4.4 * min(1, on), C.glow, min(1, on) * 0.92);
        pen.spark(x, y, on > 0.55 ? "*" : on > 0.15 ? "+" : ".", on > 0.1 ? mixC(C.glow, C.hot, min(1, on)) : pen.dark ? [70, 74, 60] : [96, 90, 70], on > 0.1 ? [120, 96, 30] : pen.dark ? [150, 150, 120] : [60, 56, 44], clamp(on * 1.2, pen.dark ? 0.16 : 0.5, 1));
      }
    }
  };

  /* ── fox ── */
  const TRUNK = outline([[0.19, 0], [0.17, 0.085], [0.08, 0.108], [-0.05, 0.094], [-0.16, 0.112], [-0.23, 0.07], [-0.25, 0]], true);
  const MASK = outline([[0.215, 0], [0.19, 0.026], [0.13, 0.044], [0.07, 0.115], [-0.02, 0.135], [-0.08, 0.09], [-0.095, 0]], true);
  const EAR = outline([[-0.035, -0.035], [0.04, -0.02], [0.015, 0.075], [-0.03, 0.045]]);
  const FLAKES = oval(1, 1);
  /* mice: they scurry a little way, stop, and scurry on */
  const mice = {
    air: true, count: 5, spread: 2.2,
    move(p, age, dt, K) { const s = p.seed, n = Math.floor(age * 1.1 + h2(s, 1)), go = (age * 1.1 + h2(s, 1)) % 1 < 0.45, a = h2(s, n + 5) * TAU; if (go) { p.a = a; p.x += cos(a) * 46 * K * dt; p.y += sin(a) * 46 * K * dt; } },
    draw(p, x, y, t, c, P) {
      const s = cos(p.a || 0) >= 0 ? 1 : -1, fur = P.dark ? [150, 134, 122] : [122, 104, 92], pink = [232, 160, 156];
      c.text(x - s * 11, y + 1 + sin(t * 9 + p.seed), "~", pink, 0.95, 0.85); c.block(x, y, 1.25, 0.62, fur, 1, 0.3); c.block(x + s * 6.5, y + 0.6, 0.55, 0.42, mul(fur, 1.12), 1);
      c.block(x + s * 4, y - 3.4, 0.36, 0.3, pink, 1); c.block(x + s * 7, y, 0.15, 0.12, [16, 14, 14], 1);
    }
  };
  /* a snowball bursts where you click, and the nearest foxes trot over to see */
  const snowball = {
    size: 72, life: 4.2, calls: 2,
    draw(e, age, pen, P) {
      const white = P.dark ? [240, 246, 252] : [255, 255, 255], blue = P.dark ? [158, 184, 210] : [168, 188, 210], u = 1 - Math.exp(-age * 7), left = 1 - sstep(2.6, 4.2, age);
      for (let j = 0; j < 11; j++) {
        const h = q => h2(e.seed + j * 19, q), a = (j + h(1) * 0.8) / 11 * TAU, far = (0.55 + 0.7 * h(2)) * u, r = (0.1 + 0.13 * h(3)) * (0.5 + 0.5 * left);
        if (left > 0.05) { pen.limb(cos(a) * far * 0.2, sin(a) * far * 0.17, cos(a) * far * 0.8, sin(a) * far * 0.7, 0.24 * left, 0.03, { c: mixC(blue, white, 0.35 + 0.6 * h(4)) }); if (j % 2) pen.shape(FLAKES, cos(a + 0.2) * far * 1.35, sin(a + 0.2) * far * 1.16, 0, r * 0.6, r * 0.55, { round: 0.6, c: white }); }
      }
      if (left > 0.05) pen.shape(FLAKES, 0, 0, 0, 0.36 * left + 0.06, 0.32 * left + 0.06, { round: 0.7, skin: (x, y) => noise(x * 5, y * 5, e.seed) > 0.62 ? blue : white });
      if (age < 1.2) for (let j = 0; j < 26; j++) { const h = q => h2(e.seed + j * 7, q), a = h(1) * TAU, r = (0.8 + 1.5 * h(2)) * (1 - Math.exp(-age * 4)); pen.glyph(cos(a) * r, sin(a) * r * 0.86, h(3) > 0.5 ? "*" : ".", P.dark ? white : [120, 144, 172], 1 - age / 1.2); }
    }
  };
  const DIG = 1.3;
  species.foxes = {
    food: mice, layer: 2, reach: 0.34, effect: snowball, kinds: [["red", "#d9682c"], ["arctic", "#e9eef2"], ["silver", "#6b7280"]],
    name: "foxes", size: [176, 204], depth: [0.85, 1], speed: [38, 48], crowd: 0.3, space: 1.15, wander: 0.5,
    high: f => f.high || 0, lift: 4, bob: f => 26 * (f.high || 0),
    colours: P => [
      { coat: [218, 106, 46], dark: [160, 66, 30], pale: [248, 238, 224], sock: P.dark ? [54, 42, 40] : [46, 34, 32], ear: [60, 40, 36] },
      { coat: P.dark ? [232, 238, 244] : [238, 242, 246], dark: [168, 184, 200], pale: [255, 255, 255], sock: [180, 192, 206], ear: [120, 134, 150], rim: [146, 162, 182] },
      { coat: [104, 112, 126], dark: [58, 62, 74], pale: [226, 230, 236], sock: P.dark ? [46, 48, 58] : [36, 38, 46], ear: [40, 42, 52] }
    ],
    make(f, r) { f.leap = -9; f.dig = -9; f.halt = 4 + 9 * r(); f.v = 0; f.steps = 0; },
    move(f, dt, aim, urge, w, near) {
      const L = f.L0, u = (w.t - f.leap) / 0.62, dug = w.t - f.dig;
      if (u >= 0 && u < 1) {
        /* the pounce: high, and down nose first */
        f.high = 4 * u * (1 - u); f.air = true;
        f.nx = lerp(f.x0, f.x1, u); f.ny = lerp(f.y0, f.y1, u);
        return 0;
      }
      if (f.air) { f.air = false; f.high = 0; f.dig = w.t; w.ring(f, 1); return 0; }
      f.high = 0;
      if (dug < DIG) { f.v = 0; return 0; }
      if (f.meal && near > L * 0.4 && near < L * 1.5 && abs(aim) < 0.2) {
        const go = near - L * 0.24;
        f.leap = w.t; f.x0 = f.nx; f.y0 = f.ny; f.x1 = clamp(f.nx + cos(f.a + aim) * go * w.K / w.vw, 0.02, 0.98); f.y1 = clamp(f.ny + sin(f.a + aim) * go * w.K / w.vh, 0.02, 0.98); f.a += aim;
        return 0;
      }
      /* now and then it stops, one ear on the snow */
      if (w.t > f.halt + 3.4) f.halt = w.t + 5 + 11 * h2(f.seed, Math.round(w.t));
      const stand = urge < 0.1 && w.t > f.halt;
      toward(f, stand ? 0 : aim, 1.1 + 3 * urge, dt, 0.6 + 2.6 * urge);
      f.v = lerp(f.v, stand ? 0 : f.cruise * (1 + 2.7 * urge), min(1, dt * 4));
      f.phase += f.v * dt / (L * 0.075);
      /* a print each time a paw comes down */
      const n = Math.floor(f.phase / PI * 1.6);
      if (n !== f.steps) {
        f.steps = n; const s = n % 2 ? 1 : -1, c = cos(f.a), q = sin(f.a);
        for (const [px, py] of [[0.02, 0.045 * s]]) w.track(f.nx * w.vw + (c * px - q * py) * L * w.K, f.ny * w.vh + (q * px + c * py) * L * w.K);
      }
      return f.v;
    },
    draw(f, pen, C) {
      const air = f.high || 0, dug = pen.t - f.dig, down = dug >= 0 && dug < DIG ? sstep(0, 0.1, dug) * (1 - sstep(DIG - 0.3, DIG, dug)) : 0, amp = clamp(f.v / 40, 0, 1.5) * 0.075;
      const rim = (col, d, w) => C.rim && d < w ? C.rim : col;
      both(s => {
        const g = sin(f.phase + (s > 0 ? 0 : PI)) * amp, fore = 0.17 + g + 0.16 * air, hind = -0.18 - g - 0.2 * air;
        pen.limb(0.1, s * 0.06, fore, s * 0.128, 0.034, 0.028, { skin: q => q > 0.45 ? C.sock : C.coat });
        pen.limb(-0.15, s * 0.07, hind, s * 0.138, 0.042, 0.028, { skin: q => q > 0.45 ? C.sock : C.coat });
      });
      /* the brush: swings as it walks, and wags hard while it digs */
      const wag = down > 0.2 ? 0.55 * sin(pen.t * 15) : 0.34 * sin(f.phase * 0.5) + 0.2 * sin(pen.t * 1.4 + f.seed) - clamp(f.turn, -1, 1) * 0.4;
      const tail = [[-0.22, 0], [-0.31, 0.03 * wag], [-0.42, 0.12 * wag], [-0.53, 0.26 * wag], [-0.61, 0.38 * wag]], wide = [0.035, 0.078, 0.1, 0.078, 0.02];
      for (let j = 0; j < 4; j++) pen.limb(tail[j][0], tail[j][1], tail[j + 1][0], tail[j + 1][1], wide[j], wide[j + 1], { skin: (q, v) => j === 3 || (j === 2 && q > 0.55) ? C.pale : abs(v) > 0.8 ? (C.rim || C.dark) : C.coat });
      const x0 = -0.03 * down;
      pen.shape(TRUNK, x0, 0, 0, 1 - 0.18 * down, 1, { round: 0.08, skin: (a, b, d) => rim(abs(b) < 0.02 && a < 0.14 ? C.dark : d < 0.014 ? mixC(C.coat, C.pale, 0.4) : C.coat, d, 0.014) });
      if (down > 0.25) {
        /* head under: a collar of thrown snow, and flakes still coming down */
        const white = pen.dark ? [238, 244, 250] : [255, 255, 255], shade = [170, 190, 212];
        for (let j = 0; j < 7; j++) { const a = (j / 6 - 0.5) * 3.4, r = (0.13 + 0.05 * h2(f.seed, j)) * down; pen.shape(FLAKES, 0.2 + cos(a) * r, sin(a) * r * 1.15, 0, 0.055, 0.05, { round: 0.6, c: j % 2 ? white : shade }); }
        for (let j = 0; j < 12; j++) { const h = q => h2(f.seed + j, q), a = (h(1) - 0.5) * 3.6, r = 0.16 + 0.34 * h(2) * min(1, dug * 3); pen.glyph(0.2 + cos(a) * r, sin(a) * r, h(3) > 0.5 ? "*" : ".", pen.dark ? white : [120, 144, 172], down * (1 - dug / DIG)); }
        return;
      }
      const look = clamp(f.turn, -1, 1) * 0.06 + (f.v < 6 ? 0.045 * sin(pen.t * 0.9 + f.seed) : 0), hx = 0.25 + 0.03 * air;
      pen.limb(0.15, 0, hx, look, 0.066, 0.06, { c: C.coat });
      pen.shape(MASK, hx, look, look * 2.4, 1, 1, { round: 0.06, skin: (a, b, d) => a > 0.175 ? [28, 24, 26] : rim(a > 0.0 && abs(b) > 0.03 + 0.38 * max(0, 0.11 - a) ? C.pale : a > 0.13 ? mixC(C.coat, C.dark, 0.3) : C.coat, d, 0.013) });
      both(s => pen.shape(EAR, hx - 0.03, look + s * 0.082, s * 0.1, 1.25, s * 1.25, { round: 0.03, skin: (a, b, d) => d > 0.014 ? C.ear : C.rim || C.dark }));
      both(s => pen.eye(hx + 0.075, look + s * 0.055, C.pale));
    }
  };

  /* ── Chinese dragon ── */
  /* a dragon's head from the side: a domed brow, a long straight nose and a soft jaw. Up is -y */
  const PROFILE = outline([[-0.046, -0.004], [-0.038, -0.034], [-0.008, -0.043], [0.02, -0.035], [0.036, -0.02], [0.06, -0.016], [0.08, -0.021], [0.095, -0.012], [0.096, 0.008], [0.08, 0.02], [0.05, 0.023], [0.02, 0.033], [-0.01, 0.041], [-0.038, 0.03]]);
  const PRICK = outline([[0.012, 0], [-0.004, -0.013], [-0.034, -0.015], [-0.062, -0.002], [-0.036, 0.008], [-0.004, 0.009]]);
  const TUFT = outline([[0.02, 0], [0, 0.028], [-0.05, 0.036], [-0.1, 0.018], [-0.15, 0.022], [-0.12, 0], [-0.14, -0.016], [-0.08, -0.03], [-0.02, -0.024]]);
  /* the flaming pearl every dragon chases */
  const pearl = {
    air: true, count: 3, spread: 2,
    move(p, age, dt, K) { p.x += sin(age * 0.8 + p.seed) * 9 * K * dt; p.y += cos(age * 0.65 + p.seed) * 7 * K * dt; },
    draw(p, x, y, t, c, P) {
      /* a round, glowing pearl in a ring of little flames */
      for (let j = 0; j < 6; j++) { const a = j / 6 * TAU + t * 1.1 + p.seed, w = 0.85 + 0.15 * sin(t * 7 + j * 2 + p.seed); c.text(x + cos(a) * 21 * w, y + sin(a) * 21 * w, j % 2 ? "*" : "+", j % 2 ? [255, 190, 76] : [238, 116, 52], 0.95, 1.1); }
      const rim = P.dark ? [238, 190, 112] : [222, 160, 84], pale = [255, 236, 196];
      c.block(x, y, 2.5, 1.3, rim, 1, 0.5); c.block(x, y, 1.6, 2, rim, 1); c.block(x, y, 1.7, 1.1, pale, 1); c.block(x, y, 1, 1.5, pale, 1); c.block(x - 4, y - 4, 0.6, 0.45, [255, 255, 255], 1);
    }
  };
  /* a firework goes up where you click; when it has burst, the nearest dragons come round to see */
  const firework = {
    size: 74, life: 2.3, over: true, reach: 170, curious: 2,
    draw(e, age, pen, P) {
      const hues = [[[255, 210, 90], [240, 84, 60]], [[255, 236, 170], [236, 164, 40]], [[180, 240, 200], [60, 180, 130]], [[255, 196, 220], [226, 80, 140]]], [hot, cool] = hues[e.seed % hues.length], fade = 1 - (age / 2.3) ** 2;
      if (age < 0.35) pen.halo(0, 0, 9, hot, (1 - age / 0.35) * 0.9);
      for (const [n, far, turn] of [[16, 2.5, 0], [11, 1.6, 0.2], [6, 0.8, 0.5]]) for (let j = 0; j < n; j++) {
        const a = turn + j / n * TAU, reach = q => far * (1 - Math.exp(-max(0, age - q) * 3.2)) * (0.92 + 0.16 * h2(e.seed, j));
        for (let q = 0; q < 5; q++) {
          const at = age - q * 0.1; if (at <= 0) break;
          const d = reach(q * 0.1), twinkle = 0.7 + 0.3 * sin(age * 22 + j * 3 + q);
const x = cos(a) * d, y = sin(a) * d + 0.16 * at * at, c = P.dark ? mixC(hot, cool, q / 4) : mixC(cool, hot, 0.25), show = fade * twinkle * (1 - q * 0.17);
          if (q < 3) pen.spark(x, y, q ? "+" : "*", c, mixC(c, [255, 255, 255], 0.6), show); else pen.glyph(x, y, ".", c, show);
        }
      }
    }
  };
  const STEP = 5, JOINTS = 40, WEAVE = 230;
  species.dragons = {
    food: pearl, layer: 4, reach: 0.13, effect: firework, kinds: [["blue", "#5c9ee4"], ["red", "#cf3b2c"], ["jade", "#2f9e78"], ["gold", "#e0a52e"]],
    name: "dragons", size: [490, 530], depth: [0.9, 1], speed: [58, 70], crowd: 0.15, space: 0.7, wander: 0.5, enter: 0.2,
    lift: 11, high: () => 0.8,
    colours: P => [
      { scale: [104, 164, 232], dark: [66, 116, 192], belly: [222, 236, 250], mane: [52, 176, 160], horn: [232, 214, 164], eye: [255, 206, 64], brow: 0.68 },
      { scale: [204, 58, 46], dark: [156, 38, 38], belly: [246, 206, 130], mane: [248, 170, 62], horn: [250, 232, 186], eye: [255, 206, 64] },
      { scale: [70, 176, 134], dark: [36, 124, 98], belly: [226, 238, 190], mane: [240, 196, 104], horn: [250, 238, 204], eye: [255, 206, 64] },
      { scale: [236, 186, 74], dark: [198, 138, 40], belly: [255, 242, 200], mane: [214, 82, 54], horn: [255, 246, 226], eye: [96, 232, 168] }
    ],
    make(f) { const lap = f.j * 2.4 + 5.6; f.nx = 0.5 + 0.38 * cos(lap); f.ny = 0.5 + 0.35 * sin(lap); f.a = f.way = lap + PI / 2; f.v = f.cruise; f.trail = null; f.up = f.roll = cos(f.way) < 0 ? -1 : 1; },
    move(f, dt, aim, urge, w) {
      /* it swims through the air: the head weaves from side to side along its way, and the body follows where the head has been */
      if (!f.meal && f.flee < 0.02 && !(w.t > f.seekFrom && w.t < f.seekUntil)) {
        /* at ease it circles the pond, round the clock and not behind it */
        const lap = atan2((f.ny - 0.5) / 0.35, (f.nx - 0.5) / 0.38) + 0.6;
        aim = atan2((0.5 + 0.35 * sin(lap) - f.ny) * w.vh, (0.5 + 0.38 * cos(lap) - f.nx) * w.vw) - f.a; urge = 0.12;
      }
      const own = aim + atan2(sin(f.a - f.way), cos(f.a - f.way)), off = atan2(sin(own), cos(own));
      f.turn = lerp(f.turn, clamp(off * (0.7 + 1.8 * urge), -0.55 - urge, 0.55 + urge), min(1, dt * 4)); f.way += f.turn * dt;
      f.v = lerp(f.v, f.cruise * (1 + 1.6 * urge), min(1, dt * 2));
      f.phase += dt * f.v / WEAVE * TAU;
      f.a = f.way + 0.68 * sin(f.phase) * (1 - 0.6 * min(1, urge * 1.4));
      /* seen from the side, its back is always uppermost: when it turns about it rolls over, head first, and the body rolls where the head did */
      if (abs(cos(f.way)) > 0.2) f.up = cos(f.way) < 0 ? -1 : 1;
      f.roll += clamp(f.up - f.roll, -dt * 2.6, dt * 2.6);
      const X = f.nx * w.vw / w.K, Y = f.ny * w.vh / w.K, p = f.trail && f.trail[0], n = Math.ceil(f.L0 / STEP) + 2;
      if (!p || hypot(p[0] - X, p[1] - Y) > 60) f.trail = Array.from({ length: n }, (_, q) => { const b = q * STEP, side = 24 * sin(f.phase - b / WEAVE * TAU) - 24 * sin(f.phase); return [X - cos(f.way) * b - sin(f.way) * side, Y - sin(f.way) * b + cos(f.way) * side, f.roll]; });
      else {
        /* a point every few steps, evenly, however long the step */
        let d = hypot(p[0] - X, p[1] - Y);
        while (d >= STEP) { const q = f.trail[0], u = STEP / d; f.trail.unshift([lerp(q[0], X, u), lerp(q[1], Y, u), f.roll]); d -= STEP; }
        f.trail.length = n;
      }
      f.at = [X, Y];
      return f.v;
    },
    draw(f, pen, C) {
      if (!f.trail) return;
      const ca = cos(f.a), sa = sin(f.a), [X, Y] = f.at, first = hypot(f.trail[0][0] - X, f.trail[0][1] - Y);
      const spot = b => {
        let p = [X, Y, f.roll], q = f.trail[0], u = first > 0.01 ? b / first : 1;
        if (b > first) { const k = (b - first) / STEP, i = min(f.trail.length - 2, k | 0); p = f.trail[i]; q = f.trail[i + 1]; u = k - i; }
        const dx = (lerp(p[0], q[0], u) - X) / f.L0, dy = (lerp(p[1], q[1], u) - Y) / f.L0;
        return [dx * ca + dy * sa, dy * ca - dx * sa, lerp(p[2], q[2], u)];
      };
      const spine = Array.from({ length: JOINTS + 1 }, (_, j) => spot((0.03 + j / JOINTS * 0.92) * f.L0));
      const thick = u => (0.021 + 0.011 * sstep(0.04, 0.3, u)) * (1 - 0.76 * sstep(0.5, 1.02, u));
      const dir = j => { const a = spine[max(0, j - 1)], b = spine[min(JOINTS, j + 1)]; return atan2(a[1] - b[1], a[0] - b[0]); };
      /* in small cells there is room for scales, strands and toes */
      const rich = pen.grain > 0.21, pale = c => mixC(c, [255, 255, 255], 0.3), glint = mixC(C.scale, C.belly, 0.32);
      const shade = mul(C.mane, 0.8), wind = q => 0.13 * sin(pen.t * 2.8 - q * 0.55 + f.seed);
      /* a lock of mane, lying back from the spine and lifting off it by `lean` */
      const lock = (x, y, a, up, lean, k, c) => pen.shape(TUFT, x, y, a + up * lean, k, k * 0.95, { round: 0.03, ...(rich ? { skin: (u, v) => { const n = noise(u * 26, v * 150, 5); return n > 0.6 ? mul(c, 0.72) : n < 0.36 || u < -0.11 ? pale(c) : c; } } : { c }) });
      /* the tail ends in a long plume */
      const end = spine[JOINTS], ta = dir(JOINTS);
      for (const [turn, k] of rich ? [[0.8, 0.3], [-0.75, 0.3], [0.5, 0.46], [-0.45, 0.46], [0.2, 0.62], [0, 0.74]] : [[0.5, 0.42], [-0.45, 0.42], [0, 0.66]]) lock(end[0], end[1], ta + turn + wind(JOINTS), 0, 0, k, turn ? shade : C.mane);
      /* short legs with soft paws, tucked under the belly and trailing: the far pair in shade, then, over the body, the near one */
      const legs = near => { for (const [j, ph] of [[24, 0], [9, 1.6]]) {
        const [x, y, up] = spine[j - (near ? 0 : 2)], a = dir(j), swing = 0.22 * sin(f.phase + ph + (near ? 0 : PI)), r = thick(j / JOINTS), hip = a + up * PI / 2;
        const x0 = x + cos(hip) * r * 0.5, y0 = y + sin(hip) * r * 0.5, k = a + up * (1.95 + swing), kx = x0 + cos(k) * 0.042, ky = y0 + sin(k) * 0.042, p = a + up * (1.15 + swing * 1.6), hx = kx + cos(p) * 0.03, hy = ky + sin(p) * 0.03;
        const c = near ? C.scale : C.dark;
        /* a wisp of mane streams from the elbow */
        if (rich) lock(kx, ky, a + wind(j), -up, 0.35, near ? 0.3 : 0.24, near ? C.mane : shade);
        const hide = rich ? { skin: (u, v) => abs(v) < 0.75 && (u * 3 + (v > 0 ? 0.5 : 0)) % 1 < 0.34 ? mul(c, 0.72) : c } : { c };
        pen.limb(x0, y0, kx, ky, 0.016, 0.011, hide); pen.limb(kx, ky, hx, hy, 0.011, rich ? 0.009 : 0.011, hide);
        const toe = near ? C.horn : mul(C.horn, 0.75);
        if (rich) for (const [w, l] of [[1.5, 0.017], [0.8, 0.022], [0.1, 0.02]]) pen.limb(hx, hy, hx + cos(a + up * w) * l, hy + sin(a + up * w) * l, 0.005, 0.003, { skin: u => u > 0.55 ? toe : c });
        else pen.limb(hx, hy, hx + cos(a + up * 0.45) * 0.014, hy + sin(a + up * 0.45) * 0.014, 0.01, 0.008, { c: toe });
      } };
      legs(false);
      /* the mane streams all down its back, thickest at the neck */
      for (let j = JOINTS - 1; j >= 1; j--) {
        const [x, y, up] = spine[j], a = dir(j), r = thick(j / JOINTS), h = a - up * PI / 2, k = lerp(0.62, 0.24, sstep(0.05, 0.75, j / JOINTS)) * (j % 2 ? 1 : 0.84);
        lock(x + cos(h) * r * 0.6, y + sin(h) * r * 0.6, a + wind(j), up, lerp(0.8, 0.5, sstep(0.05, 0.5, j / JOINTS)), k, j % 2 ? C.mane : shade);
      }
      /* the body from the side: plain scales, and a pale belly in broad plates */
      for (let j = JOINTS - 1; j >= 0; j--) {
        const [ax, ay] = spine[j + 1], [bx, by, up] = spine[j];
        /* finer: scales in rows, each row half a scale behind the last, light along the back; and a dark line between the plates */
        pen.limb(ax, ay, bx, by, thick((j + 1) / JOINTS), thick(j / JOINTS), { skin: rich ? (u, v) => {
          /* the round end behind would hide the scales of the piece before it */
          if (u <= 0 && j < JOINTS - 1) return null;
          const w = v * up, row = Math.floor((w + 1) / 0.36);
          if (w > 0.34) return w < 0.46 ? mul(C.scale, 0.62) : u < 0.3 ? mul(C.belly, 0.72) : C.belly;
          const p = (u + (row % 2) * 0.5) % 1;
          return p < 0.32 ? C.dark : p > 0.68 && w < -0.1 ? glint : C.scale;
        } : (u, v) => v * up > 0.34 ? (j % 3 ? C.belly : mul(C.belly, 0.8)) : C.scale });
      }
      legs(true);
      /* the head, in profile; `s` turns it over with the roll, never quite edge on */
      const s = (f.roll < 0 ? -1 : 1) * max(0.4, abs(f.roll));
      for (const [q, lean, k] of [[0, 1.05, 0.5], [1, 0.65, 0.6], [2, 0.2, 0.5], [3, -0.3, 0.32]]) lock(-0.026 - q * 0.004, s * (-0.022 + q * 0.013), wind(-q), s, lean, k, q % 2 ? shade : C.mane);
      const horn = (x, c) => {
        const ring = rich ? { skin: u => (u * 4) % 1 < 0.3 ? mul(c, 0.74) : c } : { c };
        if (rich) pen.limb(x - 0.02, s * -0.078, x - 0.002, s * -0.108, 0.006, 0.003, { c });
        pen.limb(x, s * -0.036, x - 0.022, s * -0.082, rich ? 0.007 : 0.009, rich ? 0.006 : 0.008, ring); pen.limb(x - 0.022, s * -0.082, x - 0.062, s * -0.118, rich ? 0.006 : 0.008, rich ? 0.003 : 0.006, ring);
      };
      horn(0.022, mul(C.horn, 0.74));
      /* a little beard under the jaw */
      if (rich) for (const [x, k] of [[0.034, 0.2], [0.018, 0.28], [0, 0.34]]) lock(x, s * 0.024, wind(x * 60), -s, 0.7, k, x === 0.018 ? shade : C.mane);
      pen.shape(PROFILE, 0, 0, 0, 1, s, { round: 0.035, skin: (u, v) => rich && u > 0.03 && abs(v - 0.009 + 0.12 * max(0, 0.05 - u)) < 0.0035 ? mul(C.dark, 0.5)
        : rich && hypot(u - 0.083, v + 0.011) < 0.005 ? mul(C.dark, 0.4)
        : rich && u < 0.006 && v < 0.012 && (u * 70 + (Math.floor(v * 90) & 1) * 0.5 + 9) % 1 < 0.32 ? C.dark
        : rich && v < -0.012 && u > 0.03 ? glint
        : u > 0.084 && v < 0 ? mixC(C.belly, [226, 128, 140], 0.6) : v > 0.012 ? C.belly : C.scale });
      horn(-0.006, C.horn);
      pen.shape(PRICK, -0.024, s * -0.018, s * 0.35, 1, s, { round: 0.02, skin: (u, v, d) => d > 0.0065 ? mixC(C.belly, [226, 128, 140], 0.4) : C.scale });
      /* a short brow slants down to the nose over a narrow, bright eye with a slit pupil */
      pen.limb(0.008, s * -0.026, 0.036, s * -0.016, 0.005, 0.005, { c: mul(C.dark, C.brow || 0.45) });
      if (rich) pen.spark(0.018, s * -0.0105, ".", C.eye, [40, 16, 12], 1);
      pen.spark(0.013, s * -0.012, ".", mul(C.eye, 0.8), [40, 16, 12], 1); pen.spark(0.024, s * -0.009, "|", C.eye, [40, 16, 12], 1);
      /* two long whiskers, streaming from the nose */
      for (const [side, len] of [[1, 1], [-1, 0.8]]) {
        let x = 0.088, y = s * 0.006;
        for (let j = 1; j <= 12; j++) { const u = j / 12, nx = 0.088 + 0.05 * sin(u * 2.6) - 0.24 * len * u * u, ny = s * (0.006 + side * (0.085 * Math.sqrt(u) + 0.012 * u)) + 0.02 * u * sin(pen.t * 2 - j * 0.6 + side); pen.line(x, y, nx, ny, C.belly, 1); x = nx; y = ny; }
      }
    }
  };

  /*
   * ── where they live ──
   * `beach`, `meadow` and `sky` are asked for every open cell: they get its place, how much
   * of it may show near the clock, and `plot(tile, its alpha, glyph, its colour, its alpha)`.
   * The rest are drawn with the animals' pencil, put down by `put(x, y, size, angle, shadow)`.
   */
  const BOLE = outline([[0.95, 0], [0.94, 0.2], [0.6, 0.235], [0.2, 0.265], [-0.25, 0.24], [-0.6, 0.262], [-0.9, 0.225], [-1, 0.1], [-0.95, -0.02], [-1, -0.14], [-0.88, -0.23], [-0.5, -0.25], [-0.1, -0.27], [0.35, -0.24], [0.7, -0.25], [0.94, -0.2]]);
  const LILY = oval(1, 1), REED = outline([[0, 0.012], [0.3, 0.035], [0.7, 0.028], [1, 0]], true);
  const STONE = outline([[1, 0.05], [0.82, 0.55], [0.3, 0.78], [-0.35, 0.8], [-0.9, 0.42], [-1, -0.1], [-0.7, -0.6], [-0.1, -0.76], [0.6, -0.62]]);
  const MAPLE = outline([[1, 0], [0.55, 0.16], [0.6, 0.36], [0.72, 0.78], [0.3, 0.52], [0.06, 0.5], [-0.16, 0.86], [-0.24, 0.38], [-0.62, 0.42], [-0.4, 0.08], [-0.42, 0]], true);
  const KELP = outline([[0, 0], [0.25, 0.14], [0.55, 0.2], [0.85, 0.1], [1, 0]], true);
  const SCALLOP = outline([[-0.45, 0.1], [-0.3, 0.2], [0.1, 0.5], [0.42, 0.38], [0.5, 0]], true);
  const STARFISH = outline(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.36 : 1; return [r * cos(i / 10 * TAU), r * sin(i / 10 * TAU)]; }));
  const BOUGHS = outline(Array.from({ length: 22 }, (_, i) => { const r = i % 2 ? 0.72 : 1; return [r * cos(i / 22 * TAU), r * sin(i / 22 * TAU)]; }));
  const shore = (x, s) => s.vh * 0.17 + 34 * s.K * (noise(x / 210, 3, 41) - 0.5) + 16 * s.K * sin(s.t * 0.55) + 7 * s.K * sin(x / 95 + s.t * 0.4);
  global.AsciiKoi.scenery = {
    beach(P, s) {
      const sand = P.dark ? [222, 190, 136] : [168, 128, 72], sea = P.dark ? [58, 140, 168] : [92, 168, 196], foam = P.dark ? [236, 246, 248] : [70, 132, 158];
      return (x, y, c, r, dim, plot) => {
        const d = (y - shore(x, s)) / s.K, h = h2(c, r);
        x /= s.z; y /= s.z;
        if (d < 0) {
          /* the sea: deeper further out, wavelets running along it and foam at its lip */
          const w = noise((x + s.t * 8) / 70, (y - s.t * 7) / 12, 9), lip = sstep(-16, 0, d), a = lerp(0.42, 0.2, sstep(-70, 0, d));
          if (lip > 0 && w + lip * 0.5 > 0.72) plot(foam, 0.5 * lip * dim, w > 0.55 ? "~" : "o", foam, 0.85 * lip * dim);
          else plot(sea, a * dim, w > 0.62 ? "~" : "-", mixC(sea, foam, 0.6), w > 0.62 ? 0.45 * dim : 0);
          return;
        }
        /* wet where the last wave reached, then dry sand in wind ripples */
        const wet = 1 - sstep(4, 34 - 16 * sin(s.t * 0.55), d), rip = sin((y + 30 * noise(x / 120, y / 90, 17)) / 7.5) + 0.7 * noise(x / 34, y / 20, 13);
        const g = rip > 1.16 ? (rip > 1.36 ? "~" : "-") : h < 0.05 ? "." : h < 0.065 ? "," : "";
        plot(sand, (0.07 + 0.12 * wet) * dim, g || ".", sand, g ? (rip > 1.16 ? 0.3 : 0.5) * dim : 0);
      };
    },
    shells(pen, P, s) {
      for (let j = 0; j < 11; j++) {
        const h = q => h2(j * 53 + 11, q), x = h(1) * s.vw, y = lerp(s.vh * 0.34, s.vh * 0.94, h(2)), a = h(3) * TAU;
        if (j % 4 === 0) { s.put(x, y, 27 * s.K, a, 1); pen.shape(STARFISH, 0, 0, 0, 1, 1, { round: 0.25, skin: (u, v) => hypot(u, v) < 0.2 || noise(u * 9, v * 9, j) > 0.68 ? [250, 178, 120] : [222, 104, 74] }); }
        else if (j % 4 === 3) { s.put(x, y, (12 + 8 * h(4)) * s.K, a, 1); pen.shape(LILY, 0, 0, 0, 1, 0.75, { round: 0.6, c: mixC([128, 124, 122], [176, 164, 150], h(5)) }); }
        else { s.put(x, y, 28 * s.K, a, 1); const c = [[246, 214, 196], [236, 170, 160], [240, 226, 200]][Math.floor(h(6) * 3)]; pen.shape(SCALLOP, 0, 0, 0, 1, 1, { round: 0.2, skin: (u, v) => abs(sin(atan2(v, u + 0.55) * 9)) < 0.3 ? mul(c, 0.72) : c }); }
      }
    },
    meadow(P, s) {
      const deep = P.dark ? [44, 108, 58] : [92, 150, 84], tip = P.dark ? [142, 196, 92] : [58, 122, 52];
      return (x, y, c, r, dim, plot) => {
        x /= s.z; y /= s.z;
        const h = h2(c, r), d = noise(x / 150, y / 120, 31) * 0.65 + noise(x / 42, y / 36, 8) * 0.35;
        /* the wind goes over the grass in slow gusts, and it leans as they pass */
        const wind = noise(x / 190 - s.t * 0.42, y / 240 + s.t * 0.06, 12), grows = h < 0.16 + 0.75 * sstep(0.35, 0.7, d);
        const g = h2(r, c) < 0.22 ? (h < 0.2 ? "," : '"') : wind > 0.6 ? "/" : wind > 0.4 ? "|" : "\\";
        plot(deep, (0.1 + 0.22 * sstep(0.35, 0.7, d)) * dim, g, mixC(deep, tip, 0.3 + 0.7 * sstep(0.42, 0.75, wind)), grows ? (0.34 + 0.4 * sstep(0.45, 0.75, wind)) * dim : 0);
      };
    },
    flowers(pen, P, s) {
      const hues = [[246, 244, 236], [250, 206, 84], [226, 110, 130], [150, 130, 230]], n = Math.round(clamp(s.vw * s.vh / 52000, 8, 34));
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 71 + 5, q), sway = noise(j * 3.1 - s.t * 0.42, j, 12) - 0.5, hue = mul(hues[Math.floor(h(4) * 4)], P.dark ? 0.92 : 0.96);
        const x = ((j * 0.618034 + 0.13 + h(1) * 0.05) % 1) * s.vw, y = ((j * 0.754878 + 0.3 + h(2) * 0.05) % 1) * s.vh, petals = h(5) > 0.5 ? 5 : 6;
        s.put(x + sway * 14 * s.K, y, (15 + 8 * h(3)) * s.K, h(6) * TAU + sway * 0.4, 1);
        for (let q = 0; q < petals; q++) pen.shape(PETAL, 0, 0, q / petals * TAU, 1, 1.25, { round: 0.2, skin: (u, v, d) => d < 0.05 ? mul(hue, 0.8) : hue });
        pen.shape(HEART, 0, 0, 0, 1.7, 1.7, { round: 0.3, c: h(4) > 0.25 && h(4) < 0.5 ? [186, 104, 40] : [248, 196, 66] });
      }
    },
    snow(P, s) {
      /* soft drifts, lit from the upper left, blue in the hollows, with a glint here and there */
      const lit = P.dark ? [214, 228, 242] : [255, 255, 255], low = P.dark ? [92, 124, 158] : [176, 196, 220], hill = (x, y) => noise(x / 260, y / 150, 19) * 0.7 + noise(x / 90, y / 60, 44) * 0.3;
      return (x, y, c, r, dim, plot) => {
        const X = x / s.K * 1.85, Y = y / s.K * 1.85, slope = clamp(0.5 + (hill(X, Y) - hill(X - 30, Y - 26)) * 3.6, 0, 1), h = h2(c, r), tw = sin(s.t * 1.6 + h * 4000);
        const glint = h < 0.02 && tw > 0.3;
        plot(mixC(low, lit, slope), (P.dark ? 0.2 + 0.2 * slope : 0.46 - 0.2 * slope) * dim, glint ? "*" : h < 0.1 ? "." : slope < 0.3 ? "~" : "-", P.dark ? [255, 255, 255] : [128, 152, 184], glint ? (tw - 0.3) * dim : h < 0.1 ? 0.3 * dim : slope < 0.24 ? 0.22 * dim : 0);
      };
    },
    /* the colour of a paw print */
    print: (P, place) => place === "snow" ? (P.dark ? [30, 54, 82] : [128, 152, 188]) : P.dark ? [84, 66, 44] : [150, 118, 74],
    firs(pen, P, s) {
      /* young firs seen from above, tier on tier, loaded with snow; the wind only just moves them */
      [[0.05, 0.2, 1], [0.95, 0.13, 1.15], [0.03, 0.8, 1.2], [0.97, 0.72, 0.95], [0.26, 0.02, 0.8], [0.72, 0.985, 0.9]].forEach(([X, Y, k], j) => {
        s.put(X * s.vw, Y * s.vh, 78 * k * s.K, j * 1.1 + 0.02 * sin(s.t * 0.8 + j), 2);
        for (let q = 0; q < 4; q++) {
          const r = 1 - q * 0.24, leaf = mixC(P.dark ? [30, 78, 66] : [58, 116, 92], P.dark ? [64, 122, 88] : [98, 152, 112], q / 3), white = P.dark ? [226, 236, 246] : [250, 252, 255];
          pen.shape(BOUGHS, 0, 0, q * 0.17, r, r, { round: 0.12, light: 0.8 + 0.12 * q, skin: (u, v, d) => noise(u * 6 + q * 3, v * 6, j) > 0.6 - 0.04 * q ? white : d < 0.06 ? mul(leaf, 0.74) : leaf });
        }
      });
    },
    snowfall(pen, P, s) {
      const n = Math.round(clamp(s.vw * s.vh / 15000, 24, 150)), H = s.vh + 40, col = P.dark ? [244, 248, 252] : [116, 142, 176];
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 37 + 9, q), v = 20 + 34 * h(1), y = (h(2) * H + s.t * v) % H - 20, x = ((h(3) * (s.vw + 60) + s.t * 7 + 16 * sin(s.t * (0.4 + h(4)) + j)) % (s.vw + 60)) - 30;
        pen.glyph(x, y, h(1) > 0.72 ? "*" : h(1) > 0.35 ? "+" : ".", col, 0.35 + 0.5 * h(1));
      }
    },
    ice(x, y, K) {
      /* long cracks, and the odd frozen bubble */
      const a = noise(x / (150 * K), y / (110 * K), 71), b = noise(x / (90 * K), y / (120 * K), 37), h = h2(Math.round(x), Math.round(y));
      return abs(a - 0.5) < 0.008 ? "/" : abs(b - 0.52) < 0.007 ? "\\" : h < 0.006 ? "o" : h < 0.02 ? "." : "";
    },
    night(P, s) {
      /* long grass after dark: barely there until something lights it */
      const deep = P.dark ? [18, 52, 44] : [132, 164, 142], tip = P.dark ? [62, 112, 78] : [70, 112, 84];
      return (x, y, c, r, dim, plot) => {
        x /= s.z; y /= s.z;
        const h = h2(c, r), d = noise(x / 130, y / 110, 53) * 0.65 + noise(x / 40, y / 34, 28) * 0.35, wind = noise(x / 230 - s.t * 0.2, y / 260, 14);
        const g = h2(r, c) < 0.2 ? "'" : wind > 0.58 ? "/" : wind > 0.42 ? "|" : "\\", grows = h < 0.3 + 0.6 * sstep(0.3, 0.7, d);
        plot(mixC(deep, tip, 0.25 * d), (0.2 + 0.26 * sstep(0.35, 0.7, d)) * dim, g, mixC(deep, tip, 0.4 + 0.6 * h), grows ? (P.dark ? 0.5 : 0.55) * dim : 0);
      };
    },
    mushrooms(pen, P, s) {
      const n = Math.round(clamp(s.vw * s.vh / 130000, 5, 14));
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 83 + 21, q), x = ((j * 0.618034 + 0.31) % 1) * s.vw, y = ((j * 0.754878 + 0.12) % 1) * s.vh, red = h(1) < 0.6, cap = red ? [176, 54, 48] : [158, 120, 82];
        for (let q = 0; q < 1 + Math.floor(h(2) * 3); q++) {
          s.put(x + (h(q + 5) - 0.5) * 62 * s.K, y + (h(q + 9) - 0.5) * 50 * s.K, (12 + 11 * h(q + 13)) * s.K, h(q + 3) * TAU, 1);
          pen.shape(LILY, 0, 0, 0, 1, 0.92, { round: 0.6, light: P.dark ? 0.72 : 1, skin: (u, v) => noise(u * 3.2 + j, v * 3.2, q + 7) > 0.64 ? [236, 226, 208] : cap });
        }
      }
    },
    sky(P, s) {
      /* clouds between the cranes and the pond, sliding back as they fly: lit from the upper left, grey beneath; for the dragons, at sunset */
      const lit = s.warm ? (P.dark ? [246, 200, 160] : [255, 240, 220]) : P.dark ? [214, 224, 232] : [255, 255, 255], grey = s.warm ? (P.dark ? [132, 82, 108] : [226, 178, 164]) : P.dark ? [104, 128, 146] : [172, 188, 202];
      const puffs = (x, y) => noise(x / 250, y / 120, 61) * 0.62 + noise(x / 92, y / 56, 27) * 0.27 + noise(x / 34, y / 26, 15) * 0.11;
      return (x, y, c, r, dim, plot) => {
        const X = x / s.K * 1.85 + s.t * 11, Y = y / s.K * 1.85 + s.t * 2, d = puffs(X, Y);
        if (d < 0.53) return;
        const body = sstep(0.53, 0.68, d), light = clamp(0.55 + (d - puffs(X - 26, Y - 22)) * 4.2, 0, 1), col = mixC(grey, lit, light);
        plot(col, (0.12 + (P.dark ? 0.44 : 0.66) * body) * dim, body < 0.2 ? "." : light > 0.7 ? ":" : light > 0.4 ? "=" : "+", P.dark ? mixC(col, [255, 255, 255], 0.4) : mul(grey, 0.86), (0.16 + 0.3 * body) * dim);
      };
    },
    pad(pen, P, p) {
      const h = h2(p.seed, 5), leaf = mixC(P.dark ? [24, 66, 62] : [150, 190, 170], P.dark ? [36, 78, 58] : [168, 198, 158], h), vein = mixC(leaf, P.dark ? [130, 176, 130] : [236, 246, 220], P.dark ? 0.26 : 0.5), rim = P.dark ? [112, 74, 66] : [150, 104, 88];
      pen.shape(LILY, 0, 0, 0, 1, 1, { round: 0.07, skin: (u, v, d) => {
        const a = atan2(v, u), r = hypot(u, v);
        if (abs(a) < 0.24 - 0.05 * r && r > 0.1) return null;
        return d < 0.045 ? rim : r > 0.12 && abs(sin(a * 5.5 + 0.3)) < 0.13 / (0.35 + r) ? vein : noise(u * 7, v * 7, p.seed) > 0.66 ? mul(leaf, 0.88) : leaf;
      } });
      if (!p.bloom) return;
      const out = p.seed % 2 ? [236, 130, 166] : [246, 232, 238], inn = p.seed % 2 ? [252, 206, 220] : [255, 250, 240];
      for (const [n, len, turn] of [[8, 0.78, 0], [7, 0.52, 0.3]]) for (let j = 0; j < n; j++)
        pen.shape(PETAL, 0, 0, turn + j / n * TAU, len, len * 0.8, { round: 0.14, light: len > 0.6 ? 0.9 : 1.08, skin: (u, v, d) => d < 0.035 ? mul(out, 0.76) : mixC(inn, out, sstep(0.3, 0.95, u)) });
      pen.shape(HEART, 0, 0, 0, 0.9, 0.9, { round: 0.1, c: [250, 200, 70] });
    },
    /* an old trunk seen from above: grained bark, a snapped branch, a sawn end with its rings, and moss creeping over it */
    log(pen, P, p) {
      const h = k => h2(p.seed, k), bark = P.dark ? [104, 74, 52] : [158, 122, 92], deep = mul(bark, 0.66), wood = P.dark ? [196, 158, 108] : [226, 194, 146], moss = P.dark ? [78, 122, 56] : [134, 172, 92], lush = P.dark ? [122, 164, 74] : [170, 202, 112], s = h(1) < 0.5 ? 1 : -1;
      pen.limb(-0.34, s * 0.16, -0.44, s * 0.42, 0.06, 0.045, { skin: u => u > 0.72 ? wood : bark });
      pen.shape(BOLE, 0, 0, 0, 1, 1, { round: 0.2, skin: (u, v, d) => {
        const m = noise(u * 3.4 + p.seed, v * 6, 21) + 0.22 * noise(u * 11, v * 13, 22) - (abs(v + s * 0.07) > 0.15 ? 0.1 : 0);
        if (m > 0.62) return m > 0.8 ? lush : moss;
        return noise(u * 2.6, v * 19 + p.seed, 23) > 0.6 ? deep : bark;
      } });
      pen.shape(LILY, 0.93, 0, 0, 0.075, 0.2, { round: 0.8, skin: (u, v) => hypot(u, v) < 0.45 ? mul(wood, 0.74) : wood });
    },
    /* a garden pond: mossy stones along its banks, and maple leaves adrift on the water */
    garden(pen, P, s) {
      const grey = P.dark ? [112, 120, 122] : [166, 172, 172], moss = P.dark ? [74, 112, 58] : [138, 172, 98];
      for (const [j, X, Y, k, dx, dy] of [[0, 0, 0, 74, 0, 6], [1, 0, 0, 50, 88, -4], [2, 0, 0, 40, 4, 76], [3, 1, 1, 80, -4, -10], [4, 1, 1, 52, -94, 4], [5, 1, 1, 42, 4, -90], [6, 1, 0, 46, 0, 8], [7, 1, 0, 32, -56, -2], [8, 0, 1, 48, 2, -8], [9, 0, 1, 32, 58, 4]]) {
        const tone = mul(grey, 0.84 + 0.3 * h2(j, 61));
        s.put(X * s.vw + dx * s.K, Y * s.vh + dy * s.K, k * s.K, h2(j, 62) * TAU, 2);
        pen.shape(STONE, 0, 0, 0, 1, 1, { round: 0.5, skin: (u, v) => { const m = noise(u * 2.2 + j * 5, v * 2.2, 33); return m > 0.6 ? moss : m > 0.52 ? mixC(moss, tone, 0.5) : noise(u * 7, v * 7, j) > 0.7 ? mul(tone, 0.84) : tone; } });
      }
      const n = Math.round(clamp(s.vw * s.vh / 150000, 4, 12)), hues = [[204, 62, 40], [226, 118, 44], [232, 168, 60], [170, 44, 44]];
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 67 + 3, q), W = s.vw + 80 * s.K, x = ((j * 0.618034 + 0.2 + s.t * (0.0016 + 0.0014 * h(1))) % 1) * W - 40 * s.K, y = ((j * 0.754878 + 0.42) % 1) * s.vh + 12 * s.K * sin(s.t * 0.23 + j * 2), hue = hues[Math.floor(h(2) * 4)];
        s.put(x, y, (17 + 6 * h(3)) * s.K, h(4) * TAU + 0.25 * sin(s.t * 0.31 + j), 1);
        pen.shape(MAPLE, 0, 0, 0, 1, 1, { round: 0.12, skin: (u, v) => abs(v) < 0.07 ? mul(hue, 0.72) : hue });
        pen.limb(-0.4, 0, -0.85, 0.08, 0.04, 0.03, { c: mul(hue, 0.7) });
      }
    },
    /* grassy banks at two corners, a nest with eggs on one of them, and duckweed drifting in rafts */
    banks(pen, P, s) {
      const turf = P.dark ? [58, 98, 50] : [134, 176, 100], lush = P.dark ? [84, 130, 60] : [160, 198, 116], n = Math.round(clamp(s.vw * s.vh / 160000, 4, 10));
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 59 + 17, q), W = s.vw + 100 * s.K, x = ((j * 0.618034 + 0.36 + s.t * 0.0013) % 1) * W - 50 * s.K, y = ((j * 0.754878 + 0.2) % 1) * s.vh;
        for (let q = 0; q < 8; q++) {
          const a = q * 2.4 + h(9), d = 11 * Math.sqrt(q);
          s.put(x + (cos(a) * d + sin(s.t * 0.4 + q)) * s.K, y + sin(a) * d * 0.8 * s.K, (5 + 3 * h(q)) * s.K, a, 1);
          pen.shape(LILY, 0, 0, 0, 1, 1, { round: 0.5, c: h(q + 11) < 0.5 ? (P.dark ? [104, 156, 62] : [142, 188, 88]) : P.dark ? [138, 184, 82] : [168, 206, 108] });
        }
      }
      for (const [j, X, Y, a] of [[0, 1, 0, PI * 0.75], [1, 0, 1, -PI * 0.25]]) {
        const cx = X * s.vw, cy = Y * s.vh, R = 150;
        s.put(cx, cy, R * s.K, 0, 2);
        pen.shape(LILY, 0, 0, 0, 1.12, 0.86, { round: 0.12, skin: (u, v, d) => d < 0.05 ? (P.dark ? [110, 84, 54] : [184, 154, 112]) : noise(u * 9, v * 9, j + 4) > 0.56 ? lush : turf });
        for (let q = 0; q < 15; q++) {
          /* blades leaning out over the water */
          const h = k => h2(j * 91 + q * 7 + 2, k), b = a + (q / 14 - 0.5) * 1.75, sway = 0.07 * sin(s.t * 0.8 + q * 0.7 + j);
          s.put(cx + cos(b) * R * 1.0 * s.K, cy + sin(b) * R * 0.76 * s.K, (40 + 34 * h(1)) * s.K, b + (h(2) - 0.5) * 0.9 + sway, 2);
          pen.shape(REED, 0, 0, 0, 1, 2.2, { round: 0.04, c: mixC(P.dark ? [66, 122, 58] : [104, 158, 84], P.dark ? [156, 186, 84] : [166, 196, 104], h(3)) });
        }
        if (j) continue;
        s.put(cx + cos(a) * 76 * s.K, cy + sin(a) * 76 * s.K, 40 * s.K, 0.4, 1);
        pen.shape(LILY, 0, 0, 0, 1, 0.88, { round: 0.35, skin: (u, v) => hypot(u, v) < 0.6 ? [92, 64, 40] : noise(atan2(v, u) * 5, hypot(u, v) * 9, 3) > 0.5 ? [196, 156, 92] : [156, 116, 66] });
        for (const [x, y, t] of [[-0.2, -0.16, 0.5], [0.24, -0.08, -0.6], [0, 0.26, 0.1]]) pen.shape(LILY, x, y, t, 0.27, 0.21, { round: 0.6, c: [238, 234, 214] });
      }
    },
    /* the sea floor along the bottom edge: kelp swaying up from it, and branching coral between */
    reef(pen, P, s) {
      const far = s.vh + 6 * s.K, deep = P.dark ? [38, 92, 66] : [112, 164, 124], tip = P.dark ? [104, 148, 70] : [156, 190, 112];
      for (const [j, X, tall] of [[0, 0.025, 230], [1, 0.075, 160], [2, 0.13, 105], [3, 0.88, 120], [4, 0.935, 190], [5, 0.98, 250]]) {
        const H = min(tall * s.K, s.vh * 0.6), n = 9; let x = X * s.vw, y = far, a = -PI / 2;
        for (let q = 0; q < n; q++) {
          const u = q / n, b = -PI / 2 + (0.1 + 0.32 * u) * sin(s.t * 0.7 - q * 0.5 + j * 1.7), len = H / n, leaf = mixC(deep, tip, u), side = q % 2 ? 1 : -1;
          s.put(x, y, len, b, 2);
          pen.shape(KELP, 0.3, 0, side * (0.75 + 0.12 * sin(s.t * 0.9 + q)), 1.9 - 0.7 * u, 1.9 - 0.7 * u, { round: 0.12, c: leaf });
          pen.limb(0, 0, 1, 0, 0.16, 0.14, { c: mul(leaf, 0.76) });
          x += cos(b) * len; y += sin(b) * len; a = b;
        }
        s.put(x, y, H / n, a, 2); pen.shape(KELP, 0, 0, 0, 1.7, 1.5, { round: 0.12, c: tip });
      }
      const hues = [[236, 116, 104], [240, 166, 84], [196, 112, 190]];
      const branch = (x, y, a, len, r, deep2, c) => {
        const nx = x + cos(a) * len, ny = y + sin(a) * len;
        pen.limb(x, y, nx, ny, r, r * 0.8, { skin: u => deep2 === 0 && u > 0.6 ? mixC(c, [255, 255, 255], 0.35) : c });
        if (deep2 > 0) for (const t of [-0.52, 0.46]) branch(nx, ny, a + t, len * 0.78, r * 0.78, deep2 - 1, c);
      };
      for (const [j, X, k] of [[0, 0.2, 62], [1, 0.055, 54], [2, 0.8, 70], [3, 0.955, 52], [4, 0.27, 40]]) {
        s.put(X * s.vw, far, k * s.K, 0, 2); branch(0, 0, -PI / 2 + 0.03 * sin(s.t * 0.6 + j), 0.5, 0.12, 3, P.dark ? hues[j % 3] : mixC(hues[j % 3], [255, 255, 255], 0.2));
      }
    },
    /* paper lanterns let go into the evening, rising slowly among the clouds */
    lanterns(pen, P, s) {
      const n = Math.round(clamp(s.vw * s.vh / 190000, 4, 9));
      for (let j = 0; j < n; j++) {
        const h = q => h2(j * 43 + 29, q), H = s.vh + 160 * s.K, y = s.vh + 80 * s.K - ((j * 0.754878 + 0.1) * H + s.t * (6 + 5 * h(1)) * s.K) % H, x = ((j * 0.618034 + 0.09) % 1) * s.vw + 16 * s.K * sin(s.t * 0.24 + j * 2.3), glow = 0.9 + 0.1 * sin(s.t * 3 + j * 4), red = mul([224, 66, 44], glow);
        s.put(x, y, (24 + 10 * h(2)) * s.K, 0.07 * sin(s.t * 0.7 + j), 3);
        pen.limb(0, 0.85, 0, 1.45, 0.06, 0.05, { c: [240, 190, 80] });
        pen.shape(LILY, 0, 0, 0, 0.95, 0.8, { round: 0.6, skin: (u, v) => abs(v) > 0.86 ? [240, 190, 80] : hypot(u * 1.2, v) < 0.5 ? mixC(red, [255, 206, 110], 0.6 * glow) : abs(sin(u * 5.2)) < 0.24 ? mul(red, 0.78) : red });
        pen.limb(-0.32, -0.78, 0.32, -0.78, 0.1, 0.1, { c: [240, 190, 80] }); pen.limb(-0.32, 0.78, 0.32, 0.78, 0.1, 0.1, { c: [240, 190, 80] });
      }
    },
    reeds(pen, P, s) {
      /* tufts leaning in over the water from its banks */
      for (const [j, X, Y, a] of [[0, 0, 0.3, 0.15], [1, 0, 0.78, -0.35], [2, 1, 0.22, PI - 0.2], [3, 1, 0.66, PI + 0.3], [4, 0.24, 0, PI / 2 - 0.2], [5, 0.8, 0, PI / 2 + 0.25]]) {
        const x = X * s.vw - cos(a) * 14 * s.K, y = Y * s.vh - sin(a) * 14 * s.K, sway = 0.05 * sin(s.t * 0.7 + j * 1.9);
        for (let q = 0; q < 9; q++) {
          const h = k => h2(j * 97 + q * 13 + 3, k), b = a + (q / 8 - 0.5) * 1.5 + (h(1) - 0.5) * 0.2 + sway * (0.6 + h(2)), len = (72 + 64 * h(3)) * s.K;
          s.put(x + (q - 4) * -sin(a) * 6 * s.K, y + (q - 4) * cos(a) * 6 * s.K, len, b, 3);
          if (q % 3 === 1) {
            pen.limb(0, 0, 1.02, 0, 0.012, 0.008, { c: P.dark ? [128, 146, 84] : [120, 140, 74] });
            pen.limb(0.76, 0, 0.94, 0, 0.045, 0.045, { c: [140, 88, 50] });
          } else pen.shape(REED, 0, 0, 0, 1, 1.5, { round: 0.03, c: mixC(P.dark ? [62, 116, 62] : [90, 148, 84], P.dark ? [142, 172, 82] : [150, 178, 92], h(4)) });
        }
      }
    }
  };
})(typeof window !== "undefined" ? window : globalThis);

const FONT_URL = new URL("./fonts/geist-mono.woff2", import.meta.url).href;
/*
 * ASCII Pond as a background for any web page or web-based app.
 *
 *   import { createBackground } from "./ascii-pond.js";
 *   const pond = createBackground(document.querySelector("#backdrop"), { animals: ["koi", "ducks"], theme: "auto" });
 *
 * See ascii-pond.d.ts for every option and HANDOFF.md for how to fit it into an app.
 */
export const ANIMALS = ["koi", "jellyfish", "turtles", "ducks", "frogs", "crabs", "foxes", "dragonflies", "butterflies", "fireflies", "cranes", "dragons"];

const NIGHT = { ink: "#ebe6dc", accent: "#e8784f", koiLight: "#ece6da", koiDark: "#3a3632", dark: true };
export const THEMES = {
  pond: { water: "#0e2a32", ...NIGHT },
  black: { water: "#0a0b0c", ...NIGHT },
  light: { water: "#f1f1ef", ink: "#1c1a17", accent: "#9e3214", koiLight: "#f7f2e8", koiDark: "#2b2723", dark: false }
};

const DETAIL = { chunky: 1.35, normal: 1, fine: 0.7 };
/* the least and the most each number may be, as in the extension's own settings */
const RANGE = { amount: [0.2, 2.6], size: [0.5, 1.7], scenerySize: [0.5, 1.7], speed: [0.3, 2], opacity: [0, 1] };
const USUAL = { animals: ["koi"], theme: "auto", amount: 1, size: 1, speed: 1, detail: "normal", scenery: true, scenerySize: 1, power: "balanced", opacity: 1, interactive: false, quiet: null, colours: {} };
/* a press on one of these is meant for the app, not the pond */
const CONTROLS = "a, button, input, textarea, select, label, summary, dialog, [contenteditable], [role=button], [role=dialog], [data-pond-ignore]";

let font = null;
const loadFont = url => {
  if (!url || typeof FontFace === "undefined") return Promise.resolve();
  return font ||= new FontFace("Geist Mono", `url("${url}") format("woff2")`, { weight: "100 900" }).load().then(f => { document.fonts.add(f); }).catch(() => { font = null; });
};

function checked(options) {
  const o = {};
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined) continue;
    if (key === "fontUrl" || key === "reducedMotion") { o[key] = value; continue; }
    if (!(key in USUAL)) throw new Error(`ASCII Pond: there is no option "${key}". Options: ${Object.keys(USUAL).join(", ")}, fontUrl, reducedMotion`);
    if (key === "animals") {
      const names = [].concat(value), odd = names.filter(n => !ANIMALS.includes(n));
      if (odd.length || !names.length) throw new Error(`ASCII Pond: unknown animals "${odd.join(", ")}". Choose from: ${ANIMALS.join(", ")}`);
      /* the engine wants each one once, in its own order */
      o.animals = ANIMALS.filter(n => names.includes(n));
    } else if (RANGE[key]) {
      if (!Number.isFinite(value)) throw new Error(`ASCII Pond: ${key} must be a number`);
      o[key] = Math.min(RANGE[key][1], Math.max(RANGE[key][0], value));
    } else if (key === "theme" && typeof value === "string" && value !== "auto" && !THEMES[value]) throw new Error(`ASCII Pond: unknown theme "${value}". Choose auto, pond, black, light, or give the colours`);
    else if (key === "detail" && !DETAIL[value]) throw new Error("ASCII Pond: detail is chunky, normal or fine");
    else if (key === "power" && !["full", "balanced", "saver"].includes(value)) throw new Error("ASCII Pond: power is full, balanced or saver");
    else o[key] = value;
  }
  return o;
}

export function createBackground(host, options = {}) {
  if (!(host instanceof Element)) throw new Error("ASCII Pond: give the element the pond should fill");
  const { fontUrl = FONT_URL, reducedMotion, ...rest } = checked(options);
  let o = { ...USUAL, ...rest };
  const night = matchMedia("(prefers-color-scheme: dark)"), canvas = document.createElement("canvas"), stopped = new AbortController(), { signal } = stopped;
  const reduce = reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";
  host.prepend(canvas);

  const palette = () => typeof o.theme === "object" ? { ...THEMES[o.theme.dark === false ? "light" : "pond"], ...o.theme } : THEMES[o.theme === "auto" ? (night.matches ? "pond" : "light") : o.theme];
  const settings = () => ({ amount: o.amount, size: o.size, pace: o.speed, cell: DETAIL[o.detail], off: o.colours, scenery: o.scenery, scene: o.scenerySize, power: o.power });
  /* where the animals fade so that the words over them can be read: up to two boxes, in the canvas's own pixels */
  const calm = i => () => {
    const el = [].concat(typeof o.quiet === "function" ? o.quiet() : o.quiet || [])[i];
    if (!el) return null;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : el, c = canvas.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { left: r.left - c.left, right: r.left + r.width - c.left, top: r.top - c.top, bottom: r.top + r.height - c.top, width: r.width, height: r.height } : null;
  };
  const pond = globalThis.AsciiKoi.createPond({ canvas, palette, reduce, animals: o.animals, settings: settings(), dim: calm(0), veil: calm(1) });

  let asked = false, on = false, seen = true, gone = false;
  const fit = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (gone || !w || !h) return;
    pond.size(w, h);
    if (!on) { on = true; pond.start(); }
  };
  /* scrolled out of sight: no work */
  const rest_ = () => { if (!gone) pond.pause(asked || !seen); };
  const dress = () => { canvas.style.opacity = o.opacity; host.style.backgroundColor = palette().water; };
  const sizes = new ResizeObserver(fit), sights = new IntersectionObserver(all => { seen = all[all.length - 1].isIntersecting; rest_(); });
  dress(); fit(); sizes.observe(host); sights.observe(host);
  loadFont(fontUrl).then(() => { if (!gone && on) pond.colors(); });
  night.addEventListener("change", () => { if (o.theme === "auto") { dress(); if (on) pond.colors(); } }, { signal });

  const spot = (x, y) => { const c = canvas.getBoundingClientRect(); return x >= c.left && x <= c.right && y >= c.top && y <= c.bottom ? [x - c.left, y - c.top] : null; };
  const touch = (x, y) => { const p = !gone && spot(x, y); if (p) pond.touch(...p); };
  const feed = (x, y) => { const p = !gone && spot(x, y); if (p) pond.feed(...p); };
  /* the app lies over the pond, so listen on the page, and answer only where there is nothing: no control and no words of the app's */
  const wordy = el => [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim());
  const free = e => o.interactive && !e.defaultPrevented && e.target instanceof Element && !e.target.closest(CONTROLS) && !wordy(e.target) && spot(e.clientX, e.clientY);
  /* a double click on nothing would select the nearest words */
  addEventListener("mousedown", e => { if (e.detail > 1 && free(e)) e.preventDefault(); }, { signal });
  addEventListener("click", e => { if (free(e) && !String(getSelection())) touch(e.clientX, e.clientY); }, { signal });
  addEventListener("dblclick", e => { if (free(e)) feed(e.clientX, e.clientY); }, { signal });

  return {
    canvas,
    get options() { return { ...o }; },
    get count() { return pond.count; },
    set(changes = {}) {
      if (gone) return;
      const { fontUrl: _, reducedMotion: __, ...next } = checked(changes), before = o;
      o = { ...o, ...next };
      dress();
      if (!on) return;
      if (o.animals.join() !== before.animals.join()) pond.animals(o.animals);
      pond.adjust(settings());
      if (o.theme !== before.theme) pond.colors();
    },
    touch, feed,
    pause(v = true) { asked = !!v; rest_(); },
    destroy() {
      if (gone) return;
      gone = true;
      stopped.abort(); sizes.disconnect(); sights.disconnect();
      pond.dispose();
      canvas.remove();
      host.style.backgroundColor = "";
    }
  };
}
