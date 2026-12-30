// Makes pond-kit/ from extension/ (the engine and the animals) and tools/kit/ (the code that mounts them), and build/pond-kit.zip.
// Usage: node tools/build-kit.mjs
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), kit = join(root, "pond-kit"), read = f => readFileSync(join(root, f), "utf8");
const NOTE = "/* Made by tools/build-kit.mjs from extension/ and tools/kit/. Change those, not this file.\n   Built on ASCII Koi by pursurer (MIT); see licenses/. */\n";
const engine = read("extension/pond.js") + "\n" + read("extension/creatures.js"), mount = read("tools/kit/mount.js");

mkdirSync(join(kit, "fonts"), { recursive: true });
for (const f of ["geist-mono.woff2", "OFL-GeistMono.txt"]) copyFileSync(join(root, "extension/fonts", f), join(kit, "fonts", f));
rmSync(join(kit, "licenses"), { recursive: true, force: true });
cpSync(join(root, "extension/licenses"), join(kit, "licenses"), { recursive: true, filter: f => !basename(f).startsWith("._") && basename(f) !== ".DS_Store" });

// the module: the font lies beside it
writeFileSync(join(kit, "ascii-pond.js"), NOTE + engine + "\nconst FONT_URL = new URL(\"./fonts/geist-mono.woff2\", import.meta.url).href;\n" + mount);

// the page: one file with everything in it, so it also opens straight from disk
const font = "data:font/woff2;base64," + readFileSync(join(root, "extension/fonts/geist-mono.woff2")).toString("base64");
const plain = mount.replace(/^export /gm, ""), page = read("tools/kit/background.js");
const script = `${engine}\n(() => {\n"use strict";\nconst FONT_URL = "${font}";\n${plain}\n${page}\n})();`;
if (/<\/script/i.test(script)) throw new Error("A closing script tag in the code would end the page's script early");
writeFileSync(join(kit, "background.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ASCII Pond</title>
<style>html, body { margin: 0; height: 100%; overflow: hidden; } #pond { position: fixed; inset: 0; }</style>
</head>
<body>
<div id="pond"></div>
<script>
${NOTE}${script}
</script>
</body>
</html>
`);

const zip = join(root, "build/pond-kit.zip");
mkdirSync(join(root, "build"), { recursive: true });
rmSync(zip, { force: true });
execFileSync("zip", ["-qrX", zip, "pond-kit", "-x", "*/.DS_Store", "-x", "*/._*", "-x", "*/node_modules/*"], { cwd: root });
console.log("Built pond-kit/ and build/pond-kit.zip");
