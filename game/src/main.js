// LANTERNFALL entry point: wires the duel engine to the canvas renderer, mouse and
// keyboard input, procedural WebAudio, Madame Vesper's animated turn, and the
// deterministic ?shot= scenes the screenshots are rendered from.
//
// Controls: click a card (or keys 1-8, or arrows + Enter) to play it, Space/E or the
// END TURN button to pass, H help, M mute, R restart. Everything runs offline.

import { CARD_BY_ID } from './cards.js';
import {
  canPlay, endTurn, makeRng, newDuel, playCard, rivalChoose,
} from './engine.js';
import { drawDuel, drawEndPanel, drawHelp, drawTitle, ui } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seed = Number(params.get('seed') || 7);

function fitCanvas() {
  const scale = Math.min(innerWidth / 1280, innerHeight / 720);
  canvas.style.width = `${Math.floor(1280 * scale)}px`;
  canvas.style.height = `${Math.floor(720 * scale)}px`;
}
addEventListener('resize', fitCanvas);
fitCanvas();

// --- procedural sound: plucks, chimes and soft thuds, no audio files --------
let audio = null;
let muted = false;
function ensureAudio() {
  if (!audio) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
  }
  if (audio && audio.state === 'suspended') audio.resume();
}
function tone(freq, dur, type, gain, slideTo) {
  if (!audio || muted) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}
const SOUNDS = {
  play: () => { tone(520, 0.16, 'triangle', 0.16, 780); tone(1040, 0.1, 'sine', 0.06); },
  hurt: () => { tone(180, 0.24, 'sawtooth', 0.1, 70); tone(90, 0.3, 'sine', 0.16, 45); },
  heal: () => { tone(660, 0.2, 'sine', 0.1); setTimeout(() => tone(880, 0.24, 'sine', 0.1), 90); },
  shield: () => tone(340, 0.18, 'square', 0.05, 240),
  chain: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.12), i * 70)); },
  turn: () => tone(392, 0.14, 'triangle', 0.09, 330),
  win: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.13), i * 130)); },
  lose: () => { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.42, 'sine', 0.12), i * 170)); },
  deny: () => tone(150, 0.14, 'square', 0.06, 110),
};

// --- game state ---------------------------------------------------------------
let screen = 'title'; // title | duel | over
let state = newDuel(seed);
let helpOpen = false;
let rivalTimer = 0;
const view = {
  time: 0, hover: -1, selected: -1, hoverEnd: false, hoverStart: false, hoverRestart: false,
  floats: [], particles: [], shake: 0, sincePlay: 9,
  hurt: { player: 0, rival: 0 }, rng: makeRng(4242),
};

function announce() {
  const last = state.log[state.log.length - 1] || '';
  status.textContent = `${last} Your flame ${Math.max(0, state.player.flame)}, `
    + `Vesper's flame ${Math.max(0, state.rival.flame)}, oil ${state.player.oil}.`;
}

const ANCHORS = {
  player: { x: 130, y: 548 },
  rival: { x: 330, y: 112 },
  table: { x: 618, y: 330 },
};

function burst(x, y, color, count = 22, speed = 190) {
  for (let i = 0; i < count; i += 1) {
    const a = view.rng() * Math.PI * 2;
    const v = speed * (0.3 + view.rng() * 0.9);
    view.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70,
      size: 1.6 + view.rng() * 3.4, color, age: 0, life: 0.7 + view.rng() * 0.7,
    });
  }
}

