/*
 * The page around the pond: the clock and the day (or your own words) in
 * character cells, the date under them, search and shortcuts, the three waters,
 * the animals, and the controls.
 *
 * Modified from ASCII Koi for this extension: the animals, search, shortcuts,
 * and settings kept in the extension's own storage.
 *
 *   ?animal=koi,frogs            one animal, or several to mix: koi|jellyfish|turtles|ducks|frogs|crabs|foxes|dragonflies|butterflies|fireflies|cranes|dragons
 *   ?theme=pond|black|light    the water (remembered when you switch)
 *   ?title=One%20Page&tag=is%20all%20you%20need   your own words instead of the clock
 *   ?ui=0                       no controls (for a wallpaper or a recording)
 *   ?gpu=0                      the pond paints every cell itself, without the graphics card
 *   keys: 1 2 3 or T for the water, A for the next animal, space to pause
 */
(async () => {
  "use strict";
  const { createPond, AsciiMark } = window.AsciiKoi;
  const root = document.documentElement;
  const q = new URLSearchParams(location.search);
  const THEMES = ["pond", "black", "light"];
  /* in the water, on it, on the ground, in the air */
  const ANIMALS = ["koi", "jellyfish", "turtles", "ducks", "frogs", "crabs", "foxes", "dragonflies", "butterflies", "fireflies", "cranes", "dragons"];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /*
   * Settings live in the extension's storage: Safari may give the page a new
   * address each time it starts, and localStorage goes with the address. Opened
   * as a plain page, there is only localStorage.
   */
  const area = (globalThis.browser || globalThis.chrome)?.storage?.local;
  const saved = {};
  const LOCAL = "ascii-pond";
  try { Object.assign(saved, area ? await area.get(["theme", "animal", "animals", "shortcuts", "search", "settings"]) : JSON.parse(localStorage.getItem(LOCAL) || "{}")); } catch (e) { /* start fresh */ }
  const save = (key, v) => {
    saved[key] = v;
    try {
      if (area) Promise.resolve(area.set({ [key]: v })).catch(() => {});
      else localStorage.setItem(LOCAL, JSON.stringify(saved));
    } catch (e) { /* private window: not remembered */ }
  };

  /* the water: the URL, then a page that fixes it (light.html …), then the last one chosen, then the pond */
  const fixed = root.dataset.lock;
  const first = [q.get("theme"), fixed, saved.theme, "pond"].find(v => THEMES.includes(v));
  /* theme.js reads this before the first paint of the next tab */
  const hint = v => { try { localStorage.setItem("ascii-pond-background", v); } catch (e) { /* not remembered */ } };
  root.dataset.theme = first;
  if (!fixed) hint(first);
  const known = v => ANIMALS.filter(n => (Array.isArray(v) ? v : String(v || "").split(",")).includes(n));
  /* one animal, or several that share the pond (`animal` is how the first version kept it) */
  let animals = [known(q.get("animal")), known(saved.animals), known(saved.animal), ["koi"]].find(v => v.length);
  /* what the settings panel changes; `off` lists the colours left out, by animal, and `scenes` the size of the surroundings, by pond: a mix of animals is a pond of its own */
  const USUAL = { amount: 1, size: 1, pace: 1, cell: 1, scenes: {}, off: {}, scenery: true, power: "full", clock: true, hours24: true };
  const settings = { ...USUAL, ...(saved.settings && typeof saved.settings === "object" ? saved.settings : {}) };
  for (const [k, lo, hi] of [["amount", 0.2, 2.6], ["size", 0.5, 1.7], ["pace", 0.3, 2], ["cell", 0.7, 1.35]]) {
    settings[k] = Number.isFinite(settings[k]) ? Math.min(hi, Math.max(lo, settings[k])) : 1;
  }
  if (!["full", "balanced", "saver"].includes(settings.power)) settings.power = "full";
  /* only sizes that make sense, and only those away from the usual */
  settings.scenes = Object.fromEntries(Object.entries(settings.scenes || {}).filter(([, v]) => Number.isFinite(v) && v >= 0.5 && v <= 1.7));
  delete settings.scene;
  const sceneSize = () => settings.scenes[animals.join()] ?? 1;
  const pondSettings = () => ({ amount: settings.amount, size: settings.size, scene: sceneSize(), pace: settings.pace, cell: settings.cell, off: settings.off, scenery: settings.scenery !== false, power: settings.power });

  const pondCanvas = document.getElementById("pond");
  const box = document.getElementById("intro-box");
  const titleCanvas = document.getElementById("wordmark");
  const tagCanvas = document.getElementById("wordmark-tag");
  const srTitle = document.getElementById("sr-title");
  const dateLine = document.getElementById("intro-date");
  const ui = document.getElementById("ui");
  if (q.get("ui") === "0") ui.hidden = true;

  const cssVar = n => getComputedStyle(root).getPropertyValue(n).trim();
  const palette = () => ({
    water: cssVar("--pond"), ink: cssVar("--ink"), accent: cssVar("--accent"),
    koiLight: cssVar("--koi-light"), koiDark: cssVar("--koi-dark"),
    dark: cssVar("color-scheme").includes("dark")
  });

  const pond = createPond({
    canvas: pondCanvas, palette, reduce, animals, settings: pondSettings(), gpu: q.get("gpu") !== "0",
    /* the title's box in pond pixels: the koi fade under it, so the letters can wear their colour */
    dim: () => { const r = box.getBoundingClientRect(); return r.width ? r : null; },
    veil: () => {
      const find = document.getElementById("find");
      if (find.hidden) return null;
      const a = document.getElementById("search").getBoundingClientRect(), b = document.getElementById("shortcuts").getBoundingClientRect();
      return b.width ? { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: a.top, bottom: b.bottom } : a;
    }
  });
  pond.size(innerWidth, innerHeight);
  window.AsciiKoi.pond = pond;

  /* ── the words: the time as the title, the day under it, then the date ── */
  const own = q.get("title");
  const narrow = () => innerWidth < 720;
  const words = () => {
    const now = new Date();
    const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    if (own) return { title: own, tag: q.get("tag") || "", date };
    const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: !settings.hours24 }).replace(/\s*[ap]m$/i, "");
    return { title: time, tag: now.toLocaleDateString("en-GB", { weekday: "long" }), date };
  };
  let current = words();
  const serif = `"Noto Serif Display", "Iowan Old Style", Georgia, serif`;
  /* the words take on the koi colour and the water's light in the pond under them */
  const look = { tint: pond.tint, light: pond.light };
  const title = AsciiMark(titleCanvas, () => ({
    text: current.title, font: `700 ${narrow() ? 120 : own ? 170 : 230}px ${serif}`,
    cw: narrow() ? 4 : 7, ch: narrow() ? 5 : 9, maxW: Math.min(innerWidth * (narrow() ? 0.9 : 0.8), own ? 700 : 820), edge: true, glow: 1
  }), look);
  /* the day, drawn the same way as the clock, smaller and a little fainter */
  const tag = AsciiMark(tagCanvas, () => ({
    text: current.tag || " ", font: `700 ${narrow() ? 64 : 84}px ${serif}`,
    cw: narrow() ? 3 : 4, ch: narrow() ? 4 : 5, maxW: Math.min(innerWidth * (narrow() ? 0.66 : 0.42), 420), tone: 0.88, edge: !narrow(), glow: 0.7
  }), look);
  const clock = () => performance.now() / 1000;
  const buildWords = () => {
    dateLine.textContent = current.date;
    return Promise.all([title.build(clock()), tag.build(clock() + 0.35)]);
  };
  srTitle.textContent = own ? `${current.title} ${current.tag}` : "New tab";

  let lastWords = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    /* the words redraw at about 15 fps, like a sign; the koi under them are drawn more often */
    if (now - lastWords < { full: 66, balanced: 100, saver: 190 }[settings.power]) return;
    lastWords = now;
    const s = now / 1000;
    title.draw(s); tag.draw(s);
    if (!own) {
      const w = words();
      if (w.title !== current.title || w.tag !== current.tag || w.date !== current.date) { current = w; buildWords(); }
    }
  }

  /* ── the waters ── */
  const snap = document.getElementById("snap"), canFilter = "filter" in CanvasRenderingContext2D.prototype;
  const picks = [...document.querySelectorAll("[data-theme-pick]")], animalPicks = [...document.querySelectorAll("[data-animal-pick]")];
  function mark() {
    for (const b of picks) b.setAttribute("aria-checked", String(b.dataset.themePick === root.dataset.theme));
    for (const b of animalPicks) b.setAttribute("aria-pressed", String(animals.includes(b.dataset.animalPick)));
    for (const el of document.querySelectorAll(".touch-word")) el.textContent = animals.length > 1 ? "touch" : { butterflies: "flower", cranes: "gust", crabs: "sand puff", ducks: "dive", turtles: "hide", fireflies: "flash", foxes: "snowball", dragons: "firework" }[animals[0]] || "ripple";
    for (const el of document.querySelectorAll(".food-word")) el.textContent = animals.length > 1 ? "feed" : { koi: "fish food", butterflies: "nectar", dragonflies: "gnats", frogs: "flies", crabs: "shrimp", jellyfish: "plankton", cranes: "little fish", ducks: "bread", turtles: "lettuce", fireflies: "dew", foxes: "mice", dragons: "pearl" }[animals[0]];
  }
  /*
   * A new water, or a new animal, spreads like a ripple from where you chose it: the old frame
   * (pond, words and their glow) is kept on a canvas on top, and a widening
   * hole in it shows the new water underneath.
   */
  function ripple(at) {
    const dpr = pondCanvas.width / innerWidth;
    if (!reduce) {
      snap.width = pondCanvas.width; snap.height = pondCanvas.height;
      const s = snap.getContext("2d");
      s.drawImage(pondCanvas, 0, 0);
      for (const m of [title, tag]) {
        for (const c of [m.glow, m === title ? titleCanvas : tagCanvas]) {
          const r = c && c.getBoundingClientRect();
          if (!r || !r.width || !c.width) continue;
          /* where a canvas has no filter, the glow's few pixels are smoothed as they are enlarged, which is soft enough */
          if (canFilter) s.filter = c === m.glow ? `blur(${14 * dpr}px)` : "none";
          s.drawImage(c, r.left * dpr, r.top * dpr, r.width * dpr, r.height * dpr);
        }
      }
      if (canFilter) s.filter = "none";
      const r = dateLine.getBoundingClientRect(), ds = getComputedStyle(dateLine);
      s.setTransform(dpr, 0, 0, dpr, 0, 0);
      s.font = `${ds.fontWeight} ${ds.fontSize} ${ds.fontFamily}`; s.letterSpacing = ds.letterSpacing;
      s.fillStyle = ds.color; s.globalAlpha = +ds.opacity; s.textBaseline = "middle";
      s.fillText(dateLine.textContent.toUpperCase(), r.left, r.top + r.height / 2);
      s.setTransform(1, 0, 0, 1, 0, 0); s.globalAlpha = 1;
      const x = at ? at.x : innerWidth / 2, y = at ? at.y : innerHeight / 2;
      snap.style.setProperty("--x", x + "px");
      snap.style.setProperty("--y", y + "px");
      snap.classList.remove("wipe");
      snap.classList.add("show");
      void snap.offsetWidth;
      snap.classList.add("wipe");
    }
  }
  function setTheme(name, at) {
    if (!THEMES.includes(name) || name === root.dataset.theme) return;
    ripple(at);
    root.dataset.theme = name;
    if (!fixed) { save("theme", name); hint(name); }
    pond.colors();
    mark();
  }
  function setAnimals(names, at) {
    names = known(names);
    if (!names.length || names.join() === animals.join()) return;
    ripple(at);
    animals = names;
    save("animals", names);
    pond.animals(names);
    pond.adjust(pondSettings());
    mark();
    showSettings();
  }
  snap.addEventListener("transitionend", () => snap.classList.remove("show", "wipe"));
  for (const b of [...picks, ...animalPicks]) b.addEventListener("click", e => {
    const r = b.getBoundingClientRect(), at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    if (b.dataset.themePick) setTheme(b.dataset.themePick, at); else setAnimals([b.dataset.animalPick], at);
    e.stopPropagation();
  });
  /* the arrow keys move along each row of choices */
  for (const group of document.querySelectorAll("[role=radiogroup]")) group.addEventListener("keydown", e => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], all = [...group.children], i = all.indexOf(e.target);
    if (!step || i < 0) return;
    e.preventDefault();
    const next = all[(i + step + all.length) % all.length];
    next.focus(); next.click();
  });
  mark();

  /* ── settings ── */
  const panel = document.getElementById("settings"), panelToggle = document.getElementById("settings-toggle"), $ = id => document.getElementById(id);
  const keepSettings = () => save("settings", { ...settings });
  function openSettings(on) {
    panel.hidden = !on;
    panelToggle.setAttribute("aria-expanded", String(on));
    if (on) { showSettings(); $("settings-close").focus({ preventScroll: true }); } else panelToggle.focus({ preventScroll: true });
  }
  panelToggle.addEventListener("click", () => openSettings(panel.hidden));
  $("settings-close").addEventListener("click", () => openSettings(false));

  const chip = (label, on, click, colour) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-pressed", String(on)); b.textContent = label;
    if (colour) { b.className = "colour"; b.style.setProperty("--dot", colour); }
    b.addEventListener("click", click);
    return b;
  };
  /* the choices are drawn again after each click; keep the keyboard where it was */
  const redraw = (box, chips) => { const at = [...box.children].indexOf(document.activeElement); box.replaceChildren(...chips); if (at >= 0) box.children[at]?.focus(); };
  const KOI = [["orange", "#e8683f", "course"], ["vermilion", "#d63a24", "vermilion"], ["gold", "#e6a434", "gold"], ["sakura", "#ee8480", "sakura"]];
  /* the groups of varieties an animal has: [key in settings.off, heading, [[label, colour, value]]] */
  const varietiesOf = name => name === "koi"
    ? [["koi", "Koi colours", KOI], ["patterns", "Koi patterns", [["two-colour", "", "kohaku"], ["black-spotted", "", "sanke"], ["red crown", "", "tancho"]]]]
    : [[name, `${{ butterflies: "Butterfly", dragonflies: "Dragonfly", frogs: "Frog", crabs: "Crab", jellyfish: "Jellyfish", cranes: "Crane", ducks: "Duck", turtles: "Turtle", fireflies: "Firefly", foxes: "Fox", dragons: "Dragon" }[name]} colours`, window.AsciiKoi.species[name].kinds.map(([n, c]) => [n, c, n])]];
  function toggleVariety(key, value, all) {
    const off = new Set(settings.off[key] || []);
    off.has(value) ? off.delete(value) : off.add(value);
    /* one always stays */
    if (all.every(v => off.has(v))) return;
    settings.off = { ...settings.off, [key]: [...off] };
    pond.adjust(pondSettings()); keepSettings(); showSettings();
  }
  function showSettings() {
    if (panel.hidden) return;
    redraw($("mix"), ANIMALS.map(n => chip(n, animals.includes(n), e => {
      const next = animals.includes(n) ? animals.filter(a => a !== n) : [...animals, n], r = e.currentTarget.getBoundingClientRect();
      if (next.length) setAnimals(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    })));
    for (const k of ["amount", "size", "pace"]) $(k).value = settings[k];
    $("amount-out").textContent = pond.count;
    $("size-out").textContent = Math.round(settings.size * 100) + "%";
    $("pace-out").textContent = Math.round(settings.pace * 100) + "%";
    for (const b of $("cell").children) b.setAttribute("aria-checked", String(+b.dataset.cell === settings.cell));
    for (const b of $("power").children) b.setAttribute("aria-checked", String(b.dataset.power === settings.power));
    $("scene").value = sceneSize();
    $("scene-out").textContent = Math.round(sceneSize() * 100) + "%";
    $("scene").disabled = !settings.scenery;
    $("scenery").setAttribute("aria-pressed", String(settings.scenery));
    $("clock-show").setAttribute("aria-pressed", String(settings.clock));
    $("clock-24").setAttribute("aria-pressed", String(settings.hours24));
    $("clock-24").disabled = !settings.clock;
    const groups = animals.flatMap(varietiesOf), host = $("varieties");
    /* the same groups as before keep their places, so the focus can too */
    if (host.dataset.groups !== groups.map(g => g[0]).join()) {
      host.dataset.groups = groups.map(g => g[0]).join();
      host.replaceChildren(...groups.map(([key, title]) => {
        const f = document.createElement("div"), h = document.createElement("h3"), c = document.createElement("div");
        f.className = "field"; h.textContent = title; h.id = "v-" + key; c.className = "chips"; c.setAttribute("role", "group"); c.setAttribute("aria-labelledby", h.id);
        f.append(h, c); return f;
      }));
    }
    groups.forEach(([key, , list], i) => redraw(host.children[i].lastChild, list.map(([label, colour, value]) =>
      chip(label, !(settings.off[key] || []).includes(value), () => toggleVariety(key, value, list.map(v => v[2])), colour))));
  }
  for (const k of ["amount", "size", "pace"]) {
    $(k).addEventListener("input", () => { settings[k] = +$(k).value; pond.adjust(pondSettings()); showSettings(); });
    $(k).addEventListener("change", keepSettings);
  }
  $("scene").addEventListener("input", () => {
    const { [animals.join()]: _, ...others } = settings.scenes, v = +$("scene").value;
    settings.scenes = v === 1 ? others : { ...others, [animals.join()]: v };
    pond.adjust(pondSettings()); showSettings();
  });
  $("scene").addEventListener("change", keepSettings);
  for (const b of $("cell").children) b.addEventListener("click", () => { settings.cell = +b.dataset.cell; pond.adjust(pondSettings()); keepSettings(); showSettings(); });
  for (const b of $("power").children) b.addEventListener("click", () => { settings.power = b.dataset.power; pond.adjust(pondSettings()); keepSettings(); showSettings(); });
  const applyClock = () => { box.hidden = !settings.clock; current = words(); buildWords(); };
  $("scenery").addEventListener("click", () => { settings.scenery = !settings.scenery; pond.adjust(pondSettings()); keepSettings(); showSettings(); });
  $("clock-show").addEventListener("click", () => { settings.clock = !settings.clock; applyClock(); keepSettings(); showSettings(); });
  $("clock-24").addEventListener("click", () => { settings.hours24 = !settings.hours24; applyClock(); keepSettings(); showSettings(); });
  $("settings-reset").addEventListener("click", () => { Object.assign(settings, USUAL, { off: {}, scenes: {} }); pond.adjust(pondSettings()); applyClock(); keepSettings(); showSettings(); });
  box.hidden = !settings.clock;

  /* ── search and shortcuts ── */
  const find = document.getElementById("find"), list = document.getElementById("shortcuts"), findToggle = document.getElementById("find-toggle");
  const showFind = on => { find.hidden = !on; findToggle.setAttribute("aria-pressed", String(on)); };
  showFind(saved.search !== false && q.get("ui") !== "0");
  findToggle.addEventListener("click", () => { showFind(find.hidden); save("search", !find.hidden); });
  /* Chrome and its relatives let a page ask the search engine chosen in the browser's own settings, and want a new tab to do so. Safari has no such call: there the form goes to Google. */
  const engine = globalThis.chrome?.search?.query ? globalThis.chrome.search : null, ask = document.getElementById("search");
  if (engine) { ask.q.placeholder = "Search the web"; ask.q.setAttribute("aria-label", "Search the web"); }
  ask.addEventListener("submit", e => {
    const text = ask.q.value.trim();
    if (!text || engine) e.preventDefault();
    if (text && engine) engine.query({ text, disposition: "CURRENT_TAB" });
  });

  const DEFAULTS = [["Google", "https://www.google.com/"], ["YouTube", "https://www.youtube.com/"], ["GitHub", "https://github.com/"], ["ChatGPT", "https://chatgpt.com/"],
    ["WhatsApp", "https://web.whatsapp.com/"], ["Reddit", "https://www.reddit.com/"], ["Wikipedia", "https://www.wikipedia.org/"]].map(([title, url]) => ({ title, url }));
  const MANY = 10;
  /* web addresses only; "example.com" becomes https://example.com/ */
  const address = text => {
    const v = text.trim();
    try { const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "https://" + v); return /^https?:$/.test(u.protocol) && u.hostname ? u.href : null; } catch (e) { return null; }
  };
  const shortcuts = (Array.isArray(saved.shortcuts) ? saved.shortcuts : DEFAULTS).filter(s => s && address(String(s.url))).slice(0, MANY);
  const dialog = document.getElementById("edit"), form = dialog.querySelector("form"), wrong = document.getElementById("edit-wrong");
  let editing = -1;
  function edit(i) {
    editing = i;
    form.elements.title.value = shortcuts[i]?.title || "";
    form.elements.url.value = shortcuts[i]?.url || "";
    document.getElementById("edit-title").textContent = i < 0 ? "Add shortcut" : "Edit shortcut";
    document.getElementById("edit-remove").hidden = i < 0;
    wrong.hidden = true;
    dialog.showModal();
  }
  function tile(text, letter, el) {
    const box = document.createElement("span"), name = document.createElement("span");
    box.className = "tile"; box.textContent = letter; box.setAttribute("aria-hidden", "true");
    name.className = "name"; name.textContent = text;
    el.className = "shortcut"; el.append(box, name);
    const li = document.createElement("li"); li.append(el);
    return li;
  }
  function draw() {
    list.replaceChildren(...shortcuts.map((s, i) => {
      const a = document.createElement("a");
      a.href = s.url; a.title = "Right-click to edit";
      a.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); edit(i); });
      return tile(s.title, [...s.title][0].toUpperCase(), a);
    }));
    if (shortcuts.length < MANY) {
      const b = document.createElement("button");
      b.type = "button"; b.addEventListener("click", () => edit(-1));
      const li = tile("Add", "+", b); li.classList.add("add"); list.append(li);
    }
  }
  const keep = () => { save("shortcuts", shortcuts.map(s => ({ ...s }))); draw(); dialog.close(); };
  form.addEventListener("submit", e => {
    e.preventDefault();
    const url = address(form.elements.url.value);
    if (!url) { wrong.hidden = false; form.elements.url.focus(); return; }
    const s = { title: form.elements.title.value.trim() || new URL(url).hostname.replace(/^www\./, ""), url };
    if (editing < 0) shortcuts.push(s); else shortcuts[editing] = s;
    keep();
  });
  document.getElementById("edit-remove").addEventListener("click", () => { shortcuts.splice(editing, 1); keep(); });
  document.getElementById("edit-cancel").addEventListener("click", () => dialog.close());
  draw();

  /* ── the hands ── */
  const onUi = e => e.target.closest && e.target.closest(".ui, .find, .panel, dialog");
  let held = null, fedAt = 0;
  const feedAt = (x, y) => { const now = performance.now(); if (now - fedAt < 500) return; fedAt = now; pond.feed(x, y); };
  addEventListener("pointerdown", e => {
    if (e.button !== 0 || onUi(e)) return;
    /* a tap touches the water, a long press is food */
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      clearTimeout(held?.timer);
      held = { x: e.clientX, y: e.clientY, at: performance.now(), timer: setTimeout(() => { if (held) { feedAt(held.x, held.y); held = null; } }, 450) };
      return;
    }
    pond.touch(e.clientX, e.clientY);
  });
  addEventListener("pointermove", e => { if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 14) { clearTimeout(held.timer); held = null; } });
  addEventListener("pointerup", () => { if (held) { clearTimeout(held.timer); pond.touch(held.x, held.y); held = null; } });
  addEventListener("pointercancel", () => { if (held) clearTimeout(held.timer); held = null; });
  addEventListener("contextmenu", e => {
    if (onUi(e)) return;
    e.preventDefault();
    if (held) { clearTimeout(held.timer); held = null; }
    feedAt(e.clientX, e.clientY);
  });
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey || dialog.open || e.target.closest?.("input, textarea")) return;
    const n = "123".indexOf(e.key);
    if (n >= 0) setTheme(THEMES[n]);
    else if (e.key === "t" || e.key === "T") setTheme(THEMES[(THEMES.indexOf(root.dataset.theme) + 1) % 3]);
    else if (e.key === "a" || e.key === "A") setAnimals([ANIMALS[(ANIMALS.indexOf(animals[animals.length - 1]) + 1) % ANIMALS.length]]);
    else if (e.key === "Escape" && !panel.hidden) openSettings(false);
    /* on a button or a link, space presses it */
    else if (e.key === " " && !e.target.closest?.("button, a")) { e.preventDefault(); const p = pond.pause(); document.getElementById("pause-state").textContent = p ? "paused" : ""; }
  });

  /* the controls fade out while you leave the mouse alone */
  let idle = 0, waking = 0;
  const wake = () => {
    /* the click of the tap that wakes them comes after it, and must not land on them */
    if (ui.matches(".idle, .waking")) { ui.classList.add("waking"); clearTimeout(waking); waking = setTimeout(() => ui.classList.remove("waking"), 400); }
    ui.classList.remove("idle"); clearTimeout(idle); idle = setTimeout(() => ui.classList.add("idle"), 3500);
  };
  addEventListener("pointermove", wake);
  addEventListener("pointerup", wake);
  addEventListener("keydown", wake);
  wake();

  let resizeTimer = 0;
  addEventListener("resize", () => {
    pond.size(innerWidth, innerHeight);
    showSettings();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => buildWords(), 120);
  });

  pond.start();
  buildWords().then(() => { box.classList.add("go"); requestAnimationFrame(frame); });
  /* canvas text cannot trigger a webfont load; redraw once the mono face is in */
  document.fonts?.load(`600 12px "Geist Mono"`).then(() => pond.colors());
})();
