/* the page: options from the address (?animals=koi,ducks&theme=black&power=saver&interactive=1), then from postMessage */
const NUMBERS = ["amount", "size", "scenerySize", "speed", "opacity"], FLAGS = ["scenery", "interactive"], WORDS = ["theme", "detail", "power"];
const read = get => {
  const o = {};
  const list = get("animals"); if (list) o.animals = list.split(",").filter(n => ANIMALS.includes(n));
  if (o.animals && !o.animals.length) delete o.animals;
  for (const k of WORDS) if (get(k)) o[k] = get(k);
  for (const k of NUMBERS) if (get(k) && Number.isFinite(+get(k))) o[k] = +get(k);
  for (const k of FLAGS) if (get(k)) o[k] = get(k) !== "0" && get(k) !== "false";
  return o;
};
const query = new URLSearchParams(location.search);
const host = document.getElementById("pond");
let options = {};
try { options = checked(read(k => query.get(k))); } catch (e) { console.warn(e.message); }
const pond = createBackground(host, options);
window.pond = pond;
/* parent.postMessage({ type: "ascii-pond", set: {...} | touch: [x, y] | feed: [x, y] | pause: true }) — only from the page that holds this one */
addEventListener("message", e => {
  if (e.source !== window.parent || e.data?.type !== "ascii-pond") return;
  const { set, touch, feed, pause } = e.data;
  try {
    if (set) pond.set(set);
    if (touch) pond.touch(...touch);
    if (feed) pond.feed(...feed);
    if (pause !== undefined) pond.pause(pause);
  } catch (err) { console.warn(err.message); }
});