// Turn engine events into floating numbers, particles, shake and sound.
function drainEvents() {
  for (const ev of state.events.splice(0)) {
    const anchor = ANCHORS[ev.side] || ANCHORS.table;
    if (ev.kind === 'play') {
      view.sincePlay = 0;
      SOUNDS.play();
      const card = CARD_BY_ID.get(ev.cardId);
      burst(ANCHORS.table.x, ANCHORS.table.y, card ? '#ffd27a' : '#ffffff', ev.chained ? 42 : 20);
    } else if (ev.kind === 'hurt') {
      view.hurt[ev.side] = 0.55;
      view.shake = Math.min(13, 4 + ev.amount * 0.8);
      view.floats.push({
        x: anchor.x + 90, y: anchor.y, text: `-${ev.amount}`, color: '#ff7a4d', age: 0, size: 34,
      });
      burst(anchor.x + 40, anchor.y, '#ff9a3c', 26);
      SOUNDS.hurt();
    } else if (ev.kind === 'heal' && ev.amount > 0) {
      view.floats.push({ x: anchor.x + 90, y: anchor.y, text: `+${ev.amount}`, color: '#7fe0a8', age: 0, size: 30 });
      burst(anchor.x + 40, anchor.y, '#7fe0a8', 18, 120);
      SOUNDS.heal();
    } else if (ev.kind === 'shield') {
      view.floats.push({ x: anchor.x + 90, y: anchor.y, text: `SHIELD +${ev.amount}`, color: '#8fb7ff', age: 0, size: 22 });
      SOUNDS.shield();
    } else if (ev.kind === 'oil') {
      view.floats.push({ x: anchor.x + 90, y: anchor.y + 40, text: `OIL +${ev.amount}`, color: '#ffd27a', age: 0, size: 22 });
    } else if (ev.kind === 'chain') {
      view.floats.push({
        x: 408, y: 300, text: `CHAIN x${ev.amount}!`, color: '#ffe9a8', age: 0, size: 36,
      });
      burst(ANCHORS.table.x, 300, '#ffd94d', 46, 260);
      SOUNDS.chain();
    }
  }
  announce();
  if (state.turn === 'over' && screen === 'duel') {
    screen = 'over';
    if (state.winner === 'player') SOUNDS.win();
    else if (state.winner === 'rival') SOUNDS.lose();
  }
}

function startDuel(newSeed) {
  state = newDuel(newSeed);
  screen = 'duel';
  helpOpen = false;
  view.floats = [];
  view.particles = [];
  view.selected = -1;
  rivalTimer = 0;
  drainEvents();
}

function tryPlay(index) {
  if (screen !== 'duel' || helpOpen) return;
  ensureAudio();
  if (state.turn !== 'player') return;
  if (!canPlay(state, 'player', index)) {
    SOUNDS.deny();
    const card = CARD_BY_ID.get(state.player.hand[index]);
    if (card) {
      view.floats.push({
        x: 618, y: 500, text: `Needs ${card.cost} oil — you have ${state.player.oil}`,
        color: '#ffb03c', age: 0, size: 22,
      });
    }
    return;
  }
  playCard(state, 'player', index);
  view.selected = -1;
  view.hover = -1;
  drainEvents();
}

function tryEndTurn() {
  if (screen !== 'duel' || helpOpen || state.turn !== 'player') return;
  ensureAudio();
  SOUNDS.turn();
  endTurn(state);
  view.selected = -1;
  rivalTimer = 0.85; // a breath before Madame Vesper answers
  drainEvents();
}

// Madame Vesper plays one card at a time so each lands with its own animation.
function stepRival(dt) {
  if (screen !== 'duel' || state.turn !== 'rival') return;
  rivalTimer -= dt;
  if (rivalTimer > 0) return;
  const choice = rivalChoose(state);
  if (choice === -1) {
    endTurn(state);
    SOUNDS.turn();
    drainEvents();
    return;
  }
  playCard(state, 'rival', choice);
  rivalTimer = 1.05;
  drainEvents();
}

// --- input ----------------------------------------------------------------------
function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * 1280,
    y: ((event.clientY - rect.top) / rect.height) * 720,
  };
}
function inside(p, r) {
  return r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
function cardAt(p) {
  // topmost card wins: later cards overlap earlier ones in the fan
  for (let i = ui.cards.length - 1; i >= 0; i -= 1) {
    if (inside(p, ui.cards[i])) return ui.cards[i].index;
  }
  return -1;
}

canvas.addEventListener('pointermove', (event) => {
  const p = canvasPoint(event);
  view.hover = screen === 'duel' ? cardAt(p) : -1;
  view.hoverEnd = inside(p, ui.endTurn);
  view.hoverStart = inside(p, ui.start);
  view.hoverRestart = inside(p, ui.restart);
});
canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  const p = canvasPoint(event);
  if (helpOpen) { helpOpen = false; return; }
  if (screen === 'title') { startDuel((Date.now() % 2147483647) >>> 0); return; }
  if (screen === 'over') { startDuel((Date.now() % 2147483647) >>> 0); return; }
  if (inside(p, ui.endTurn)) { tryEndTurn(); return; }
  const index = cardAt(p);
  if (index >= 0) tryPlay(index);
});

addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'h') { helpOpen = !helpOpen; return; }
  if (key === 'm') { muted = !muted; return; }
  if (helpOpen) { helpOpen = false; return; }
  if (screen === 'title' && (key === 'enter' || key === ' ')) {
    event.preventDefault();
    ensureAudio();
    startDuel((Date.now() % 2147483647) >>> 0);
    return;
  }
  if (key === 'r' && screen !== 'title') {
    ensureAudio();
    startDuel((Date.now() % 2147483647) >>> 0);
    return;
  }
  if (screen !== 'duel') return;
  if (key === ' ' || key === 'e') { event.preventDefault(); tryEndTurn(); return; }
  if (key >= '1' && key <= '8') { tryPlay(Number(key) - 1); return; }
  if (key === 'arrowleft' || key === 'arrowright') {
    const n = state.player.hand.length;
    if (n === 0) return;
    const dir = key === 'arrowleft' ? -1 : 1;
    view.selected = view.selected === -1
      ? (dir > 0 ? 0 : n - 1)
      : (view.selected + dir + n) % n;
    view.hover = view.selected;
    return;
  }
  if (key === 'enter' && view.selected >= 0) tryPlay(view.selected);
});

// --- deterministic screenshot scenes ---------------------------------------------
// Each scene stages a real duel state through the engine itself (hands dealt from
// named cards, effects applied by playCard), freezes the clock and effects at a
// photogenic instant, and draws once. Same seed, same frame, every run.
function stageDuel({ playerHand, rivalHand, playerFlame, rivalFlame, playerShield, rivalShield,
                     oil, round, lastPlayed, chain, log }) {
  state = newDuel(seed);
  screen = 'duel';
  state.round = round;
  state.player.hand = playerHand.slice();
  state.rival.hand = rivalHand.slice();
  state.player.flame = playerFlame;
  state.rival.flame = rivalFlame;
  state.player.shield = playerShield;
  state.rival.shield = rivalShield;
  state.player.oil = oil;
  state.player.oilMax = Math.min(8, 2 + round);
  state.rival.oil = 2;
  state.rival.oilMax = state.player.oilMax;
  state.lastPlayed = lastPlayed;
  state.player.chain = chain || 0;
  state.log = log.slice();
  state.events = [];
  view.time = 2.4;
  view.sincePlay = 0.12;
  view.hover = 2;
  view.selected = 2;
}

