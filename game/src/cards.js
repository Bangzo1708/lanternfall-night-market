// LANTERNFALL card pool. Four suits of the night market: EMBER (direct flame damage and
// lingering burn), MOON (paper shields, mirrors and card draw), BLOOM (healing, thorn
// guards and stored oil) and STORM (tempo: cheap strikes that steal the rival's oil).
// Every card is original to this game; `art` names the procedural illustration the
// renderer paints on the card face, so no image files are needed at all.

export const SUITS = {
  EMBER: { label: 'EMBER', deep: '#7a1e12', mid: '#c94a1e', bright: '#ff9a3c', glow: '#ffd27a', ink: '#fff3df' },
  MOON:  { label: 'MOON',  deep: '#1d2a6b', mid: '#3d55b8', bright: '#8fb7ff', glow: '#dbe9ff', ink: '#eef4ff' },
  BLOOM: { label: 'BLOOM', deep: '#14532d', mid: '#2e8b57', bright: '#7fe0a8', glow: '#ffe3f1', ink: '#f2fff6' },
  STORM: { label: 'STORM', deep: '#3b1d6e', mid: '#7a3fd1', bright: '#c79bff', glow: '#fff3a6', ink: '#f7efff' },
};

// Fields: cost = oil to play. atk = flame damage to the rival keeper (shield absorbs
// first). shield/heal/draw/oil = gains for the player of the card. burn = damage the
// rival takes at the start of their next two turns. sap = oil the rival loses next turn.
export const CARDS = [
  { id: 'spark-sprite',  name: 'Spark Sprite',   suit: 'EMBER', cost: 0, atk: 2,                art: 'sprite',  rarity: 1, text: 'Deal 2 flame.' },
  { id: 'ember-fox',     name: 'Ember Fox',      suit: 'EMBER', cost: 2, atk: 6,                art: 'fox',     rarity: 1, text: 'Deal 6 flame.' },
  { id: 'cinder-crane',  name: 'Cinder Crane',   suit: 'EMBER', cost: 3, atk: 8, burn: 2,        art: 'crane',   rarity: 2, text: 'Deal 8 flame. Kindle: burn 2 for 2 turns.' },
  { id: 'lantern-tiger', name: 'Lantern Tiger',  suit: 'EMBER', cost: 5, atk: 13,               art: 'tiger',   rarity: 3, text: 'Deal 13 flame.' },
  { id: 'festival-drake',name: 'Festival Drake', suit: 'EMBER', cost: 7, atk: 16, heal: 4,      art: 'drake',   rarity: 3, text: 'Deal 16 flame. Restore 4 flame.' },

  { id: 'moonpaper',     name: 'Moonpaper Aegis',suit: 'MOON',  cost: 1, shield: 7,             art: 'aegis',   rarity: 1, text: 'Gain 7 shield.' },
  { id: 'moon-moth',     name: 'Moon Moth',      suit: 'MOON',  cost: 2, draw: 2, heal: 2,    art: 'moth',    rarity: 1, text: 'Draw 2 cards. Restore 2 flame.' },
  { id: 'mirror-owl',    name: 'Mirror Owl',     suit: 'MOON',  cost: 3, atk: 5, draw: 1,      art: 'owl',     rarity: 2, text: 'Deal 5 flame. Draw 1 card.' },
  { id: 'star-lantern',  name: 'Star Lantern',   suit: 'MOON',  cost: 3, heal: 6, shield: 4,    art: 'lantern', rarity: 2, text: 'Restore 6 flame. Gain 4 shield.' },
  { id: 'eclipse-bell',  name: 'Eclipse Bell',   suit: 'MOON',  cost: 4, atk: 7, shield: 5,    art: 'bell',    rarity: 2, text: 'Deal 7 flame. Gain 5 shield.' },

  { id: 'peony-sprite',  name: 'Peony Sprite',   suit: 'BLOOM', cost: 1, heal: 5,               art: 'peony',   rarity: 1, text: 'Restore 5 flame.' },
  { id: 'seed-vault',    name: 'Seed Vault',     suit: 'BLOOM', cost: 2, oil: 2, draw: 1,      art: 'seed',    rarity: 1, text: 'Gain 2 oil this turn. Draw 1 card.' },
  { id: 'thorn-turtle',  name: 'Thorn Turtle',   suit: 'BLOOM', cost: 3, shield: 9, atk: 3,    art: 'turtle',  rarity: 2, text: 'Gain 9 shield. Deal 3 flame.' },
  { id: 'bloom-serpent', name: 'Bloom Serpent',  suit: 'BLOOM', cost: 4, atk: 8, heal: 4,      art: 'serpent', rarity: 2, text: 'Deal 8 flame. Restore 4 flame.' },
  { id: 'gilded-carp',   name: 'Gilded Carp',    suit: 'BLOOM', cost: 3, heal: 3, draw: 1,      art: 'carp',    rarity: 2, text: 'Restore 3 flame. Draw 1 card.' },

  { id: 'rain-charm',    name: 'Rain Charm',     suit: 'STORM', cost: 1, shield: 4, draw: 1,    art: 'charm',   rarity: 1, text: 'Gain 4 shield. Draw 1 card.' },
  { id: 'storm-kite',    name: 'Storm Kite',     suit: 'STORM', cost: 2, atk: 4, draw: 1,      art: 'kite',    rarity: 1, text: 'Deal 4 flame. Draw 1 card.' },
  { id: 'gale-dancer',   name: 'Gale Dancer',    suit: 'STORM', cost: 3, atk: 6, sap: 1,       art: 'dancer',  rarity: 2, text: 'Deal 6 flame. Rival loses 1 oil next turn.' },
  { id: 'thunder-drum',  name: 'Thunder Drum',   suit: 'STORM', cost: 5, atk: 11, sap: 2,      art: 'drum',    rarity: 3, text: 'Deal 11 flame. Rival loses 2 oil next turn.' },
];

export const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));

// One keeper's deck: commons in pairs, rares single, 27 cards. Both keepers draw from
// the same recipe, so a duel is decided by play and the shuffle, not deck advantage.
const RECIPE = [
  ['spark-sprite', 2], ['ember-fox', 3], ['cinder-crane', 2], ['lantern-tiger', 1], ['festival-drake', 1],
  ['moonpaper', 3], ['moon-moth', 2], ['mirror-owl', 2], ['star-lantern', 1], ['eclipse-bell', 1],
  ['peony-sprite', 2], ['seed-vault', 1], ['thorn-turtle', 2], ['bloom-serpent', 1], ['gilded-carp', 1],
  ['rain-charm', 2], ['storm-kite', 2], ['gale-dancer', 1], ['thunder-drum', 1],
];

export function buildDeck() {
  const deck = [];
  for (const [id, copies] of RECIPE) {
    for (let i = 0; i < copies; i += 1) deck.push(id);
  }
  return deck;
}
