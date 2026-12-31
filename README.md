# ASCII Pond

A new tab page for Safari and Chrome, and a [background for other apps](#behind-other-apps): living animals drawn entirely in text characters, behind a clock, a search box and your shortcuts.

**[Try it in your browser](https://mingnatthakitt.github.io/ASCII-Pond/)**: nothing to install. Or click any picture to open that pond.

[![Koi, frogs and dragonflies sharing a pond](docs/mix.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=koi,frogs,dragonflies)

| | |
|---|---|
| [![Koi among garden stones and maple leaves](docs/koi.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=koi) | [![Jellyfish over kelp and coral](docs/jellyfish.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=jellyfish) |
| [![A turtle basking on a mossy log](docs/turtles.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=turtles) | [![Ducks and their ducklings by a nest](docs/ducks.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=ducks) |
| [![Frogs on lily pads](docs/frogs.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=frogs) | [![Crabs on a beach](docs/crabs.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=crabs) |
| [![Foxes in the snow](docs/foxes.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=foxes) | [![Dragonflies among the reeds](docs/dragonflies.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=dragonflies) |
| [![Butterflies over a meadow](docs/butterflies.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=butterflies) | [![Fireflies in long grass](docs/fireflies.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=fireflies) |
| [![Cranes above the clouds](docs/cranes.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=cranes) | [![Chinese dragons and paper lanterns at sunset](docs/dragons.jpg)](https://mingnatthakitt.github.io/ASCII-Pond/?animal=dragons) |

## The animals

| Animal | Lives | Click | Right-click to feed |
|---|---|---|---|
| Koi | in a garden pond, among mossy stones and maple leaves | ripple | fish food |
| Jellyfish | in the sea, over kelp and coral | ripple | plankton |
| Turtles | underwater, under the lily pads, and basking on mossy logs | into their shells | lettuce |
| Ducks | on the water by a grassy bank, ducklings in tow | they dive, tails up | bread |
| Frogs | on lily pads | ripple | flies |
| Crabs | on a beach | a puff of sand | shrimp |
| Foxes | in the snow | a snowball | mice |
| Dragonflies | over the water, among reeds | ripple | gnats |
| Butterflies | in a meadow | a flower opens | nectar |
| Fireflies | in long grass at night | a flash that spreads | dew |
| Cranes | above the clouds | a gust of wind | little fish |
| Dragons | among sunset clouds and paper lanterns | a firework | glowing pearls |

Pick one, or mix several in the same pond.

**Settings** changes how many there are, their size, speed, detail and colours, the surroundings and their size in each pond, the clock and how much power it uses: on an M-series Mac, **saver** needs about 75% less processor energy than **smoothest**. The background can be blue, black or white.

Keys: `1` `2` `3` or `T` for the background, `A` for the next animal, `space` to pause.

## Install

### Chrome, Edge, Brave and other Chromium browsers

You need Node.

```bash
node tools/build-chrome.mjs
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick `build/chrome`. Searches go to the engine set in the browser.

### Safari

You need a Mac on macOS 27.2 or later with Xcode, and an Apple Development certificate (sign in under Xcode > Settings > Accounts).

```bash
./build.sh
```

Then open `build/AsciiPond.app` once, and turn on ASCII Pond in Safari > Settings > Extensions. Run `build.sh` before opening the project in Xcode: it copies `extension/` into it. Searches go to Google.

## Behind other apps

[`pond-kit/`](pond-kit/) puts the pond behind a web app, a webview, the Claude desktop app, or a terminal running Codex, OpenCode or Claude Code. Give the folder to a coding agent and ask it to follow [`HANDOFF.md`](pond-kit/HANDOFF.md), which says what works where, and what does not.

For koi behind Claude Code in the Claude desktop app, add `mingnatthakitt/ASCII-Pond` as a plugin marketplace, or in a terminal run:

```
/plugin install ascii-pond --marketplace mingnatthakitt/ASCII-Pond
```

## How it is laid out

- `extension/`: the extension itself, the same for every browser. `pond.js` is the engine, `creatures.js` the animals and their surroundings, `app.js` the page.
- `AsciiPond/`: the Safari app around it, built by `build.sh`.
- `pond-kit/`: the pond for other apps. `tools/build-kit.mjs` makes it from `extension/` and `tools/kit/`.
- `tools/build-chrome.mjs`: makes the Chrome version.
- `tools/build-site.mjs`: makes the live demo, which GitHub Pages publishes on every push.

## Credits

This project was inspired by, and builds on, two open-source projects:

- **[ASCII Koi](https://github.com/pursurer/ascii-koi)** by pursurer (MIT). The drawing engine, the koi, the clock and the page design come from here, modified so that other animals can live in the pond.
- **[ASCII Animals extension](https://github.com/sushilbyte7/ascii-animals-extension)** by Sushil Kumar (Apache 2.0, with MIT parts by drewdi and pursurer). The choice of animals and the default shortcuts come from here. The animals themselves are newly drawn and animated.

Their licences, and what was changed, are in [`extension/licenses/`](extension/licenses/). The fonts are under the SIL Open Font License, in `extension/fonts/`.

## Licence

ASCII Pond is under the [MIT licence](LICENSE). The parts that come from the projects above, and the fonts, stay under their own licences, so keep `extension/licenses/` and the font licences with any copy.
