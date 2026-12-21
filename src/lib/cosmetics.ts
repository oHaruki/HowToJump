import { TIERS } from "@/lib/tiers";

/** The shop: what each item is, what it costs, and what a player has on. */

export type Slot = "name" | "font" | "banner" | "effect" | "flair";

/** What a player has equipped, and the colours and seed their items use. */
export type Look = {
  name?: string;
  font?: string;
  banner?: string;
  effect?: string;
  flair?: string;
  /** Name colours. */
  c1?: string;
  c2?: string;
  /** Banner colours. */
  b1?: string;
  b2?: string;
  /** The banner's pattern. */
  seed?: number;
};

/** Ways to unlock an item that can't be bought. */
export type Earned = "goat" | "crown" | "packup";

export type Item = {
  id: string;
  slot: Slot;
  name: string;
  note: string;
  price: number;
  earned?: Earned;
  moving?: boolean;
};

export const EARNED_RULE: Record<Earned, string> = {
  goat: "Reach GOAT",
  crown: "Hold first place on 10 maps",
  packup: "Reach a new pack, then it's yours for a week",
};

/** Maps a player needs first place on for the crown. */
export const CROWN_MAPS = 10;

/** How long confetti stays after reaching a new pack. */
export const PACKUP_DAYS = 7;

/** What a new banner pattern costs. */
export const ROLL_PRICE = 50;

export const ITEMS: Item[] = [
  { id: "n-pack", slot: "name", name: "Pack colour", note: "One colour from a pack you've reached", price: 300 },
  { id: "n-grad", slot: "name", name: "Two-colour gradient", note: "Any two pack colours you've reached", price: 600 },
  { id: "n-glow", slot: "name", name: "Glow", note: "A soft glow in a pack colour", price: 800 },
  { id: "n-gold", slot: "name", name: "Gold leaf", note: "Polished gold", price: 1000 },
  { id: "n-shimmer", slot: "name", name: "Shimmer", note: "A slow light sweep every few seconds", price: 1500 },
  { id: "n-goat", slot: "name", name: "GOAT gradient", note: "", price: 0, earned: "goat" },

  { id: "f-bub", slot: "font", name: "Bubbly", note: "", price: 400 },
  { id: "f-pix", slot: "font", name: "Pixel", note: "", price: 400 },
  { id: "f-arc", slot: "font", name: "Arcade", note: "", price: 400 },
  { id: "f-scr", slot: "font", name: "Script", note: "", price: 400 },

  { id: "mesh", slot: "banner", name: "Mesh", note: "Soft blended colour with film grain", price: 500 },
  { id: "lowpoly", slot: "banner", name: "Low poly", note: "Faceted triangles", price: 600 },
  { id: "glass", slot: "banner", name: "Stained glass", note: "Coloured panes with dark leading", price: 700 },
  { id: "flow", slot: "banner", name: "Flow", note: "Hundreds of strokes following a current", price: 800 },
  { id: "ribbons", slot: "banner", name: "Ribbons", note: "Thick painted strokes on the same current", price: 800 },
  { id: "contours", slot: "banner", name: "Contours", note: "Height lines, like a map of hills", price: 800 },
  { id: "silk", slot: "banner", name: "Silk", note: "Fine threads folding over each other", price: 800 },
  { id: "drift", slot: "banner", name: "Drifting mesh", note: "The mesh, slowly moving", price: 1500, moving: true },
  { id: "current", slot: "banner", name: "Current", note: "Light streaming along the flow lines", price: 1500, moving: true },
  { id: "aurora", slot: "banner", name: "Aurora", note: "Northern lights swaying over a ridge", price: 1800, moving: true },
  { id: "trails", slot: "banner", name: "Star trails", note: "The night sky turning over a forest", price: 1800, moving: true },
  { id: "hole", slot: "banner", name: "Black hole", note: "Light circling the edge", price: 2000, moving: true },
  { id: "goat", slot: "banner", name: "GOAT flow", note: "", price: 0, earned: "goat", moving: true },

  { id: "snow", slot: "effect", name: "Snowfall", note: "", price: 1200 },
  { id: "firefly", slot: "effect", name: "Fireflies", note: "", price: 1200 },
  { id: "spark", slot: "effect", name: "Twinkle", note: "", price: 1200 },
  { id: "petal", slot: "effect", name: "Petals", note: "", price: 1200 },
  { id: "ember", slot: "effect", name: "Embers", note: "", price: 1200 },
  { id: "meteor", slot: "effect", name: "Shooting stars", note: "", price: 1200 },
  { id: "confetti", slot: "effect", name: "Confetti", note: "", price: 0, earned: "packup" },

  { id: "note", slot: "flair", name: "Note", note: "", price: 500 },
  { id: "star", slot: "flair", name: "Star", note: "", price: 500 },
  { id: "bolt", slot: "flair", name: "Bolt", note: "", price: 500 },
  { id: "heart", slot: "flair", name: "Heart", note: "", price: 500 },
  { id: "flame", slot: "flair", name: "Flame", note: "", price: 500 },
  { id: "gem", slot: "flair", name: "Gem", note: "", price: 500 },
  { id: "crown", slot: "flair", name: "Crown", note: "", price: 0, earned: "crown" },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

export function itemById(id: string | null | undefined): Item | null {
  return id ? (BY_ID.get(id) ?? null) : null;
}

/** Name styles that take one colour, and the one that takes two. */
export const ONE_COLOUR = new Set(["n-pack", "n-glow"]);
export const TWO_COLOUR = "n-grad";

export type PackColour = { name: string; hex: string };

const hex = (c: string) => c.toLowerCase();

/** Every pack's colour, Stone to GOAT. */
export const PACK_COLOURS: PackColour[] = TIERS.map((t) => ({ name: t.name, hex: hex(t.color) }));

const ALL_HEX = new Set(PACK_COLOURS.map((c) => c.hex));

/** The colours a player may pick: every pack up to their main level's, Stone at least. */
export function coloursFor(mainTierOrder: number | null): PackColour[] {
  return PACK_COLOURS.slice(0, Math.max(1, mainTierOrder ?? 0));
}

/** The two highest colours a player has, for an item's first colours. */
export function topColours(mainTierOrder: number | null): [string, string] {
  const mine = coloursFor(mainTierOrder);
  const a = mine[mine.length - 1].hex;
  return [a, (mine[mine.length - 2] ?? mine[mine.length - 1]).hex];
}

/** A look as stored, keeping only known items, pack colours and a whole seed. */
export function cleanLook(raw: unknown): Look {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Look = {};
  for (const slot of ["name", "font", "banner", "effect", "flair"] as const) {
    const item = itemById(typeof r[slot] === "string" ? (r[slot] as string) : null);
    if (item && item.slot === slot) out[slot] = item.id;
  }
  for (const k of ["c1", "c2", "b1", "b2"] as const) {
    if (typeof r[k] === "string" && ALL_HEX.has(hex(r[k] as string))) out[k] = hex(r[k] as string);
  }
  if (typeof r.seed === "number" && Number.isSafeInteger(r.seed) && r.seed > 0) out.seed = r.seed;
  return out;
}
