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