function stageShot(name) {
  if (name === 'title') {
    screen = 'title';
    view.time = 2.4;
    view.hoverStart = true;
    drawTitle(ctx, view);
    return;
  }
  if (name === 'end') {
    // both endings from the real end-panel code, side by side
    state = newDuel(seed);
    state.round = 9;
    state.player.cardsPlayed = 21;
    state.player.damageDealt = 47;
    view.time = 2.4;
    state.player.flame = 14;
    state.rival.flame = 0;
    drawEndPanel(ctx, state, true, 0, 0, 640, 720, view);
    state.player.flame = 0;
    state.rival.flame = 11;
    state.player.cardsPlayed = 19;
    state.player.damageDealt = 38;
    drawEndPanel(ctx, state, false, 640, 0, 640, 720, view);
    ctx.fillStyle = '#ffd94d';
    ctx.fillRect(638, 0, 4, 720);
    return;
  }
  if (name === 'combo') {
    stageDuel({
      playerHand: ['ember-fox', 'moon-moth', 'lantern-tiger', 'rain-charm', 'peony-sprite'],
      rivalHand: ['storm-kite', 'moonpaper', 'gale-dancer', 'seed-vault'],
      playerFlame: 21, rivalFlame: 13, playerShield: 5, rivalShield: 0,
      oil: 4, round: 5, chain: 3,
      lastPlayed: { cardId: 'cinder-crane', by: 'player' },
      log: [
        'You play Spark Sprite — Madame Vesper loses 2 flame.',
        'You play Ember Fox — CHAIN x2 flare — Madame Vesper loses 8 flame.',
        'You play Cinder Crane — CHAIN x3 flare — Madame Vesper loses 10 flame.',
        'Madame Vesper is kindled: burn 2 for 2 turns.',
      ],
    });
    view.floats = [
      { x: 430, y: 112, text: '-10', color: '#ff7a4d', age: 0.25, size: 40 },
      { x: 408, y: 300, text: 'CHAIN x3!', color: '#ffe9a8', age: 0.2, size: 36 },
    ];
    view.hurt.rival = 0.4;
    const fx = makeRng(99);
    for (let i = 0; i < 70; i += 1) {
      view.particles.push({
        x: 618 + (fx() - 0.5) * 420, y: 330 + (fx() - 0.5) * 240,
        vx: 0, vy: 0, size: 1.8 + fx() * 3.6,
        color: ['#ffd94d', '#ff9a3c', '#ffe9a8'][i % 3], age: fx() * 0.5, life: 1.4,
      });
    }
    drawDuel(ctx, state, view);
    return;
  }
  // cover: the whole duel at a glance — both hands, both flames, oil, shields,
  // the face-up card on the mat, the log and a raised, glowing choice.
  stageDuel({
    playerHand: ['ember-fox', 'mirror-owl', 'lantern-tiger', 'bloom-serpent', 'storm-kite', 'star-lantern'],
    rivalHand: ['thunder-drum', 'moonpaper', 'gale-dancer', 'thorn-turtle', 'moon-moth'],
    playerFlame: 24, rivalFlame: 19, playerShield: 7, rivalShield: 4,
    oil: 6, round: 4, chain: 0,
    lastPlayed: { cardId: 'eclipse-bell', by: 'rival' },
    log: [
      'Madame Vesper plays Eclipse Bell — You lose 7 flame (7 shielded).',
      'Madame Vesper plays Moonpaper Aegis: +7 shield.',
      'Your lanterns sway. Oil refills to 6.',
      'Chain two EMBER cards to flare the Lantern Tiger.',
    ],
  });
  view.floats = [{ x: 230, y: 548, text: 'SHIELD +7', color: '#8fb7ff', age: 0.45, size: 22 }];
  const fx = makeRng(1234);
  for (let i = 0; i < 44; i += 1) {
    view.particles.push({
      x: 618 + (fx() - 0.5) * 560, y: 360 + (fx() - 0.5) * 260,
      vx: 0, vy: 0, size: 1.4 + fx() * 2.8,
      color: ['#ffd27a', '#8fb7ff', '#ffe9a8'][i % 3], age: fx() * 0.6, life: 1.6,
    });
  }
  drawDuel(ctx, state, view);
}

if (shot) {
  stageShot(shot);
  document.title = `LANTERNFALL shot ${shot}`;
} else {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    view.time += dt;
    view.sincePlay += dt;
    view.shake = Math.max(0, view.shake - dt * 42);
    view.hurt.player = Math.max(0, view.hurt.player - dt * 1.6);
    view.hurt.rival = Math.max(0, view.hurt.rival - dt * 1.6);
    for (const f of view.floats) f.age += dt;
    view.floats = view.floats.filter((f) => f.age < 1.5);
    for (const p of view.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
    }
    view.particles = view.particles.filter((p) => p.age < p.life);
    stepRival(dt);
    if (screen === 'title') drawTitle(ctx, view);
    else if (screen === 'over') drawEndPanel(ctx, state, state.winner === 'player', 0, 0, 1280, 720, view);
    else drawDuel(ctx, state, view);
    if (helpOpen) drawHelp(ctx);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
