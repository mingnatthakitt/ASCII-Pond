export type Animal = "koi" | "jellyfish" | "turtles" | "ducks" | "frogs" | "crabs" | "foxes" | "dragonflies" | "butterflies" | "fireflies" | "cranes" | "dragons";

/** Six-digit hex colours. What is left out comes from the "pond" theme, or from "light" where `dark` is false. */
export interface Palette {
  water?: string;
  ink?: string;
  accent?: string;
  koiLight?: string;
  koiDark?: string;
  dark?: boolean;
}

/** A box in the window's pixels, as getBoundingClientRect gives. */
export interface Box { left: number; top: number; width: number; height: number }

export interface PondOptions {
  /** One, or several that share the pond. Default ["koi"]. */
  animals?: Animal | Animal[];
  /** "auto" follows the system: "pond" (deep blue) at night, "light" by day. Default "auto". */
  theme?: "auto" | "pond" | "black" | "light" | Palette;
  /** How many: 0.2 to 2.6. Default 1. */
  amount?: number;
  /** How big the animals are: 0.5 to 1.7. Default 1. */
  size?: number;
  /** How fast: 0.3 to 2. Default 1. */
  speed?: number;
  /** The size of the character cells. Default "normal". */
  detail?: "chunky" | "normal" | "fine";
  /** Lily pads, snow, reeds and so on. Default true. */
  scenery?: boolean;
  /** How big those surroundings are: 0.5 to 1.7. Default 1. */
  scenerySize?: number;
  /** Frames a second and sharpness. Default "balanced". */
  power?: "full" | "balanced" | "saver";
  /** 0 to 1, over the theme's water colour. Default 1; try 0.35 to 0.6 behind text. */
  opacity?: number;
  /** A click on an empty part of the page touches the pond and a double click feeds it. Default false. */
  interactive?: boolean;
  /** Up to two places where the animals fade, so that words over them can be read. */
  quiet?: Element | Box | Array<Element | Box> | (() => Element | Box | Array<Element | Box> | null) | null;
  /** Colours to leave out, by animal, such as { frogs: ["blue"] }. */
  colours?: Record<string, string[]>;
  /** When mounting only: where the font is, or null to use the system's monospace. Default: beside this module. */
  fontUrl?: string | null;
  /** When mounting only: true shows a still pond. Default: what the system asks for. */
  reducedMotion?: boolean;
}

export interface Pond {
  readonly canvas: HTMLCanvasElement;
  readonly options: Required<Omit<PondOptions, "fontUrl" | "reducedMotion">>;
  readonly count: number;
  /** Change any option while it runs. */
  set(changes: Omit<PondOptions, "fontUrl" | "reducedMotion">): void;
  /** Touch the pond at a point of the window (clientX, clientY). */
  touch(x: number, y: number): void;
  /** Drop food at a point of the window. */
  feed(x: number, y: number): void;
  pause(paused?: boolean): void;
  /** Take the pond away and give back the graphics card. */
  destroy(): void;
}

export const ANIMALS: Animal[];
export const THEMES: Record<"pond" | "black" | "light", Required<Palette>>;
/** Fill `host` with a pond, behind whatever else it holds. */
export function createBackground(host: Element, options?: PondOptions): Pond;
