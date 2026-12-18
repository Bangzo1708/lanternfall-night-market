// LANTERNFALL duel rules, kept free of drawing and input so the same code drives the
// live game, the rival's brain and the deterministic screenshot scenes.
//
// A duel: two lantern-keepers, 30 flame each. Oil is the energy that pays for cards;
// it refills each turn and the pool grows by one a round (3 up to 8), so late turns
// can chain the expensive festival cards. The signature rule is the CHAIN: the second
// card of the same suit played in one turn (and every one after) flares — its flame
// damage and healing each gain +2, shown as a growing chain banner on the table.
// Shields absorb damage before flame; burn ticks at the start of the victim's turn;
// an empty deck reshuffles its discard and costs 1 flame (the lantern sputters).

import { CARD_BY_ID, buildDeck } from './cards.js';

export const MAX_FLAME = 30;
export const HAND_LIMIT = 8;
export const CHAIN_BONUS = 2;

// Small seeded PRNG (mulberry32): screenshot scenes and replays are reproducible,
// while a normal game seeds it from the clock.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(ids, rng) {
  const deck = ids.slice();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function makeKeeper(name, title, rng) {
  return {
    name, title,
    flame: MAX_FLAME, shield: 0, burn: 0, burnTurns: 0, sapNext: 0,
    oil: 0, oilMax: 3,
    deck: shuffled(buildDeck(), rng), hand: [], discard: [],
    suitCount: {}, chain: 0, cardsPlayed: 0, damageDealt: 0,
  };
}

export function newDuel(seed) {
  const rng = makeRng(seed);
  const state = {
    rng, seed,
    round: 1,
    turn: 'player', // 'player' | 'rival' | 'over'
    winner: null,
    player: makeKeeper('You', 'Keeper of the East Stall', rng),
    rival: makeKeeper('Madame Vesper', 'Keeper of the West Stall', rng),
    log: ['The market holds its breath. Two lanterns, one flame each.'],
    lastPlayed: null, // { cardId, by } — the face-up card resting on the table
    events: [],       // transient effects the renderer animates: {kind, side, amount, cardId}
  };
  drawCards(state, state.player, 5);
  drawCards(state, state.rival, 5);
  startTurn(state, 'player', true);
  return state;
}

export function foeOf(state, side) {
  return side === 'player' ? state.rival : state.player;
}

function say(state, line) {
  state.log.push(line);
  if (state.log.length > 30) state.log.splice(0, state.log.length - 30);
}

export function drawCards(state, keeper, count) {
  for (let i = 0; i < count; i += 1) {
    if (keeper.hand.length >= HAND_LIMIT) return;
    if (keeper.deck.length === 0) {
      if (keeper.discard.length === 0) return;
      keeper.deck = shuffled(keeper.discard, state.rng);
      keeper.discard = [];
      keeper.flame -= 1;
      say(state, `${keeper.name}'s lantern sputters on an empty deck (-1 flame).`);
      state.events.push({ kind: 'hurt', side: keeper === state.player ? 'player' : 'rival', amount: 1 });
      if (checkEnd(state)) return;
    }
    keeper.hand.push(keeper.deck.pop());
  }
}

function dealDamage(state, targetSide, amount, sourceLabel) {
  const target = state[targetSide];
  let left = amount;
  const absorbed = Math.min(target.shield, left);
  target.shield -= absorbed;
  left -= absorbed;
  target.flame -= left;
  state.events.push({ kind: 'hurt', side: targetSide, amount, absorbed });
  if (sourceLabel) {
    say(state, absorbed > 0 && left === 0
      ? `${sourceLabel} — ${target.name}'s shield drinks all ${amount}.`
      : `${sourceLabel} — ${target.name} loses ${left} flame${absorbed ? ` (${absorbed} shielded)` : ''}.`);
  }
  checkEnd(state);
  return left;
}

export function checkEnd(state) {
  if (state.turn === 'over') return true;
  if (state.rival.flame <= 0 && state.player.flame <= 0) {
    state.turn = 'over'; state.winner = 'draw';
  } else if (state.rival.flame <= 0) {
    state.turn = 'over'; state.winner = 'player';
  } else if (state.player.flame <= 0) {
    state.turn = 'over'; state.winner = 'rival';
  } else {
    return false;
  }
  say(state, state.winner === 'draw'
    ? 'Both lanterns gutter out together. The market calls it a draw.'
    : state.winner === 'player'
      ? 'Madame Vesper\'s lantern falls dark. The East Stall keeps the night!'
      : 'Your lantern falls dark. Madame Vesper bows over the ashes.');
  return true;
}

export function startTurn(state, side, first = false) {
  const keeper = state[side];
  state.turn = side;
  keeper.suitCount = {};
  keeper.chain = 0;
  keeper.oilMax = Math.min(8, 2 + state.round);
  keeper.oil = Math.max(0, keeper.oilMax - keeper.sapNext);
  if (keeper.sapNext > 0) say(state, `${keeper.name} starts short of oil (-${keeper.sapNext}).`);
  keeper.sapNext = 0;
  if (!first) drawCards(state, keeper, 1);
  if (state.turn === 'over') return;
  if (keeper.burnTurns > 0 && keeper.burn > 0) {
    keeper.burnTurns -= 1;
    const burn = keeper.burn;
    if (keeper.burnTurns === 0) keeper.burn = 0;
    dealDamage(state, side, burn, `Kindled embers flare`);
  }
}

export function endTurn(state) {
  if (state.turn === 'over') return;
  if (state.turn === 'player') {
    startTurn(state, 'rival');
  } else {
    state.round += 1;
    startTurn(state, 'player');
  }
}

