/*
 * The other animals of the pond: butterfly, dragonfly, frog, crab, jellyfish
 * and crane. Each is drawn by the koi's engine (pond.js) from sculpted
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
    food: flies, layer: 2, reach: 0.95, kinds: [["green", "#68ac3e"], ["blue", "#3f8fd0"], ["brown", "#b08c4a"], ["lime", "#9ebe3a"]],
    name: "frogs", size: [104, 122], depth: [0.7, 1], speed: [130, 175], crowd: 0.5, space: 0, wander: 0.8,
    high: f => f.high || 0, bob: f => 16 * (f.high || 0),
    colours: P => [
      { skin: [112, 190, 62], spot: [34, 82, 34], line: [206, 214, 106], ring: [250, 206, 80] },
      { skin: [62, 142, 208], spot: [22, 44, 88], line: [168, 224, 246], ring: [250, 190, 70] },
      { skin: [176, 140, 74], spot: [92, 62, 36], line: [230, 206, 140], ring: [244, 196, 92] },
      { skin: [158, 190, 58], spot: [82, 104, 30], line: [236, 236, 150], ring: [240, 120, 60] }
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
      both(s => { pen.shape(BULGE, 0.235, s * 0.115, 0, 1, 1, { round: 0.05, c: mixC(C.skin, C.line, 0.45) }); pen.eye(0.25, s * 0.135, C.ring); });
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
      both(s => { pen.limb(0.16, s * 0.055, 0.215, s * 0.065, 0.016, 0.02, { c: C.deep }); pen.eye(0.225, s * 0.068, C.pale); });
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

  /*
   * ── where they live ──
   * `beach`, `meadow` and `sky` are asked for every open cell: they get its place, how much
   * of it may show near the clock, and `plot(tile, its alpha, glyph, its colour, its alpha)`.
   * The rest are drawn with the animals' pencil, put down by `put(x, y, size, angle, shadow)`.
   */
  const LILY = oval(1, 1), REED = outline([[0, 0.012], [0.3, 0.035], [0.7, 0.028], [1, 0]], true);
  const SCALLOP = outline([[-0.45, 0.1], [-0.3, 0.2], [0.1, 0.5], [0.42, 0.38], [0.5, 0]], true);
  const STARFISH = outline(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.36 : 1; return [r * cos(i / 10 * TAU), r * sin(i / 10 * TAU)]; }));
  const shore = (x, s) => s.vh * 0.17 + 34 * s.K * (noise(x / 210, 3, 41) - 0.5) + 16 * s.K * sin(s.t * 0.55) + 7 * s.K * sin(x / 95 + s.t * 0.4);
  global.AsciiKoi.scenery = {
    beach(P, s) {
      const sand = P.dark ? [222, 190, 136] : [168, 128, 72], sea = P.dark ? [58, 140, 168] : [92, 168, 196], foam = P.dark ? [236, 246, 248] : [70, 132, 158];
      return (x, y, c, r, dim, plot) => {
        const d = (y - shore(x, s)) / s.K, h = h2(c, r);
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
    sky(P, s) {
      /* clouds between the cranes and the pond, sliding back as they fly: lit from the upper left, grey beneath */
      const lit = P.dark ? [214, 224, 232] : [255, 255, 255], grey = P.dark ? [104, 128, 146] : [172, 188, 202];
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
