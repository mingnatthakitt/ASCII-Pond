// Makes the live demo, build/site, from extension/: the same page, with a link to this repository and a card for shared links.
// GitHub Pages runs this on every push (.github/workflows/pages.yml). Usage: node tools/build-site.mjs
import { copyFileSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://mingnatthakitt.github.io/ASCII-Pond/", REPO = "https://github.com/mingnatthakitt/ASCII-Pond";
const ABOUT = "Living animals drawn entirely in text characters. Click the water, right-click to feed them.";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = join(root, "build/site");
rmSync(out, { recursive: true, force: true });
cpSync(join(root, "extension"), out, { recursive: true, filter: f => !basename(f).startsWith(".") && basename(f) !== "manifest.json" });
copyFileSync(join(root, "docs/mix.jpg"), join(out, "card.jpg"));

const file = join(out, "index.html");
let page = readFileSync(file, "utf8");
const swap = (from, to) => {
  if (page.split(from).length !== 2) throw new Error(`extension/index.html should have this once: ${from}`);
  page = page.replace(from, () => to);
};
swap("<title>New Tab</title>", `<title>ASCII Pond</title>
<meta name="description" content="${ABOUT}">
<meta property="og:type" content="website">
<meta property="og:title" content="ASCII Pond">
<meta property="og:description" content="${ABOUT}">
<meta property="og:url" content="${SITE}">
<meta property="og:image" content="${SITE}card.jpg">
<meta name="twitter:card" content="summary_large_image">`);
swap(`<h1 class="sr" id="sr-title">New tab</h1>`, `<h1 class="sr" id="sr-title">ASCII Pond</h1>`);
const settings = `aria-controls="settings">settings</button>`;
swap(settings, `${settings}
    <a class="toggle" href="${REPO}#install">get it</a>`);
writeFileSync(file, page);
console.log("Built build/site");