export function canPlay(state, side, handIndex) {
  if (state.turn !== side) return false;
  const keeper = state[side];
  const card = CARD_BY_ID.get(keeper.hand[handIndex]);
  return Boolean(card) && card.cost <= keeper.oil;
}

// Play the card at handIndex for `side`. Returns a summary the renderer/audio use,
// or null when the play is illegal. Chain flare applies from the second card of a
// suit in the same turn: +2 flame damage and +2 healing, stacking per extra card.
export function playCard(state, side, handIndex) {
  if (!canPlay(state, side, handIndex)) return null;
  const keeper = state[side];
  const foeSide = side === 'player' ? 'rival' : 'player';
  const foe = state[foeSide];
  const [cardId] = keeper.hand.splice(handIndex, 1);
  const card = CARD_BY_ID.get(cardId);
  keeper.oil -= card.cost;
  keeper.cardsPlayed += 1;
  keeper.discard.push(cardId);
  state.lastPlayed = { cardId, by: side };

  const seen = (keeper.suitCount[card.suit] || 0) + 1;
  keeper.suitCount[card.suit] = seen;
  const chained = seen >= 2;
  if (chained) keeper.chain = seen;
  const flare = chained ? CHAIN_BONUS : 0;

  const summary = { card, side, chained, chain: keeper.chain, damage: 0, healed: 0 };
  state.events.push({ kind: 'play', side, cardId, chained });

  if (card.shield) {
    keeper.shield += card.shield;
    state.events.push({ kind: 'shield', side, amount: card.shield });
    say(state, `${keeper.name} plays ${card.name}: +${card.shield} shield.`);
  }
  if (card.heal) {
    const amount = card.heal + flare;
    const before = keeper.flame;
    keeper.flame = Math.min(MAX_FLAME, keeper.flame + amount);
    summary.healed = keeper.flame - before;
    state.events.push({ kind: 'heal', side, amount: summary.healed });
    say(state, `${keeper.name} plays ${card.name}: +${summary.healed} flame${chained ? ' (chain flare!)' : ''}.`);
  }
  if (card.oil) {
    keeper.oil += card.oil;
    state.events.push({ kind: 'oil', side, amount: card.oil });
    say(state, `${keeper.name} plays ${card.name}: +${card.oil} oil.`);
  }
  if (card.atk) {
    const amount = card.atk + flare;
    summary.damage = amount;
    keeper.damageDealt += amount;
    dealDamage(state, foeSide, amount,
      `${keeper.name} plays ${card.name}${chained ? ` — CHAIN x${seen} flare` : ''}`);
  }
  if (card.burn && state.turn !== 'over') {
    foe.burn = Math.max(foe.burn, card.burn);
    foe.burnTurns = Math.max(foe.burnTurns, 2);
    say(state, `${foe.name} is kindled: burn ${card.burn} for 2 turns.`);
  }
  if (card.sap && state.turn !== 'over') {
    foe.sapNext += card.sap;
    say(state, `${foe.name} will start next turn with ${card.sap} less oil.`);
  }
  if (card.draw && state.turn !== 'over') {
    drawCards(state, keeper, card.draw);
    say(state, side === 'player' ? `You draw ${card.draw}.` : `${keeper.name} draws ${card.draw}.`);
  }
  if (chained) state.events.push({ kind: 'chain', side, amount: seen });
  return summary;
}

// --- Madame Vesper's brain -------------------------------------------------
// Scores every playable card in context: lethal first, healing when her flame is
// low, shields when the player is holding a big hand, chain completions valued,
// cheap draw early. She plays one card per call so the renderer can animate the
// sequence; -1 means she is done and ends her turn.
export function rivalChoose(state) {
  const me = state.rival;
  const foe = state.player;
  let best = -1;
  let bestScore = 0.5; // she holds a card whose value is below this
  for (let i = 0; i < me.hand.length; i += 1) {
    const card = CARD_BY_ID.get(me.hand[i]);
    if (card.cost > me.oil) continue;
    const seen = (me.suitCount[card.suit] || 0) + 1;
    const flare = seen >= 2 ? CHAIN_BONUS : 0;
    let score = 0;
    if (card.atk) {
      const dmg = card.atk + flare;
      score += dmg * 1.15;
      if (dmg >= foe.flame + foe.shield) score += 100; // lethal: always take it
      if (foe.shield > 0) score -= Math.min(foe.shield, dmg) * 0.35;
    }
    if (card.heal) {
      const missing = MAX_FLAME - me.flame;
      score += Math.min(card.heal + flare, missing) * (me.flame <= 12 ? 1.5 : 0.55);
    }
    if (card.shield) score += card.shield * (me.flame <= 14 ? 0.95 : 0.6);
    if (card.draw) score += card.draw * 2.4;
    if (card.oil) score += card.oil * 1.8;
    if (card.burn) score += card.burn * 2.2;
    if (card.sap) score += card.sap * 2.0;
    if (seen >= 2) score += 3.5; // completing a chain is worth real tempo
    // setting a chain up: a first card whose suit she can follow this turn is
    // worth more than the same card played alone, so she sequences her hand
    if (seen === 1 && me.hand.some((id, j) => j !== i
      && CARD_BY_ID.get(id).suit === card.suit
      && CARD_BY_ID.get(id).cost <= me.oil - card.cost)) score += 1.6;
    score -= card.cost * 0.55;
    score += state.rng() * 0.8; // a little theatre: she is not a spreadsheet
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}
