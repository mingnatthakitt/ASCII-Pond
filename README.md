# ASCII Pond

A new tab page for Safari on the Mac: living animals drawn entirely in text characters, behind a clock, a search box and your shortcuts.

![Frogs on lily pads behind the clock](docs/frogs.jpg)

| | |
|---|---|
| ![Cranes above the clouds](docs/cranes.jpg) | ![Butterflies over a meadow](docs/butterflies.jpg) |
| ![Crabs on a beach](docs/crabs.jpg) | ![Dragonflies among the reeds](docs/dragonflies.jpg) |

## The animals

| Animal | Lives | Click | Right-click to feed |
|---|---|---|---|
| Koi | underwater | ripple | fish food |
| Jellyfish | underwater | ripple | plankton |
| Frogs | on lily pads | ripple | flies |
| Dragonflies | over the water, among reeds | ripple | gnats |
| Butterflies | in a meadow | a flower opens | nectar |
| Crabs | on a beach | a puff of sand | shrimp |
| Cranes | above the clouds | a gust of wind | little fish |

Pick one, or mix several in the same pond.

![Koi, frogs and dragonflies sharing a pond](docs/mix.jpg)

**Settings** changes how many there are, their size, speed, detail and colours, the surroundings and the clock. The background can be blue, black or white.

Keys: `1` `2` `3` or `T` for the background, `A` for the next animal, `space` to pause.

## Install

You need a Mac on macOS 27.2 or later with Xcode, and an Apple Development certificate (sign in under Xcode > Settings > Accounts).

```bash
./build.sh
```

Then open `build/AsciiPond.app` once, and turn on ASCII Pond in Safari > Settings > Extensions. Run `build.sh` before opening the project in Xcode: it copies `extension/` into it.

## How it is laid out

- `extension/`: the extension itself. `pond.js` is the engine, `creatures.js` the animals and their surroundings, `app.js` the page.
- `AsciiPond/`: the Safari app around it.
- `build.sh`: builds and signs the app.

## Credits

This project was inspired by, and builds on, two open-source projects:

- **[ASCII Koi](https://github.com/pursurer/ascii-koi)** by pursurer (MIT). The drawing engine, the koi, the clock and the page design come from here, modified so that other animals can live in the pond.
- **[ASCII Animals extension](https://github.com/sushilbyte7/ascii-animals-extension)** by Sushil Kumar (Apache 2.0, with MIT parts by drewdi and pursurer). The choice of animals and the default shortcuts come from here. The animals themselves are newly drawn and animated.

Their licences, and what was changed, are in [`extension/licenses/`](extension/licenses/). The fonts are under the SIL Open Font License, in `extension/fonts/`.
