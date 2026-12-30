/* Before the first paint: the background used last, so a new tab does not flash another colour while the extension's storage is read (app.js). */
try {
  const last = localStorage.getItem("ascii-pond-background");
  if (["pond", "black", "light"].includes(last)) document.documentElement.dataset.theme = last;
} catch (e) { /* no storage: the default */ }
