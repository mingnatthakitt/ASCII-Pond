# ASCII Pond: handoff

For an agent (or a person) who has been asked to put ASCII Pond behind an app. Everything needed is in this folder.

**What it is:** twelve kinds of animals drawn in text characters (koi, turtles, ducks, foxes, Chinese dragons and so on), each in its own surroundings, painted on a canvas. No dependencies, no network, no build step.

## First, pick the route

| The app is | Use | State |
|---|---|---|
| A web page or web app you can edit (React, Vue, Svelte, plain HTML) | [`ascii-pond.js`](#a-web-app) | Tested in Chrome and in WebKit |
| An Electron, Tauri or VS Code webview app **you have the source of** | [`ascii-pond.js` or `background.html`](#b-desktop-apps-and-webviews-you-can-edit) | The page is tested; these shells are not |
| The **Claude desktop app** (Claude Code) | [the mod in `claude-code/`](#c-claude-desktop-app) | Passes the official validator and its tests; not yet seen in the app |
| **Codex CLI, OpenCode, Claude Code or any tool in a terminal** | [the terminal's own background](#d-codex-cli-opencode-claude-code-and-others-in-a-terminal) | Settings taken from each terminal's documentation |
| The **Codex desktop app** | [colours only](#e-codex-desktop-app) | It has no setting for a background picture |
| Any other closed app | [the desktop itself](#f-any-other-app) | Not tested |

**Do not** patch a closed app: no editing `app.asar`, no injecting scripts through a debugging port, no re-signing. It breaks the app's signature and updates, and can put the user's sign-in at risk. If the app has no setting for a background, say so and offer the nearest route above.

## What is in the folder

| File | What it is |
|---|---|
| `ascii-pond.js`, `ascii-pond.d.ts` | The module: `createBackground(element, options)` |
| `fonts/` | The font the characters are drawn in. Keep it beside `ascii-pond.js` |
| `background.html` | The same pond as one self-contained page, for iframes, webviews and wallpapers |
| `examples/chat.html` | A chat app over a pond: copy its layering |
| `claude-code/ascii-pond/` | The backdrop mod for the Claude desktop app |
| `terminal/koi.png`, `terminal/koi.gif` | A still and an 8-second loop, for terminals |
| `licenses/` | Must travel with any copy |

`ascii-pond.js` and `background.html` are generated. To change them, edit `extension/` or `tools/kit/` in [the repository](https://github.com/mingnatthakitt/ASCII-Pond) and run `node tools/build-kit.mjs`.

## A. Web app

Copy `ascii-pond.js`, `ascii-pond.d.ts`, `fonts/` and `licenses/` into the project, side by side.

```html
<div id="backdrop" style="position: fixed; inset: 0; z-index: 0"></div>
<main style="position: relative; z-index: 1">…the app…</main>
<script type="module">
  import { createBackground } from "./ascii-pond.js";
  const pond = createBackground(document.getElementById("backdrop"), { animals: ["koi", "ducks"] });
</script>
```

React:

```jsx
import { useEffect, useRef } from "react";
import { createBackground } from "./pond/ascii-pond.js";

export function PondBackdrop({ options = {} }) {
  const host = useRef(null), pond = useRef(null);
  useEffect(() => {
    pond.current = createBackground(host.current, options);
    return () => pond.current.destroy();
  }, []);
  useEffect(() => { pond.current.set(options); }, [options]);
  return <div ref={host} aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 0 }} />;
}
```

Keep `options` outside the component or in `useMemo`. The module can be imported on a server, but `createBackground` needs a page: call it in an effect.

### Options

All can be changed while it runs with `pond.set({ … })`. An unknown name or animal throws an error that lists the right ones.

| Option | Values | Default |
|---|---|---|
| `animals` | One or several of `koi jellyfish turtles ducks frogs crabs foxes dragonflies butterflies fireflies cranes dragons` | `["koi"]` |
| `theme` | `auto` (follows the system), `pond` (deep blue), `black`, `light`, or `{ water, ink, accent, koiLight, koiDark, dark }` | `auto` |
| `opacity` | 0 to 1, over the water colour | `1` |
| `quiet` | Up to two elements or boxes (or a function returning them) where animals fade, so words can be read | `null` |
| `interactive` | A click on empty space touches the pond, a double click feeds it. Buttons, links, fields and words are left alone; so is anything inside `data-pond-ignore` | `false` |
| `power` | `full`, `balanced`, `saver` | `balanced` |
| `amount`, `size`, `speed` | 0.2–2.6, 0.5–1.7, 0.3–2 | `1` |
| `detail` | `chunky`, `normal`, `fine` | `normal` |
| `scenery` | Lily pads, mossy logs, snow, reeds and so on | `true` |
| `scenerySize` | How big those surroundings are, 0.5–1.7; `size` is for the animals alone | `1` |
| `colours` | Kinds to leave out, by animal: `{ frogs: ["blue"] }` | `{}` |
| `reducedMotion` | When mounting only. `true` shows a still pond | what the system asks for |
| `fontUrl` | When mounting only. `null` uses the system's monospace | beside the module |

It returns `set`, `touch(x, y)`, `feed(x, y)`, `pause(bool)`, `destroy()`, `count`, `options` and `canvas`. Points are in the window's pixels (`clientX`, `clientY`).

### Fitting it to an AI chat

1. **Words sit on something.** Give messages and the input a background at 85–95% opacity. A bare page over moving animals is hard to read.
2. **Make the app's own backgrounds see-through.** If the pond does not show, an opaque `body`, `#root` or layout element is covering it. This is the most common fault.
3. **Pass `quiet`** the message column and the input, as `examples/chat.html` does. Use a function, so it follows elements that come and go.
4. **Match the theme.** If the app has its own dark mode switch, call `pond.set({ theme })` from it rather than using `auto`.
5. **Give the user a switch** to turn it off, and call `destroy()` when they do.

For something alive but calm, begin with `{ animals: ["koi"], amount: 0.6, opacity: 0.6, power: "saver" }`.

If the app sends a Content-Security-Policy, the module needs `script-src` and `font-src` to allow its own files. It uses no `eval`.

## B. Desktop apps and webviews you can edit

Prefer route A inside the app's own page. Where the app's code should stay apart from the pond, use `background.html`:

```html
<iframe src="pond/background.html?animals=koi,ducks&theme=black&power=saver"
        style="position: fixed; inset: 0; width: 100%; height: 100%; border: 0; z-index: 0; pointer-events: none"
        aria-hidden="true" tabindex="-1" title=""></iframe>
```

The address takes `animals`, `theme`, `opacity`, `power`, `amount`, `size`, `speed`, `detail`, `scenery`, `scenerySize` and `interactive`. The page that holds the frame can also talk to it:

```js
frame.contentWindow.postMessage({ type: "ascii-pond", set: { animals: ["foxes"] } }, "*");
frame.contentWindow.postMessage({ type: "ascii-pond", touch: [300, 200] }, "*"); // also feed: [x, y], pause: true
```

- **Electron:** ship the folder with the renderer's files. `background.html` keeps its script inline, so a strict policy blocks it; use route A there.
- **Tauri:** put it in the front end's static folder. Tauri uses the system's web engine (WebKit on a Mac), which the pond is tested on.
- **VS Code webview:** use the module. Allow the folder in `localResourceRoots`, turn the paths into `webview.asWebviewUri(…)`, put your nonce on the script, and add `font-src ${webview.cspSource}`. This only reaches your own extension's panel; VS Code has no setting for a picture behind the editor.

## C. Claude desktop app

The app has an official way to do this: a *mod* that sets a theme with a backdrop. `claude-code/ascii-pond/` is one. It is koi only, because the app plays its own shader language and not a page's JavaScript; the koi are redrawn in that language. A press on the water makes a ripple. It is dark only, and phones and Reduce Motion get a still picture.

Install it from the repository. In the Claude desktop app: **+** beside the message box, **Plugins**, **Add marketplace**, `mingnatthakitt/ASCII-Pond`, then **Add plugin**. In a terminal:

```bash
claude plugin install ascii-pond --marketplace mingnatthakitt/ASCII-Pond
```

From a copy on disk, give the full path of this kit's `claude-code/` folder in place of `mingnatthakitt/ASCII-Pond`.

It draws in the desktop and mobile apps only; a terminal shows nothing (see D). After a change, run:

```bash
claude plugin validate claude-code/ascii-pond
```

```bash
claude plugin test claude-code/ascii-pond
```

The scene is `hooks/pond.ts`; the colours and how frosted the panels are (`glass`) are in `hooks/register.tsx`. If you change the scene, `hooks/still.ts` should be redrawn to match.

## D. Codex CLI, OpenCode, Claude Code and others in a terminal

A program in a terminal cannot draw behind its own text, so the background belongs to the terminal. That one setting then covers every tool run in it. Use an absolute path, **show the user the change before editing their config**, and keep it dim.

**WezTerm** (`~/.wezterm.lua`) plays the loop while its window has focus:

```lua
config.window_background_image = "/absolute/path/pond-kit/terminal/koi.gif"
config.window_background_image_hsb = { brightness = 0.25 }
```

**Ghostty** 1.2 or later (`~/.config/ghostty/config`) takes PNG and JPEG, so use the still:

```
background-image = /absolute/path/pond-kit/terminal/koi.png
background-image-fit = cover
background-image-opacity = 0.3
```

**iTerm2:** Settings > Profiles > Window > Background Image, choose `koi.png`, Mode *Scale to Fill*, and turn Blending down. Its documentation does not say whether a GIF moves.

**Windows Terminal** (in the profile):

```json
"backgroundImage": "C:\\path\\pond-kit\\terminal\\koi.png",
"backgroundImageOpacity": 0.25,
"backgroundImageStretchMode": "uniformToFill"
```

**If the tool hides it:** some tools paint a background of their own over the terminal's. Look for a transparent background in the tool's theme. In **OpenCode**, that is a custom theme:

1. Have OpenCode's theme tool generate a complete theme file, `~/.config/opencode/themes/ascii-pond.json`. The examples in [its documentation](https://opencode.ai/docs/themes/) are excerpts, not whole files.
2. In that file's `base` (and in `dark`, if it sets its own), make the background `"background": { "base": "transparent" }`. Leave the raised surfaces solid, so menus and dialogs can be read.
3. Choose it in `~/.config/opencode/cli.json`: `"theme": { "name": "ascii-pond", "mode": "dark" }`.

For other animals, open `background.html?animals=ducks&theme=pond` in a browser at the size you want and take a screenshot.

## E. Codex desktop app

Settings > Appearance offers a base theme, accent, background and foreground colours, and fonts. It has no background picture. To match the pond, choose a dark base and set:

| | |
|---|---|
| Background | `#0e2a32` |
| Foreground | `#ebe6dc` |
| Accent | `#e8784f` |

Third-party tools that inject pictures into the running app exist. They are not supported by OpenAI, and this kit does not use them. For the animals themselves, run the Codex CLI in a terminal (D). Check the settings again before you answer: this may have changed since December 2026.

## F. Any other app

Put the pond on the desktop and make the app's window see-through, if it allows that. On a Mac, [Plash](https://github.com/sindresorhus/Plash) shows a web page as the wallpaper. Its notes say local file addresses are not supported, so serve the folder on this computer only:

```bash
python3 -m http.server 8123 --bind 127.0.0.1 --directory /absolute/path/pond-kit
```

and give it `http://127.0.0.1:8123/background.html?animals=koi&power=saver`.

## Before you say it is done

- [ ] The animals move, and stop when the tab or window is hidden
- [ ] Text is readable with an animal right behind it, in light and in dark
- [ ] The app's buttons, fields, scrolling and text selection work as before
- [ ] It fills the window after a resize
- [ ] Mounting and removing it a few times leaves one canvas, or none
- [ ] With Reduce Motion on, the pond is still
- [ ] `licenses/` and `fonts/OFL-GeistMono.txt` are in the copy that ships

| If | Then |
|---|---|
| Nothing shows | Something opaque lies over it, or the element has no height |
| The characters look wrong | The font did not load: check `fontUrl` and `font-src` |
| `file://` fails with the module | Browsers do not load modules from disk: use a server, or `background.html` |
| It uses too much power | `power: "saver"`, then `detail: "chunky"` |

## Credits

The engine, the koi and the look come from [ASCII Koi](https://github.com/pursurer/ascii-koi) by pursurer (MIT). The choice of animals follows [ascii-animals-extension](https://github.com/sushilbyte7/ascii-animals-extension) by Sushil Kumar (Apache 2.0) and ascii-animals by drewdi (MIT). Font: Geist Mono (SIL Open Font License). Keep `licenses/` with every copy.
