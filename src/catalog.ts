// Deterministic mock catalog of furniture and design pieces (1,120 pieces).
// Seeded PRNG so every deploy serves the same catalog.

export const CATEGORIES = [
  "sideboard",
  "dining_table",
  "coffee_table",
  "side_table",
  "desk",
  "bookshelf",
  "sofa",
  "lounge_chair",
  "dining_chair",
  "bed",
  "floor_lamp",
  "pendant_lamp",
  "rug",
  "mirror",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const MATERIALS = [
  "walnut",
  "oak",
  "teak",
  "ash",
  "rosewood",
  "marble",
  "travertine",
  "brass",
  "steel",
  "glass",
  "leather",
  "boucle",
  "linen",
  "wool",
  "rattan",
] as const;
export type Material = (typeof MATERIALS)[number];
export const WOODS: readonly Material[] = ["walnut", "oak", "teak", "ash", "rosewood"];

export const STYLES = [
  "mid_century",
  "scandinavian",
  "japandi",
  "postmodern",
  "art_deco",
  "brutalist",
  "contemporary",
  "rustic",
] as const;
export type Style = (typeof STYLES)[number];

export const PERIODS = ["1930s", "1950s", "1960s", "1970s", "1980s", "1990s", "contemporary"] as const;
export type Period = (typeof PERIODS)[number];

// Each style only appears in the periods it belongs to.
const STYLE_PERIODS: Record<Style, Period[]> = {
  mid_century: ["1950s", "1960s"],
  scandinavian: ["1950s", "1960s", "1970s", "contemporary"],
  japandi: ["contemporary"],
  postmodern: ["1980s", "1990s"],
  art_deco: ["1930s"],
  brutalist: ["1960s", "1970s"],
  contemporary: ["contemporary"],
  rustic: ["1970s", "contemporary"],
};

export type Availability = "in_stock" | "made_to_order" | "sold";

// Words designers actually use, mapped to catalog categories.
export const CATEGORY_SYNONYMS: Record<string, Category> = {
  credenza: "sideboard",
  buffet: "sideboard",
  "media console": "sideboard",
  "tv console": "sideboard",
  "dining table": "dining_table",
  "coffee table": "coffee_table",
  "cocktail table": "coffee_table",
  "side table": "side_table",
  "end table": "side_table",
  nightstand: "side_table",
  "writing desk": "desk",
  bookcase: "bookshelf",
  shelving: "bookshelf",
  couch: "sofa",
  settee: "sofa",
  "lounge chair": "lounge_chair",
  armchair: "lounge_chair",
  "accent chair": "lounge_chair",
  "dining chair": "dining_chair",
  "floor lamp": "floor_lamp",
  "pendant lamp": "pendant_lamp",
  pendant: "pendant_lamp",
  chandelier: "pendant_lamp",
  carpet: "rug",
};

export interface Piece {
  id: string;
  title: string;
  category: Category;
  materials: Material[];
  wood_construction?: "solid" | "veneer";
  style: Style;
  period: Period;
  maker: string;
  gallery: string;
  location: string;
  // Rugs and mirrors are effectively flat: h is omitted for rugs.
  dims_cm: { w: number; d: number; h?: number };
  price_usd: number;
  availability: Availability;
  lead_time_weeks?: number;
  condition?: string;
  description: string;
  images: string[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = mulberry32(20261201);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const between = (lo: number, hi: number) => Math.round(lo + rnd() * (hi - lo));

const MAKERS = [
  "Atelier Mori",
  "Hollis & Vane",
  "Studio Kettle",
  "Nordlys Works",
  "Casa Orsini",
  "Field Joinery",
  "Pell Studio",
  "Ostra Design",
  "Ward & Lune",
  "Kobo Furniture",
  "Margaux Ateliers",
  "Tallow House",
];
const MODEL_NAMES = [
  "Arden", "Bryce", "Calder", "Dorset", "Elva", "Fenwick", "Garrow", "Hale", "Isla", "Juno",
  "Kestrel", "Linden", "Marlow", "Nara", "Oren", "Pembroke", "Quill", "Rowan", "Sable", "Tamsin",
  "Ulla", "Vesper", "Wren", "Yara", "Ziggurat", "Alto", "Bram", "Cove", "Delft", "Ember",
];
const GALLERIES: [string, string][] = [
  ["Harbor Modern", "Brooklyn, NY"],
  ["The Long Room", "Los Angeles, CA"],
  ["Galerie Basse", "Paris, FR"],
  ["Archive Objects", "London, UK"],
  ["Northside Vintage", "Chicago, IL"],
  ["Sora Gallery", "San Francisco, CA"],
  ["Copenhagen Classics", "Copenhagen, DK"],
  ["Desert Mod", "Palm Springs, CA"],
  ["Studio Row", "Austin, TX"],
];
const CONDITIONS = ["excellent, light patina", "very good, minor wear to top", "good, refinished", "excellent, restored"];

// Plausible dimension and price ranges per category.
const SPEC: Record<
  Category,
  { w: [number, number]; d: [number, number]; h: [number, number]; price: [number, number]; mats: Material[] }
> = {
  sideboard: { w: [120, 240], d: [40, 55], h: [65, 90], price: [1200, 9500], mats: ["walnut", "oak", "teak", "rosewood", "ash", "brass", "travertine"] },
  dining_table: { w: [140, 300], d: [80, 110], h: [72, 76], price: [1500, 14000], mats: ["walnut", "oak", "ash", "marble", "travertine", "steel"] },
  coffee_table: { w: [80, 150], d: [50, 90], h: [30, 45], price: [600, 6500], mats: ["walnut", "oak", "marble", "travertine", "glass", "brass"] },
  side_table: { w: [35, 60], d: [35, 60], h: [45, 65], price: [250, 2800], mats: ["walnut", "oak", "marble", "travertine", "brass", "steel"] },
  desk: { w: [100, 180], d: [55, 80], h: [72, 76], price: [900, 7800], mats: ["walnut", "oak", "teak", "ash", "steel"] },
  bookshelf: { w: [60, 220], d: [30, 45], h: [100, 220], price: [700, 8000], mats: ["walnut", "oak", "teak", "ash", "steel"] },
  sofa: { w: [160, 300], d: [85, 105], h: [65, 85], price: [2500, 16000], mats: ["boucle", "linen", "leather", "wool"] },
  lounge_chair: { w: [65, 95], d: [70, 95], h: [70, 100], price: [900, 9000], mats: ["leather", "boucle", "wool", "walnut", "teak", "rattan", "steel"] },
  dining_chair: { w: [42, 55], d: [45, 55], h: [75, 85], price: [250, 1800], mats: ["walnut", "oak", "ash", "rattan", "leather", "linen"] },
  bed: { w: [150, 210], d: [205, 230], h: [80, 120], price: [1800, 12000], mats: ["walnut", "oak", "ash", "linen", "boucle"] },
  floor_lamp: { w: [25, 60], d: [25, 60], h: [140, 190], price: [300, 4500], mats: ["brass", "steel", "linen", "walnut", "glass"] },
  pendant_lamp: { w: [30, 90], d: [30, 90], h: [20, 60], price: [250, 5500], mats: ["brass", "glass", "linen", "steel", "rattan"] },
  rug: { w: [150, 400], d: [200, 500], h: [0, 0], price: [600, 12000], mats: ["wool", "linen"] },
  mirror: { w: [40, 120], d: [2, 5], h: [60, 200], price: [300, 4000], mats: ["brass", "walnut", "oak", "glass", "travertine"] },
};

// Styles that make sense per category (no "mid-century rug in linen" type oddities).
const CATEGORY_STYLES: Partial<Record<Category, Style[]>> = {
  rug: ["contemporary", "japandi", "scandinavian", "rustic"],
  sofa: ["mid_century", "contemporary", "postmodern", "scandinavian", "japandi"],
};

const LABEL: Record<Category, string> = {
  sideboard: "sideboard",
  dining_table: "dining table",
  coffee_table: "coffee table",
  side_table: "side table",
  desk: "desk",
  bookshelf: "bookshelf",
  sofa: "sofa",
  lounge_chair: "lounge chair",
  dining_chair: "dining chair",
  bed: "bed",
  floor_lamp: "floor lamp",
  pendant_lamp: "pendant lamp",
  rug: "rug",
  mirror: "mirror",
};

const STYLE_LABEL: Record<Style, string> = {
  mid_century: "mid-century",
  scandinavian: "Scandinavian",
  japandi: "Japandi",
  postmodern: "postmodern",
  art_deco: "Art Deco",
  brutalist: "brutalist",
  contemporary: "contemporary",
  rustic: "rustic",
};

function describe(p: Omit<Piece, "description">): string {
  const mats = p.materials.join(" and ");
  const wood = p.wood_construction ? ` (${p.wood_construction} ${p.materials.find((m) => WOODS.includes(m))})` : "";
  const label = LABEL[p.category];
  const templates =
    p.period === "contemporary"
      ? [
          `${p.title} by ${p.maker}, a ${STYLE_LABEL[p.style]} ${label} in ${mats}${wood}. Made in small batches; ${p.availability === "made_to_order" ? `ships in about ${p.lead_time_weeks} weeks` : "ready to ship"} from ${p.location}.`,
          `${STYLE_LABEL[p.style][0].toUpperCase() + STYLE_LABEL[p.style].slice(1)} ${label} in ${mats}${wood}, designed and built by ${p.maker}. Represented by ${p.gallery}.`,
        ]
      : [
          `Original ${p.period} ${STYLE_LABEL[p.style]} ${label} attributed to ${p.maker}, in ${mats}${wood}. Condition: ${p.condition}.`,
          `${p.period} ${label} in ${mats}${wood}, ${STYLE_LABEL[p.style]} in line and proportion. Sourced by ${p.gallery} in ${p.location}; condition ${p.condition}.`,
        ];
  return pick(templates);
}

function makePiece(i: number): Piece {
  const category = CATEGORIES[i % CATEGORIES.length];
  const spec = SPEC[category];
  const primary = pick(spec.mats);
  const secondary = rnd() < 0.45 ? pick(spec.mats) : undefined;
  const materials = [...new Set([primary, ...(secondary ? [secondary] : [])])];
  const style = pick(CATEGORY_STYLES[category] ?? STYLES);
  const period = pick(STYLE_PERIODS[style]);
  const maker = pick(MAKERS);
  const [gallery, location] = pick(GALLERIES);
  const roll = rnd();
  const availability: Availability =
    period === "contemporary"
      ? roll < 0.55 ? "in_stock" : roll < 0.92 ? "made_to_order" : "sold"
      : roll < 0.85 ? "in_stock" : "sold"; // vintage pieces are one-offs
  const hasWood = materials.some((m) => WOODS.includes(m));
  const id = `pc_${(1000 + i).toString(36)}`;
  const model = pick(MODEL_NAMES);
  const title = `${model} ${LABEL[category]}`;
  const h = category === "rug" ? undefined : between(...spec.h);
  const base = {
    id,
    title,
    category,
    materials,
    wood_construction: hasWood ? (rnd() < 0.6 ? ("solid" as const) : ("veneer" as const)) : undefined,
    style,
    period,
    maker,
    gallery,
    location,
    dims_cm: { w: between(...spec.w), d: between(...spec.d), ...(h != null ? { h } : {}) },
    price_usd: Math.round(between(...spec.price) / 50) * 50,
    availability,
    lead_time_weeks: availability === "made_to_order" ? between(6, 16) : undefined,
    condition: period === "contemporary" ? undefined : pick(CONDITIONS),
    // Placeholder images (labelled), not product photography.
    images: [1, 2, 3].map((n) => `https://placehold.co/1600x1200/e8e2d9/3b3530/png?text=${encodeURIComponent(`${model} ${LABEL[category]}`).replace(/%20/g, "+")}+(${n}%2F3)`),
  };
  return { ...base, description: describe(base) };
}

export const CATALOG: Piece[] = Array.from({ length: 1120 }, (_, i) => makePiece(i));
export const BY_ID = new Map(CATALOG.map((p) => [p.id, p]));
export const MAKER_NAMES = MAKERS;
