// Makes the Chrome version of extension/: build/chrome (for "Load unpacked") and build/ascii-pond-chrome.zip (for the Chrome Web Store).
// Usage: node tools/build-chrome.mjs
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = join(root, "build/chrome"), zip = join(root, "build/ascii-pond-chrome.zip");
rmSync(out, { recursive: true, force: true });
rmSync(zip, { force: true });
cpSync(join(root, "extension"), out, { recursive: true, filter: f => !basename(f).startsWith(".") });

const file = join(out, "manifest.json"), manifest = JSON.parse(readFileSync(file, "utf8"));
// "search": the search box asks the engine chosen in the browser's settings, as the Chrome Web Store requires of a new tab page
manifest.permissions = [...manifest.permissions, "search"];
manifest.minimum_chrome_version = "111"; // color-mix() in the page's styles
if (manifest.description.length > 132) throw new Error("The Chrome Web Store allows 132 characters of description");
writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");

execFileSync("zip", ["-qrX", zip, "."], { cwd: out });
console.log("Built build/chrome and build/ascii-pond-chrome.zip");
