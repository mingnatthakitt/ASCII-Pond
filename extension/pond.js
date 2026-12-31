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
