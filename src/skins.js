export const MILESTONES = [
  { threshold: 25, rarity: "common" },
  { threshold: 50, rarity: "uncommon" },
  { threshold: 100, rarity: "rare" },
  { threshold: 250, rarity: "epic" },
  { threshold: 500, rarity: "legendary" }
];
export const RARITIES = MILESTONES.map((m) => m.rarity);
export const DUPLICATE_BONUS = { common: 1, uncommon: 2, rare: 3, epic: 5, legendary: 10 };
export const MAX_PENDING_BONUS = MILESTONES[0].threshold - 1;
export const WELCOME_BOXES = { count: 5, threshold: MILESTONES[0].threshold };
export const DROP_TABLE = {
  common: { common: 70, uncommon: 20, rare: 7, epic: 2.5, legendary: 0.5 },
  uncommon: { common: 40, uncommon: 38, rare: 16, epic: 5, legendary: 1 },
  rare: { common: 20, uncommon: 30, rare: 36, epic: 11, legendary: 3 },
  epic: { common: 10, uncommon: 20, rare: 32, epic: 32, legendary: 6 },
  legendary: { common: 4, uncommon: 10, rare: 26, epic: 50, legendary: 10 }
};
export function rollRarity(boxRarity, random = Math.random) {
  const entries = Object.entries(DROP_TABLE[boxRarity] ?? {});
  if (!entries.length) return boxRarity;
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = random() * total;
  for (const [rarity, w] of entries) if ((r -= w) < 0) return rarity;
  return entries[entries.length - 1][0];
}
export const FEED_MIN_RARITY = "epic";
export const isFeedWorthy = (rarity) => RARITIES.indexOf(rarity) >= RARITIES.indexOf(FEED_MIN_RARITY) && RARITIES.includes(rarity);
export const rarityOf = (threshold) => MILESTONES.find((m) => m.threshold === threshold)?.rarity ?? null;

export const SKINS = [
  { id: "ball-mint", slot: "ball", rarity: "common", name: "Mint", tint: 0xa8ffd0, trail: 0x8cf0c0 },
  { id: "ball-sky", slot: "ball", rarity: "common", name: "Sky", tint: 0x9fd4ff, trail: 0x7cc0ff },
  { id: "paddle-oak", slot: "paddle", rarity: "common", name: "Oak", tint: 0xd9b38c },
  { id: "paddle-moss", slot: "paddle", rarity: "common", name: "Moss", tint: 0xa4c98a },

  { id: "ball-sunset", slot: "ball", rarity: "uncommon", name: "Sunset", tint: 0xffb86b, trail: 0xff8f4d },
  { id: "ball-grape", slot: "ball", rarity: "uncommon", name: "Grape", tint: 0xc79bff, trail: 0xa874ff },
  { id: "paddle-birch", slot: "paddle", rarity: "uncommon", name: "Birch", tint: 0xf2ead8 },
  { id: "paddle-cherry", slot: "paddle", rarity: "uncommon", name: "Cherry", tint: 0xe0806f },

  { id: "ball-ice", slot: "ball", rarity: "rare", name: "Ice", tint: 0xc9f4ff, trail: 0x6ee0ff, glow: 0x6ee0ff },
  { id: "ball-ember", slot: "ball", rarity: "rare", name: "Ember", tint: 0xff9a5c, trail: 0xff4d2e, glow: 0xff4d2e },
  { id: "paddle-midnight", slot: "paddle", rarity: "rare", name: "Midnight", tint: 0x6f7bd9 },
  { id: "paddle-ivy", slot: "paddle", rarity: "rare", name: "Ivy", tint: 0x58c27a },

  { id: "ball-toxic", slot: "ball", rarity: "epic", name: "Toxic", tint: 0xb6ff3c, trail: 0x7cff00, glow: 0x7cff00 },
  { id: "ball-void", slot: "ball", rarity: "epic", name: "Void", tint: 0x8a5cff, trail: 0x4b1fd1, glow: 0x4b1fd1 },
  { id: "paddle-gilded", slot: "paddle", rarity: "epic", name: "Gilded", tint: 0xffd24d },
  { id: "paddle-obsidian", slot: "paddle", rarity: "epic", name: "Obsidian", tint: 0x3b3550 },

  { id: "ball-prism", slot: "ball", rarity: "legendary", name: "Prism", rainbow: true, glow: 0xffffff },
  { id: "ball-supernova", slot: "ball", rarity: "legendary", name: "Supernova", tint: 0xfff4c2, trail: 0xffe066, glow: 0xffe066 },
  { id: "paddle-aurora", slot: "paddle", rarity: "legendary", name: "Aurora", rainbow: true },
  { id: "paddle-starlog", slot: "paddle", rarity: "legendary", name: "Starlog", tint: 0xfff4c2, glow: 0xffe066 },

  { id: "ball-hedgehog", slot: "ball", rarity: "common", name: "Hedgehog", artwork: true, weight: 3 },
  { id: "paddle-bark", slot: "paddle", rarity: "common", name: "Bark", artwork: true, weight: 3 },
  { id: "ball-leaf-crown", slot: "ball", rarity: "uncommon", name: "Leaf Crown", artwork: true, weight: 3 },
  { id: "paddle-garland", slot: "paddle", rarity: "uncommon", name: "Garland", artwork: true, weight: 3 },
  { id: "ball-snow-day", slot: "ball", rarity: "rare", name: "Snow Day", artwork: true, weight: 3 },
  { id: "paddle-clover", slot: "paddle", rarity: "rare", name: "Clover", artwork: true, weight: 3 },
  { id: "ball-sapphire-crown", slot: "ball", rarity: "epic", name: "Sapphire Crown", artwork: true, weight: 3 },
  { id: "paddle-wildflower", slot: "paddle", rarity: "epic", name: "Wildflower", artwork: true, weight: 3 },
  { id: "ball-golden-crown", slot: "ball", rarity: "legendary", name: "Golden Crown", artwork: true, weight: 3 },
  { id: "paddle-gold-chain", slot: "paddle", rarity: "legendary", name: "Gold Chain", artwork: true, weight: 3 }
];
export const DROP_POOLS = Object.fromEntries(RARITIES.map((rarity) => [
  rarity,
  SKINS.filter((skin) => skin.rarity === rarity).flatMap((skin) => Array(skin.weight ?? 1).fill(skin.id))
]));
export const skinById = (id) => SKINS.find((s) => s.id === id) ?? null;
export const SLOTS = ["ball", "paddle"];

export function parseEquipped(raw) {
  let value = null;
  try {
    value = JSON.parse(raw);
  } catch {
  }
  const out = { ball: null, paddle: null };
  for (const slot of SLOTS) {
    const skin = skinById(value?.[slot]);
    if (skin?.slot === slot) out[slot] = skin.id;
  }
  return out;
}

export const reachedMilestones = (rally) => MILESTONES.filter((m) => rally >= m.threshold).map((m) => m.threshold);
