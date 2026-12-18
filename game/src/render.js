// LANTERNFALL renderer: everything is painted on one 1280x720 canvas — the night
// market, the wooden duel table, ornamental cards with procedural illustrations,
// keeper portraits, flame bars, oil pips, the battle log and every screen (title,
// help, victory, defeat). No image or font files: gradients, paths and system fonts
// only, so the game plays offline from its own files.
//
// The renderer also records the clickable rectangles it just drew in `ui`, which the
// input code hit-tests against — what you see is exactly what you can click.

import { CARD_BY_ID, SUITS } from './cards.js';
import { MAX_FLAME } from './engine.js';

export const W = 1280;
export const H = 720;
export const ui = { cards: [], endTurn: null, start: null, restart: null, help: null };

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

// Deterministic decoration: stars, stall lanterns and wood grain never flicker
// between frames or screenshot runs.
function seeded(n) {
  let a = n >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const STARS = (() => {
  const r = seeded(1407);
  return Array.from({ length: 150 }, () => ({ x: r() * W, y: r() * 330, s: 0.6 + r() * 1.7, p: r() * 6.28 }));
})();
const STRING_LANTERNS = (() => {
  const r = seeded(90210);
  const rows = [];
  for (const [y0, sag, n, size] of [[58, 46, 9, 15], [118, 60, 7, 20]]) {
    const row = [];
    for (let i = 0; i < n; i += 1) {
      const t = i / (n - 1);
      row.push({ x: 60 + t * (W - 120), y: y0 + Math.sin(t * Math.PI) * sag, s: size * (0.85 + r() * 0.4), hue: r() });
    }
    rows.push(row);
  }
  return rows;
})();

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, font, color, align = 'left', shadow = 0) {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (shadow) {
    ctx.fillStyle = 'rgba(4,6,20,0.75)';
    ctx.fillText(str, x + shadow, y + shadow);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function wrap(ctx, str, maxWidth) {
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

// --- suit glyphs, drawn as paths so no emoji font is ever needed ------------
export function drawSuitGlyph(ctx, suit, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  if (suit === 'EMBER') { // a teardrop flame with a bright heart
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.75, -s * 0.25, s * 0.6, s * 0.55, 0, s * 0.85);
    ctx.bezierCurveTo(-s * 0.6, s * 0.55, -s * 0.75, -s * 0.25, 0, -s);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.32, s * 0.24, s * 0.36, 0, 0, 6.29);
    ctx.fill();
  } else if (suit === 'MOON') { // crescent: outer arc swept back along an inner arc
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.85, Math.PI * 0.32, Math.PI * 1.68);
    ctx.quadraticCurveTo(s * 0.62, 0, Math.cos(Math.PI * 0.32) * s * 0.85, Math.sin(Math.PI * 0.32) * s * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); // a small star keeps the crescent company
    ctx.arc(s * 0.55, -s * 0.45, s * 0.16, 0, 6.29);
    ctx.fill();
  } else if (suit === 'BLOOM') { // five petals around a seed
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * s * 0.48, Math.sin(a) * s * 0.48, s * 0.34, s * 0.5, a + Math.PI / 2, 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = '#fff7d6';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.26, 0, 6.29);
    ctx.fill();
  } else { // STORM: a forked bolt
    ctx.beginPath();
    ctx.moveTo(s * 0.28, -s);
    ctx.lineTo(-s * 0.45, s * 0.18);
    ctx.lineTo(-s * 0.02, s * 0.18);
    ctx.lineTo(-s * 0.3, s);
    ctx.lineTo(s * 0.52, -s * 0.22);
    ctx.lineTo(s * 0.08, -s * 0.22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// --- procedural card illustrations ------------------------------------------
// Each kind is a little silhouette scene in the suit's palette: a halo moon/sun,
// layered hills and one bold creature or object. Painted fresh every frame, so a
// card face is code, not a borrowed picture.
function poly(ctx, pts, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

function drawArt(ctx, card, x, y, w, h) {
  const pal = SUITS[card.suit];
  const sky = ctx.createLinearGradient(x, y, x, y + h);
  sky.addColorStop(0, pal.deep);
  sky.addColorStop(0.65, pal.mid);
  sky.addColorStop(1, pal.bright);
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);
  // halo + rays behind the subject
  const cx = x + w / 2;
  const cy = y + h * 0.46;
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.62);
  halo.addColorStop(0, 'rgba(255,244,214,0.95)');
  halo.addColorStop(0.45, 'rgba(255,224,160,0.45)');
  halo.addColorStop(1, 'rgba(255,224,160,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#fff3d0';
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.3, 0, 6.29);
  ctx.fill();
  // distant rooftops / hills
  poly(ctx, [[x, y + h], [x, y + h * 0.8], [x + w * 0.3, y + h * 0.7], [x + w * 0.55, y + h * 0.82],
             [x + w * 0.8, y + h * 0.72], [x + w, y + h * 0.84], [x + w, y + h]], 'rgba(10,10,34,0.45)');
  const ink = '#14102e';
  const acc = pal.glow;
  const u = w / 100; // unit: art is composed on a 100-wide stage
  const P = (pts, color = ink) => poly(ctx, pts.map(([px, py]) => [x + px * u, y + py * (h / 100)]), color);
  const E = (ex, ey, rx, ry, color = ink, rot = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x + ex * u, y + ey * (h / 100), rx * u, ry * (h / 100), rot, 0, 6.29);
    ctx.fill();
  };
  switch (card.art) {
    case 'fox':
      P([[22, 78], [34, 52], [58, 46], [80, 58], [88, 40], [94, 66], [76, 82], [40, 86]], '#d95d16');
      P([[58, 46], [50, 24], [66, 38], [78, 22], [80, 58]], '#e8731e');
      P([[88, 40], [98, 30], [94, 66]], '#fff3d0');
      P([[34, 52], [22, 78], [40, 86], [44, 62]], '#fff3d0');
      E(66, 44, 3, 3, '#2b1408');
      break;
    case 'crane':
      P([[18, 62], [48, 44], [82, 30], [62, 52], [86, 58], [50, 64], [30, 76]], '#f4ead2');
      P([[48, 44], [30, 18], [58, 34]], '#e8731e');
      P([[82, 30], [96, 36], [80, 42]], '#ffb03c');
      E(80, 33, 2.6, 2.6, '#c22e2e');
      break;
    case 'tiger':
      E(50, 56, 30, 27);
      P([[26, 38], [20, 16], [40, 30]]); P([[74, 38], [80, 16], [60, 30]]);
      for (const sx of [38, 50, 62]) P([[sx - 3, 30], [sx + 3, 30], [sx, 46]], acc);
      E(39, 54, 4, 4, acc); E(61, 54, 4, 4, acc);
      P([[44, 68], [56, 68], [50, 76]], acc);
      break;
    case 'drake':
      P([[16, 70], [38, 44], [30, 20], [52, 36], [74, 18], [72, 44], [90, 56], [64, 70], [40, 82]]);
      P([[74, 18], [88, 10], [84, 30]], acc);
      E(70, 34, 3.4, 3.4, acc);
      P([[38, 44], [14, 34], [30, 56]], 'rgba(20,16,46,0.75)');
      break;
    case 'sprite':
      E(50, 52, 17, 24);
      P([[50, 16], [64, 44], [36, 44]], acc);
      E(43, 50, 3.4, 4.6, acc); E(57, 50, 3.4, 4.6, acc);
      P([[30, 84], [50, 70], [70, 84], [58, 92], [42, 92]], 'rgba(20,16,46,0.8)');
      break;
    case 'moth':
      E(30, 44, 24, 15, '#5a74d6', -0.5); E(70, 44, 24, 15, '#5a74d6', 0.5);
      E(34, 68, 18, 11, '#3d55b8', 0.4); E(66, 68, 18, 11, '#3d55b8', -0.4);
      E(50, 56, 7, 24, '#e8ddc0');
      E(30, 42, 5.5, 5.5, acc); E(70, 42, 5.5, 5.5, acc);
      E(24, 52, 3, 3, '#ffd3e4'); E(76, 52, 3, 3, '#ffd3e4');
      break;
    case 'owl':
      E(50, 56, 26, 30);
      P([[28, 34], [24, 14], [44, 28]]); P([[72, 34], [76, 14], [56, 28]]);
      E(40, 50, 9, 9, acc); E(60, 50, 9, 9, acc);
      E(40, 50, 4, 4); E(60, 50, 4, 4);
      P([[45, 62], [55, 62], [50, 70]], '#ffb03c');
      break;
    case 'lantern':
      E(50, 54, 24, 30, acc);
      for (const lx of [38, 50, 62]) {
        ctx.strokeStyle = 'rgba(122,60,10,0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x + lx * u, y + 54 * (h / 100), 7 * u, 29 * (h / 100), 0, 0, 6.29);
        ctx.stroke();
      }
      P([[38, 22], [62, 22], [58, 14], [42, 14]]);
      P([[42, 86], [58, 86], [54, 96], [46, 96]]);
      E(50, 54, 6, 9, '#fff8e0');
      break;
    case 'bell':
      P([[34, 78], [38, 40], [50, 24], [62, 40], [66, 78]], '#c9973f');
      P([[44, 34], [50, 24], [54, 34], [52, 78], [46, 78]], '#e8b95a');
      P([[28, 78], [72, 78], [76, 88], [24, 88]], '#8a6420');
      E(50, 92, 6, 5, acc);
      E(50, 18, 5, 5, '#8a6420');
      drawSuitGlyph(ctx, 'MOON', cx, y + h * 0.56, w * 0.13, '#1d2a6b');
      break;
    case 'aegis':
      P([[50, 12], [80, 24], [78, 58], [50, 90], [22, 58], [20, 24]]);
      P([[50, 22], [70, 31], [69, 55], [50, 79], [31, 55], [30, 31]], 'rgba(255,243,208,0.9)');
      drawSuitGlyph(ctx, 'MOON', cx, cy, w * 0.17, pal.mid);
      break;
    case 'peony':
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        E(50 + Math.cos(a) * 20, 50 + Math.sin(a) * 20, 15, 15, i % 2 ? '#f7a8c4' : '#ffd3e4');
      }
      E(50, 50, 13, 13, '#fff3a6');
      P([[50, 72], [44, 96], [56, 96]]);
      P([[48, 84], [28, 76], [40, 92]], '#1d6b3a');
      break;
    case 'seed':
      E(50, 62, 20, 26, '#8a5a2b');
      P([[50, 40], [50, 20], [58, 20], [56, 40]], '#1d6b3a');
      E(38, 26, 13, 7, '#2e8b57', -0.5); E(63, 22, 13, 7, '#7fe0a8', 0.5);
      E(43, 56, 4, 6, acc);
      break;
    case 'turtle':
      E(48, 60, 34, 24);
      E(84, 52, 10, 9);
      for (const [tx, ty] of [[36, 48], [54, 44], [64, 60], [42, 68]]) E(tx, ty, 9, 7, 'rgba(255,227,241,0.35)');
      P([[30, 40], [22, 22], [40, 34]], '#1d6b3a'); P([[58, 36], [56, 16], [70, 32]], '#1d6b3a');
      E(87, 49, 2.6, 2.6, acc);
      break;
    case 'serpent':
      P([[20, 84], [34, 58], [58, 62], [44, 40], [66, 30], [86, 40], [70, 52], [56, 46], [70, 66], [52, 84]], '#1d7a44');
      E(78, 38, 11, 9, '#2e9b57');
      P([[88, 36], [98, 32], [90, 44]], '#f7a8c4');
      E(80, 35, 2.8, 2.8, acc);
      for (const [fx, fy] of [[40, 58], [56, 54], [48, 72]]) E(fx, fy, 5, 5, '#ffd3e4');
      break;
    case 'kite':
      P([[50, 10], [78, 42], [50, 78], [22, 42]]);
      P([[50, 10], [78, 42], [50, 42]], acc);
      P([[50, 78], [42, 96], [58, 96]], '#c22e2e');
      E(50, 42, 5, 5);
      break;
    case 'dancer':
      E(50, 26, 9, 10);
      P([[50, 36], [30, 66], [18, 90], [50, 78], [82, 90], [70, 66]]);
      P([[30, 66], [8, 50], [26, 44]], acc); P([[70, 66], [92, 50], [74, 44]], acc);
      E(50, 14, 6, 5, acc);
      break;
    case 'drum':
      E(50, 52, 34, 30, '#a83226');
      E(50, 30, 34, 10, '#fff3d0');
      for (let i = 0; i < 6; i += 1) E(24 + i * 10.4, 30, 2.4, 2.4, '#7a1e12');
      drawSuitGlyph(ctx, 'STORM', cx, y + h * 0.56, w * 0.16, '#fff3a6');
      P([[16, 84], [84, 84], [78, 94], [22, 94]]);
      break;
    case 'charm':
      P([[36, 14], [64, 14], [64, 88], [50, 76], [36, 88]], '#fff3d0');
      drawSuitGlyph(ctx, 'STORM', cx, y + h * 0.34, w * 0.15, pal.mid);
      P([[42, 56], [58, 56], [58, 62], [42, 62]], '#c22e2e');
      P([[45, 66], [55, 66], [55, 71], [45, 71]], '#c22e2e');
      break;
    case 'carp':
      P([[16, 56], [38, 38], [66, 40], [84, 56], [66, 72], [38, 74]], '#e8731e');
      P([[16, 56], [4, 40], [8, 72]], '#c94a1e');
      P([[44, 40], [56, 26], [62, 42]], '#ffb03c');
      P([[46, 72], [54, 86], [62, 70]], '#ffb03c');
      E(74, 52, 3.4, 3.4, '#2b1408');
      for (const [sx, sy] of [[40, 52], [52, 60], [40, 64], [58, 48]]) E(sx, sy, 5, 4, 'rgba(255,243,208,0.65)');
      E(88, 36, 3, 3, 'rgba(219,233,255,0.9)'); E(93, 28, 2.2, 2.2, 'rgba(219,233,255,0.8)');
      break;
    default:
      E(50, 52, 24, 24);
  }
}

// --- one card face ------------------------------------------------------------
function statChip(ctx, x, y, label, value, color) {
  ctx.fillStyle = 'rgba(8,8,28,0.72)';
  rr(ctx, x, y, 52, 22, 6);
  ctx.fill();
  text(ctx, `${label} ${value}`, x + 26, y + 11.5, `800 13px ${SANS}`, color, 'center');
}

export function drawCard(ctx, card, x, y, w, h, opts = {}) {
  const pal = SUITS[card.suit];
  const scale = w / 132;
  ctx.save();
  if (opts.angle) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(opts.angle);
    ctx.translate(-w / 2, -h / 2);
    x = 0; y = 0;
  }
  // drop shadow + ornamental frame
  ctx.fillStyle = 'rgba(2,3,14,0.55)';
  rr(ctx, x + 4, y + 7, w, h, 12 * scale);
  ctx.fill();
  const frame = ctx.createLinearGradient(x, y, x, y + h);
  frame.addColorStop(0, pal.bright);
  frame.addColorStop(0.5, pal.mid);
  frame.addColorStop(1, pal.deep);
  ctx.fillStyle = frame;
  rr(ctx, x, y, w, h, 12 * scale);
  ctx.fill();
  ctx.strokeStyle = opts.selected ? '#ffe9a8' : 'rgba(255,233,168,0.65)';
  ctx.lineWidth = opts.selected ? 3.5 : 1.6;
  rr(ctx, x + 1.5, y + 1.5, w - 3, h - 3, 11 * scale);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(10,8,30,0.5)';
  ctx.lineWidth = 1;
  rr(ctx, x + 5 * scale, y + 5 * scale, w - 10 * scale, h - 10 * scale, 9 * scale);
  ctx.stroke();

  // name band
  ctx.fillStyle = 'rgba(8,8,28,0.78)';
  rr(ctx, x + 7 * scale, y + 7 * scale, w - 14 * scale, 24 * scale, 6 * scale);
  ctx.fill();
  // shrink the name until it fits between the cost orb and the suit medallion
  let nameSize = 15 * scale;
  ctx.font = `700 ${nameSize}px ${SERIF}`;
  while (ctx.measureText(card.name).width > w - 62 * scale && nameSize > 8.5 * scale) {
    nameSize -= 0.5 * scale;
    ctx.font = `700 ${nameSize}px ${SERIF}`;
  }
  text(ctx, card.name, x + w / 2, y + 19.5 * scale, `700 ${nameSize}px ${SERIF}`, pal.ink, 'center');

  // illustration window
  const ax = x + 8 * scale;
  const ay = y + 35 * scale;
  const aw = w - 16 * scale;
  const ah = h * 0.4;
  ctx.save();
  rr(ctx, ax, ay, aw, ah, 7 * scale);
  ctx.clip();
  drawArt(ctx, card, ax, ay, aw, ah);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,233,168,0.8)';
  ctx.lineWidth = 1.4;
  rr(ctx, ax, ay, aw, ah, 7 * scale);
  ctx.stroke();

  // cost orb (top-left) and suit medallion (top-right)
  const orb = ctx.createRadialGradient(x + 13 * scale, y + 13 * scale, 2, x + 16 * scale, y + 16 * scale, 17 * scale);
  orb.addColorStop(0, '#fff6cf');
  orb.addColorStop(0.55, '#ffb03c');
  orb.addColorStop(1, '#b45a08');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(x + 16 * scale, y + 16 * scale, 15 * scale, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#7a3c05';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, String(card.cost), x + 16 * scale, y + 17 * scale, `900 ${19 * scale}px ${SANS}`, '#4a2403', 'center');
  ctx.fillStyle = 'rgba(8,8,28,0.85)';
  ctx.beginPath();
  ctx.arc(x + w - 16 * scale, y + 16 * scale, 14 * scale, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = pal.bright;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  drawSuitGlyph(ctx, card.suit, x + w - 16 * scale, y + 16 * scale, 9.5 * scale, pal.bright);

  // suit line + rules text on parchment
  const ty = ay + ah + 6 * scale;
  ctx.fillStyle = '#f7ead0';
  rr(ctx, x + 7 * scale, ty, w - 14 * scale, h - (ty - y) - 7 * scale, 6 * scale);
  ctx.fill();
  text(ctx, `${pal.label} · COST ${card.cost}`, x + w / 2, ty + 10 * scale, `800 ${10.5 * scale}px ${SANS}`, pal.deep, 'center');
  ctx.font = `600 ${11.5 * scale}px ${SANS}`;
  const lines = wrap(ctx, card.text, w - 22 * scale).slice(0, 3);
  lines.forEach((line, i) => {
    text(ctx, line, x + w / 2, ty + (26 + i * 14.5) * scale, `600 ${11.5 * scale}px ${SANS}`, '#33241a', 'center');
  });

  // headline stat chips ride the illustration's bottom corners, clear of the text
  const chips = [];
  if (card.atk) chips.push(['ATK', card.atk, '#ffb03c']);
  if (card.shield) chips.push(['SHD', card.shield, '#8fb7ff']);
  if (card.heal) chips.push(['HEAL', card.heal, '#7fe0a8']);
  if (card.draw) chips.push(['DRAW', card.draw, '#dbe9ff']);
  if (card.oil) chips.push(['OIL', `+${card.oil}`, '#ffd27a']);
  chips.slice(0, 2).forEach(([label, value, color], i) => {
    ctx.save();
    const chipX = i === 0 ? ax + 4 * scale : ax + aw - 56 * scale;
    ctx.translate(chipX, ay + ah - 26 * scale);
    ctx.scale(scale, scale);
    statChip(ctx, 0, 0, label, value, color);
    ctx.restore();
  });
  // rarity gems along the parchment's bottom edge
  for (let i = 0; i < card.rarity; i += 1) {
    const gx = x + w / 2 + (i - (card.rarity - 1) / 2) * 13 * scale;
    const gy = y + h - 13 * scale;
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(gx, gy - 5 * scale);
    ctx.lineTo(gx + 4.5 * scale, gy);
    ctx.lineTo(gx, gy + 5 * scale);
    ctx.lineTo(gx - 4.5 * scale, gy);
    ctx.closePath();
    ctx.fill();
  }
  if (opts.dim) {
    ctx.fillStyle = 'rgba(6,8,26,0.52)';
    rr(ctx, x, y, w, h, 12 * scale);
    ctx.fill();
  }
  if (opts.glow) {
    ctx.strokeStyle = 'rgba(255,217,77,0.9)';
    ctx.lineWidth = 3;
    rr(ctx, x - 3, y - 3, w + 6, h + 6, 14 * scale);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawCardBack(ctx, x, y, w, h, angle = 0) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = 'rgba(2,3,14,0.55)';
  rr(ctx, 3, 6, w, h, 10);
  ctx.fill();
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#2a1b5e');
  g.addColorStop(0.5, '#4a2a8f');
  g.addColorStop(1, '#1d2a6b');
  ctx.fillStyle = g;
  rr(ctx, 0, 0, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.85)';
  ctx.lineWidth = 1.8;
  rr(ctx, 4, 4, w - 8, h - 8, 8);
  ctx.stroke();
  // paper lantern medallion with radiating ribs
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.27, h * 0.3, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = 'rgba(122,60,10,0.6)';
  ctx.lineWidth = 1.4;
  for (const f of [-0.16, 0, 0.16]) {
    ctx.beginPath();
    ctx.ellipse(cx + f * w, cy, w * 0.1, h * 0.29, 0, 0, 6.29);
    ctx.stroke();
  }
  ctx.fillStyle = '#7a1e12';
  ctx.fillRect(cx - w * 0.13, cy - h * 0.36, w * 0.26, h * 0.06);
  ctx.fillRect(cx - w * 0.13, cy + h * 0.3, w * 0.26, h * 0.06);
  ctx.restore();
}

// --- keeper portraits ---------------------------------------------------------
function drawPortrait(ctx, who, x, y, r, hurtFlash = 0) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 6.29);
  ctx.clip();
  const bg = ctx.createLinearGradient(x, y - r, x, y + r);
  if (who === 'rival') { bg.addColorStop(0, '#3d1d5e'); bg.addColorStop(1, '#160d33'); }
  else { bg.addColorStop(0, '#7a3c10'); bg.addColorStop(1, '#2b1408'); }
  ctx.fillStyle = bg;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  // shoulders / collar
  ctx.fillStyle = who === 'rival' ? '#5e2a8f' : '#a85a1e';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 1.05, r * 0.85, r * 0.62, 0, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.3, y + r * 0.52);
  ctx.lineTo(x + r * 0.3, y + r * 0.52);
  ctx.lineTo(x, y + r * 0.95);
  ctx.closePath();
  ctx.fill();
  // face
  ctx.fillStyle = who === 'rival' ? '#f2c9a8' : '#e8b088';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.02, r * 0.42, r * 0.5, 0, 0, 6.29);
  ctx.fill();
  if (who === 'rival') {
    // silver-streaked hair swept into a bun, gold earrings, sharp brows
    ctx.fillStyle = '#2b2140';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.42, r * 0.5, r * 0.34, 0, Math.PI, 6.29);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.34, y - r * 0.72, r * 0.24, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#cfd6ff';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.2, y - r * 0.5, r * 0.1, r * 0.26, 0.5, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.arc(x - r * 0.46, y + r * 0.28, r * 0.07, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.46, y + r * 0.28, r * 0.07, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#241a33';
    ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.beginPath(); ctx.moveTo(x - r * 0.28, y - r * 0.14); ctx.lineTo(x - r * 0.06, y - r * 0.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + r * 0.28, y - r * 0.14); ctx.lineTo(x + r * 0.06, y - r * 0.2); ctx.stroke();
    ctx.fillStyle = '#b03060';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.34, r * 0.13, r * 0.06, 0, 0, 6.29);
    ctx.fill();
  } else {
    // hooded keeper with a brass circlet and a determined grin
    ctx.fillStyle = '#5e3410';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.3, r * 0.58, r * 0.5, 0, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.fillRect(x - r * 0.58, y - r * 0.32, r * 0.2, r * 0.85);
    ctx.fillRect(x + r * 0.38, y - r * 0.32, r * 0.2, r * 0.85);
    ctx.strokeStyle = '#ffd94d';
    ctx.lineWidth = Math.max(2.5, r * 0.09);
    ctx.beginPath();
    ctx.arc(x, y - r * 0.08, r * 0.44, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath(); ctx.arc(x, y - r * 0.52, r * 0.09, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#5e3410';
    ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.beginPath();
    ctx.arc(x, y + r * 0.22, r * 0.18, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }
  // eyes (shared)
  ctx.fillStyle = '#1c1428';
  ctx.beginPath(); ctx.ellipse(x - r * 0.17, y - r * 0.02, r * 0.055, r * 0.085, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + r * 0.17, y - r * 0.02, r * 0.055, r * 0.085, 0, 0, 6.29); ctx.fill();
  if (hurtFlash > 0) {
    ctx.fillStyle = `rgba(255,60,40,${Math.min(0.55, hurtFlash)})`;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
  ctx.strokeStyle = '#ffd94d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 6.29);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(122,60,10,0.9)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y, r + 4, 0, 6.29);
  ctx.stroke();
}

// --- backdrop: sky, moon, stalls, strings of lanterns, the table --------------
function drawBackdrop(ctx, time) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0d1233');
  sky.addColorStop(0.45, '#1d2158');
  sky.addColorStop(0.78, '#3a2a63');
  sky.addColorStop(1, '#241a45');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  for (const s of STARS) {
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(time * 0.9 + s.p));
    ctx.fillStyle = `rgba(255,246,220,${0.75 * tw})`;
    ctx.fillRect(s.x, s.y, s.s, s.s);
  }
  // full moon with a soft halo, upper right
  const moon = ctx.createRadialGradient(1148, 86, 8, 1148, 86, 130);
  moon.addColorStop(0, 'rgba(255,246,214,0.9)');
  moon.addColorStop(0.35, 'rgba(255,240,200,0.28)');
  moon.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = moon;
  ctx.fillRect(1000, 0, 280, 240);
  ctx.fillStyle = '#fdf3d0';
  ctx.beginPath(); ctx.arc(1148, 86, 40, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(214,196,150,0.5)';
  for (const [mx, my, mr] of [[1134, 72, 8], [1162, 96, 6], [1146, 104, 5]]) {
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, 6.29); ctx.fill();
  }
  // market stall silhouettes with striped awnings and warm windows
  const stalls = [[-30, 470, 230], [1010, 470, 300], [150, 512, 170], [880, 512, 180]];
  for (const [sx, sy, sw] of stalls) {
    ctx.fillStyle = '#150f30';
    ctx.fillRect(sx, sy, sw, H - sy);
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i % 2 ? '#5e2a4a' : '#7a3c2a';
      ctx.beginPath();
      ctx.moveTo(sx + (sw / 6) * i, sy);
      ctx.lineTo(sx + (sw / 6) * (i + 1), sy);
      ctx.lineTo(sx + (sw / 6) * (i + 1) - 8, sy - 26);
      ctx.lineTo(sx + (sw / 6) * i + 8, sy - 26);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,176,60,0.85)';
    for (let i = 0; i < 3; i += 1) ctx.fillRect(sx + 22 + i * (sw / 3), sy + 34, 30, 40);
  }
  // strings of paper lanterns swaying over the duel
  for (const row of STRING_LANTERNS) {
    ctx.strokeStyle = 'rgba(10,8,30,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    row.forEach((l, i) => (i === 0 ? ctx.moveTo(l.x, l.y - l.s) : ctx.lineTo(l.x, l.y - l.s)));
    ctx.stroke();
    for (const l of row) {
      const sway = Math.sin(time * 1.3 + l.x * 0.02) * 3;
      const colors = ['#ff9a3c', '#ff6b8a', '#ffd94d', '#8fb7ff', '#7fe0a8'];
      const c = colors[Math.floor(l.hue * colors.length) % colors.length];
      const glow = ctx.createRadialGradient(l.x + sway, l.y, 1, l.x + sway, l.y, l.s * 2.6);
      glow.addColorStop(0, 'rgba(255,210,122,0.5)');
      glow.addColorStop(1, 'rgba(255,210,122,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(l.x + sway - l.s * 2.6, l.y - l.s * 2.6, l.s * 5.2, l.s * 5.2);
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(l.x + sway, l.y, l.s * 0.78, l.s, 0, 0, 6.29);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,40,8,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(l.x + sway, l.y, l.s * 0.4, l.s * 0.96, 0, 0, 6.29);
      ctx.stroke();
    }
  }
  // the great wooden duel table: planked ellipse with a woven centre mat
  ctx.fillStyle = 'rgba(4,4,18,0.6)';
  ctx.beginPath(); ctx.ellipse(618, 392, 512, 196, 0, 0, 6.29); ctx.fill();
  const wood = ctx.createRadialGradient(618, 330, 60, 618, 384, 540);
  wood.addColorStop(0, '#8a5a30');
  wood.addColorStop(0.6, '#6b4020');
  wood.addColorStop(1, '#40250f');
  ctx.fillStyle = wood;
  ctx.beginPath(); ctx.ellipse(618, 384, 505, 190, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(46,26,10,0.65)';
  ctx.lineWidth = 2;
  for (let i = -4; i <= 4; i += 1) {
    ctx.beginPath();
    ctx.ellipse(618, 384, 505 - Math.abs(i) * 6, 190, 0, 0, 6.29);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(618, 384, 505, 190, 0, 0, 6.29); ctx.clip();
    ctx.beginPath();
    ctx.moveTo(120, 384 + i * 40);
    ctx.bezierCurveTo(420, 374 + i * 40, 820, 394 + i * 40, 1116, 384 + i * 40);
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = '#c9973f';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(618, 384, 505, 190, 0, 0, 6.29); ctx.stroke();
  // woven mat
  ctx.fillStyle = 'rgba(94,42,74,0.85)';
  ctx.beginPath(); ctx.ellipse(618, 384, 330, 122, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.75)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(618, 384, 330, 122, 0, 0, 6.29); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,217,77,0.3)';
  ctx.beginPath(); ctx.ellipse(618, 384, 292, 104, 0, 0, 6.29); ctx.stroke();
  // four suit medallions set into the mat
  const suits = ['EMBER', 'MOON', 'BLOOM', 'STORM'];
  suits.forEach((suit, i) => {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const mx = 618 + Math.cos(a) * 268;
    const my = 384 + Math.sin(a) * 92;
    ctx.fillStyle = 'rgba(10,8,30,0.65)';
    ctx.beginPath(); ctx.arc(mx, my, 21, 0, 6.29); ctx.fill();
    ctx.strokeStyle = SUITS[suit].bright;
    ctx.lineWidth = 2;
    ctx.stroke();
    drawSuitGlyph(ctx, suit, mx, my, 12, SUITS[suit].bright);
  });
}

// --- keeper HUD: portrait, flame bar, shield/burn chips, oil pips -------------
function drawKeeperHud(ctx, state, side, x, y, view) {
  const keeper = state[side];
  const isRival = side === 'rival';
  // the player's HUD is compact so the fanned hand never covers it
  const pr = isRival ? 36 : 31;
  const tx = x + (isRival ? 88 : 74);
  drawPortrait(ctx, side, x + pr + 2, y + 38, pr, view.hurt[side]);
  text(ctx, keeper.name, tx, y + 14, `700 21px ${SERIF}`, '#fff3df', 'left', 1.5);
  text(ctx, keeper.title, tx, y + 36, `600 12.5px ${SANS}`, 'rgba(219,233,255,0.85)');
  // flame bar
  const bx = tx;
  const by = y + 48;
  const bw = isRival ? 252 : 202;
  ctx.fillStyle = 'rgba(6,8,26,0.78)';
  rr(ctx, bx - 3, by - 3, bw + 6, 26, 8);
  ctx.fill();
  const frac = Math.max(0, keeper.flame / MAX_FLAME);
  const bar = ctx.createLinearGradient(bx, by, bx + bw, by);
  bar.addColorStop(0, '#ff5a2a');
  bar.addColorStop(0.55, '#ff9a3c');
  bar.addColorStop(1, '#ffd94d');
  ctx.fillStyle = bar;
  if (frac > 0) {
    rr(ctx, bx, by, Math.max(14, bw * frac), 20, 6);
    ctx.fill();
  }
  drawSuitGlyph(ctx, 'EMBER', bx + 14, by + 10, 8, '#fff3df');
  text(ctx, `${Math.max(0, keeper.flame)} / ${MAX_FLAME} FLAME`, bx + bw / 2 + 8, by + 10.5,
    `900 14px ${SANS}`, '#fff8e6', 'center', 1.6);
  // shield + burn chips
  let chipX = bx;
  if (keeper.shield > 0) {
    ctx.fillStyle = 'rgba(29,42,107,0.92)';
    rr(ctx, chipX, by + 28, 104, 24, 7);
    ctx.fill();
    ctx.strokeStyle = '#8fb7ff';
    ctx.lineWidth = 1.4;
    rr(ctx, chipX, by + 28, 104, 24, 7);
    ctx.stroke();
    text(ctx, `SHIELD ${keeper.shield}`, chipX + 52, by + 40.5, `800 13px ${SANS}`, '#dbe9ff', 'center');
    chipX += 112;
  }
  if (keeper.burnTurns > 0 && keeper.burn > 0) {
    ctx.fillStyle = 'rgba(122,30,18,0.92)';
    rr(ctx, chipX, by + 28, 118, 24, 7);
    ctx.fill();
    ctx.strokeStyle = '#ff9a3c';
    ctx.lineWidth = 1.4;
    rr(ctx, chipX, by + 28, 118, 24, 7);
    ctx.stroke();
    text(ctx, `BURN ${keeper.burn} x${keeper.burnTurns}`, chipX + 59, by + 40.5, `800 13px ${SANS}`, '#ffd27a', 'center');
  }
  // oil pips: filled = oil in hand, hollow = spent, cap grows each round
  const oy = by + (keeper.shield > 0 || keeper.burnTurns > 0 ? 66 : 40);
  text(ctx, 'OIL', bx, oy + 1, `800 12px ${SANS}`, '#ffd27a');
  for (let i = 0; i < keeper.oilMax; i += 1) {
    const px = bx + 36 + i * 25;
    const filled = i < keeper.oil;
    const drop = ctx.createRadialGradient(px - 3, oy - 4, 1, px, oy, 12);
    if (filled) {
      drop.addColorStop(0, '#fff6cf');
      drop.addColorStop(0.55, '#ffb03c');
      drop.addColorStop(1, '#b45a08');
    } else {
      drop.addColorStop(0, 'rgba(70,74,110,0.9)');
      drop.addColorStop(1, 'rgba(34,38,70,0.9)');
    }
    ctx.fillStyle = drop;
    ctx.beginPath();
    ctx.moveTo(px, oy - 11);
    ctx.bezierCurveTo(px + 8, oy - 1, px + 7, oy + 9, px, oy + 10);
    ctx.bezierCurveTo(px - 7, oy + 9, px - 8, oy - 1, px, oy - 11);
    ctx.fill();
  }
  text(ctx, `${keeper.oil}/${keeper.oilMax}`, bx + 42 + keeper.oilMax * 25, oy + 1, `800 13px ${SANS}`, '#ffd27a');
  if (isRival && state.turn === 'rival') {
    text(ctx, 'thinking...', tx, y - 12, `italic 600 13px ${SERIF}`, '#ffd27a');
  }
}

function drawDeckPile(ctx, x, y, count, label) {
  drawCardBack(ctx, x, y, 54, 76, -0.06);
  ctx.fillStyle = 'rgba(6,8,26,0.85)';
  rr(ctx, x - 4, y + 72, 62, 20, 6);
  ctx.fill();
  text(ctx, `${label} ${count}`, x + 27, y + 82.5, `800 11.5px ${SANS}`, '#ffe9a8', 'center');
}

function drawLog(ctx, state) {
  const x = 986;
  const y = 196;
  const w = 268;
  const h = 252;
  ctx.fillStyle = 'rgba(10,10,34,0.72)';
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.5)';
  ctx.lineWidth = 1.6;
  rr(ctx, x, y, w, h, 12);
  ctx.stroke();
  text(ctx, 'MARKET WHISPERS', x + w / 2, y + 20, `800 13px ${SANS}`, '#ffd94d', 'center');
  ctx.strokeStyle = 'rgba(255,217,77,0.35)';
  ctx.beginPath(); ctx.moveTo(x + 16, y + 34); ctx.lineTo(x + w - 16, y + 34); ctx.stroke();
  ctx.font = `600 12.5px ${SANS}`;
  const lines = [];
  for (const entry of state.log.slice(-6)) lines.push(...wrap(ctx, entry, w - 28));
  const shown = lines.slice(-8);
  shown.forEach((line, i) => {
    const alpha = 0.45 + 0.55 * ((i + 1) / shown.length);
    text(ctx, line, x + 14, y + 52 + i * 17.5, `600 12.5px ${SANS}`, `rgba(238,244,255,${alpha})`);
  });
  // chain tracker: suits already played this turn, so the next flare is plannable
  const ty = y + h - 52;
  ctx.strokeStyle = 'rgba(255,217,77,0.35)';
  ctx.beginPath(); ctx.moveTo(x + 16, ty - 14); ctx.lineTo(x + w - 16, ty - 14); ctx.stroke();
  text(ctx, 'CHAIN THIS TURN', x + w / 2, ty, `800 11.5px ${SANS}`, '#ffd94d', 'center');
  ['EMBER', 'MOON', 'BLOOM', 'STORM'].forEach((suit, i) => {
    const sx = x + 42 + i * 62;
    const active = state.turn === 'rival' ? state.rival : state.player;
    const count = active.suitCount[suit] || 0;
    ctx.fillStyle = count >= 2 ? 'rgba(122,30,18,0.95)' : 'rgba(10,10,34,0.85)';
    ctx.beginPath(); ctx.arc(sx, ty + 26, 17, 0, 6.29); ctx.fill();
    ctx.strokeStyle = SUITS[suit].bright;
    ctx.lineWidth = count >= 1 ? 2.6 : 1.4;
    ctx.stroke();
    drawSuitGlyph(ctx, suit, sx, ty + 26, 10, SUITS[suit].bright);
    if (count > 0) text(ctx, `x${count}`, sx + 16, ty + 12, `900 13px ${SANS}`, '#ffe9a8', 'center', 1.2);
  });
}

function drawButton(ctx, rect, label, sub, enabled, hot) {
  const g = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  if (enabled) {
    g.addColorStop(0, hot ? '#ffc95e' : '#ffab2e');
    g.addColorStop(1, hot ? '#e07f10' : '#c96a08');
  } else {
    g.addColorStop(0, '#4a4e6e');
    g.addColorStop(1, '#2e3252');
  }
  ctx.fillStyle = 'rgba(2,3,14,0.55)';
  rr(ctx, rect.x + 3, rect.y + 5, rect.w, rect.h, 12);
  ctx.fill();
  ctx.fillStyle = g;
  rr(ctx, rect.x, rect.y, rect.w, rect.h, 12);
  ctx.fill();
  ctx.strokeStyle = enabled ? '#ffe9a8' : 'rgba(219,233,255,0.4)';
  ctx.lineWidth = 2;
  rr(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, 11);
  ctx.stroke();
  text(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2 - (sub ? 9 : 0),
    `900 ${sub ? 19 : 21}px ${SANS}`, enabled ? '#3a1e04' : '#aab4d8', 'center');
  if (sub) text(ctx, sub, rect.x + rect.w / 2, rect.y + rect.h / 2 + 14, `700 12px ${SANS}`,
    enabled ? '#5e3410' : '#7e88b0', 'center');
}

// --- the duel table -------------------------------------------------------------
export function drawDuel(ctx, state, view) {
  ui.cards = [];
  ui.endTurn = null;
  ctx.save();
  if (view.shake > 0) {
    ctx.translate((view.rng() - 0.5) * view.shake, (view.rng() - 0.5) * view.shake);
  }
  drawBackdrop(ctx, view.time);

  // title ribbon + round
  ctx.fillStyle = 'rgba(10,10,34,0.66)';
  rr(ctx, 452, 12, 376, 44, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.55)';
  ctx.lineWidth = 1.6;
  rr(ctx, 452, 12, 376, 44, 12);
  ctx.stroke();
  text(ctx, 'LANTERNFALL', 640, 28, `700 24px ${SERIF}`, '#ffe9a8', 'center', 1.5);
  text(ctx, `Duel of the Night Market · Round ${state.round}`, 640, 47, `600 12px ${SANS}`, '#dbe9ff', 'center');

  drawKeeperHud(ctx, state, 'rival', 24, 22, view);
  drawKeeperHud(ctx, state, 'player', 20, 578, view);

  // rival's hand: fanned card backs across the top of the table
  const rivalHand = state.rival.hand.length;
  const fanW = Math.min(430, rivalHand * 62);
  for (let i = 0; i < rivalHand; i += 1) {
    const t = rivalHand === 1 ? 0.5 : i / (rivalHand - 1);
    const x = 640 - fanW / 2 + t * fanW - 31;
    const y = 74 + Math.abs(t - 0.5) * 26;
    drawCardBack(ctx, x, y, 62, 88, (t - 0.5) * 0.34);
  }
  if (rivalHand > 0) {
    text(ctx, `Madame Vesper holds ${rivalHand}`, 640, 182, `italic 600 13px ${SERIF}`, 'rgba(255,233,168,0.9)', 'center', 1);
  }
  drawDeckPile(ctx, 884, 66, state.rival.deck.length, 'DECK');
  drawDeckPile(ctx, 914, 196, state.player.deck.length, 'DECK');

  // the last card played rests face-up at the heart of the mat
  if (state.lastPlayed) {
    const card = CARD_BY_ID.get(state.lastPlayed.cardId);
    const lift = Math.max(0, 1 - view.sincePlay * 2.2) * 26;
    ctx.save();
    ctx.translate(618, 384 - lift);
    ctx.rotate(state.lastPlayed.by === 'rival' ? 0.05 : -0.05);
    drawCard(ctx, card, -66, -92, 132, 184, {});
    ctx.restore();
    text(ctx, state.lastPlayed.by === 'rival' ? 'Vesper played' : 'You played', 618, 494,
      `italic 600 13px ${SERIF}`, 'rgba(255,243,223,0.92)', 'center', 1);
  } else {
    text(ctx, 'Play a card from your hand.', 618, 372, `italic 600 19px ${SERIF}`, '#ffe9a8', 'center', 1.5);
    text(ctx, 'Chain two cards of one suit in a turn to flare +2.', 618, 400, `600 14px ${SANS}`, '#dbe9ff', 'center', 1);
  }

  // chain banner for whoever is mid-chain
  const chainSide = state.turn === 'rival' ? state.rival : state.player;
  if (chainSide.chain >= 2 && state.turn !== 'over') {
    const pulse = 1 + Math.sin(view.time * 6) * 0.04;
    ctx.save();
    ctx.translate(618, 238);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(122,30,18,0.92)';
    rr(ctx, -128, -21, 256, 42, 12);
    ctx.fill();
    ctx.strokeStyle = '#ffd94d';
    ctx.lineWidth = 2.4;
    rr(ctx, -128, -21, 256, 42, 12);
    ctx.stroke();
    text(ctx, `CHAIN x${chainSide.chain} — FLARE +2`, 0, 1, `900 19px ${SANS}`, '#ffe9a8', 'center');
    ctx.restore();
  }

  drawLog(ctx, state);

  // end-turn button + turn prompt
  const myTurn = state.turn === 'player';
  ui.endTurn = { x: 986, y: 470, w: 268, h: 64 };
  drawButton(ctx, ui.endTurn, myTurn ? 'END TURN' : 'VESPER PLAYS...',
    myTurn ? 'Space / E — she answers next' : 'watch her lantern', myTurn, view.hoverEnd);

  // player's hand, fanned along the bottom; playable cards glow, hovered lifts
  const hand = state.player.hand;
  const cardW = 132;
  const cardH = 184;
  const spread = Math.min(110, hand.length > 1 ? 640 / (hand.length - 1) : 110);
  const totalW = spread * Math.max(0, hand.length - 1) + cardW;
  const startX = 664 - totalW / 2;
  hand.forEach((cardId, i) => {
    const card = CARD_BY_ID.get(cardId);
    const playable = myTurn && card.cost <= state.player.oil;
    const raised = view.hover === i || view.selected === i;
    const x = startX + i * spread;
    const y = 720 - cardH + 6 - (raised ? 42 : 0) - Math.abs(i - (hand.length - 1) / 2) * 3;
    ui.cards.push({ x, y, w: cardW, h: cardH, index: i });
    drawCard(ctx, card, x, y, cardW, cardH, {
      selected: raised, glow: playable && !raised, dim: myTurn && !playable,
      angle: (i - (hand.length - 1) / 2) * 0.022,
    });
    // number-key badge
    ctx.fillStyle = 'rgba(6,8,26,0.88)';
    ctx.beginPath(); ctx.arc(x + cardW - 12, y + cardH - 12, 12, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,77,0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, String(i + 1), x + cardW - 12, y + cardH - 11.5, `900 13px ${SANS}`, '#ffe9a8', 'center');
  });
  if (hand.length === 0 && state.turn !== 'over') {
    text(ctx, 'Your hand is empty — end the turn to draw.', 664, 636, `italic 600 17px ${SERIF}`, '#ffe9a8', 'center', 1.5);
  }
  // turn prompt tucked under the END TURN button, clear of the fanned hand
  const promptLines = myTurn
    ? ['Your move — click a glowing card', '(keys 1-8 · H help · M sound)']
    : ['Madame Vesper is', 'choosing her cards...'];
  ctx.fillStyle = 'rgba(10,10,34,0.82)';
  rr(ctx, 986, 544, 268, 56, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.55)';
  ctx.lineWidth = 1.4;
  rr(ctx, 986, 544, 268, 56, 12);
  ctx.stroke();
  promptLines.forEach((line, i) => {
    text(ctx, line, 1120, 562 + i * 20, `600 14.5px ${SANS}`, '#fff3df', 'center');
  });

  // particles + floating combat numbers
  for (const p of view.particles) {
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, 6.29);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of view.floats) {
    const alpha = Math.max(0, 1 - f.age / 1.5);
    ctx.globalAlpha = alpha;
    text(ctx, f.text, f.x, f.y - f.age * 52, `900 ${f.size || 30}px ${SANS}`, f.color, 'center', 2);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// --- title / help / end screens ---------------------------------------------------
export function drawTitle(ctx, view) {
  drawBackdrop(ctx, view.time);
  ctx.fillStyle = 'rgba(6,8,30,0.45)';
  ctx.fillRect(0, 0, W, H);
  // showcase fan of the four suits behind the title
  const showcase = ['lantern-tiger', 'mirror-owl', 'bloom-serpent', 'thunder-drum'];
  showcase.forEach((id, i) => {
    const x = 640 + (i - 1.5) * 158 - 75;
    drawCard(ctx, CARD_BY_ID.get(id), x, 330 + Math.abs(i - 1.5) * 16, 150, 209,
      { angle: (i - 1.5) * 0.09, glow: i === 1 });
  });
  drawPortrait(ctx, 'player', 196, 196, 56);
  drawPortrait(ctx, 'rival', 1084, 196, 56);
  text(ctx, 'YOU', 196, 274, `800 15px ${SANS}`, '#ffd27a', 'center', 1.5);
  text(ctx, 'MADAME VESPER', 1084, 274, `800 15px ${SANS}`, '#c79bff', 'center', 1.5);
  text(ctx, 'LANTERNFALL', 640, 122, `700 88px ${SERIF}`, '#ffe9a8', 'center', 4);
  text(ctx, '— Duel of the Night Market —', 640, 188, `italic 600 27px ${SERIF}`, '#dbe9ff', 'center', 2);
  text(ctx, 'Two lantern-keepers. Thirty flame each. Snuff out her light before she snuffs yours.',
    640, 232, `600 17.5px ${SANS}`, '#fff3df', 'center', 1.5);
  // suit legend
  const legend = [['EMBER', 'flame & burn'], ['MOON', 'shield & draw'], ['BLOOM', 'heal & oil'], ['STORM', 'tempo & theft']];
  legend.forEach(([suit, label], i) => {
    const x = 640 + (i - 1.5) * 218;
    ctx.fillStyle = 'rgba(10,10,34,0.72)';
    rr(ctx, x - 100, 566, 200, 40, 10);
    ctx.fill();
    ctx.strokeStyle = SUITS[suit].bright;
    ctx.lineWidth = 1.6;
    rr(ctx, x - 100, 566, 200, 40, 10);
    ctx.stroke();
    drawSuitGlyph(ctx, suit, x - 76, 586, 12, SUITS[suit].bright);
    text(ctx, `${suit} — ${label}`, x + 14, 587, `700 14.5px ${SANS}`, SUITS[suit].ink, 'center');
  });
  ui.start = { x: 490, y: 622, w: 300, h: 62 };
  drawButton(ctx, ui.start, 'LIGHT YOUR LANTERN', 'click or press Enter', true, view.hoverStart);
  text(ctx, 'Chain two cards of one suit in a turn to flare +2 damage and healing. Oil grows every round.',
    640, 700, `600 14px ${SANS}`, 'rgba(219,233,255,0.9)', 'center', 1);
}

export function drawHelp(ctx) {
  ctx.fillStyle = 'rgba(5,6,24,0.82)';
  ctx.fillRect(0, 0, W, H);
  const x = 290;
  const y = 96;
  const w = 700;
  const h = 528;
  ctx.fillStyle = '#171233';
  rr(ctx, x, y, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = '#ffd94d';
  ctx.lineWidth = 2.4;
  rr(ctx, x, y, w, h, 18);
  ctx.stroke();
  text(ctx, 'HOW THE DUEL BURNS', 640, y + 44, `700 34px ${SERIF}`, '#ffe9a8', 'center');
  const rows = [
    ['Goal', 'Reduce Madame Vesper to 0 flame before she does the same to you.'],
    ['Oil', 'Cards cost oil (amber orb). It refills each turn; pool grows 3 to 8.'],
    ['Chain', 'Second card of one suit in a turn flares: +2 damage, +2 healing.'],
    ['Shield', 'Moonpaper and thorns absorb damage before your flame takes it.'],
    ['Burn', 'Kindled cards deal burn damage at the start of the victim\'s turns.'],
    ['Storm', 'Gale and thunder steal the rival\'s oil next turn — tempo is a weapon.'],
    ['Controls', 'Click a card or press 1-8. Arrows + Enter also work. Space ends turn.'],
    ['', 'R restarts, M mutes, H closes this help.'],
  ];
  rows.forEach(([head, body], i) => {
    const ry = y + 104 + i * 48;
    if (head) text(ctx, head, x + 150, ry, `800 16px ${SANS}`, '#ffd94d', 'right');
    text(ctx, body, x + 172, ry, `600 16px ${SANS}`, '#eef4ff');
  });
  text(ctx, 'Press H or click anywhere to return to the table.', 640, y + h - 34,
    `italic 600 15px ${SERIF}`, '#dbe9ff', 'center');
}

// One end-of-duel panel; the live game draws it full-screen, the screenshot scene
// draws the victory and defeat panels side by side from this same code.
export function drawEndPanel(ctx, state, won, x, y, w, h, view) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  // backdrop covers the panel without distortion; the panel's own layout below
  // is proportional, so a half-width panel stays round-portraited, never squashed
  const cover = Math.max(w / W, h / H);
  ctx.save();
  ctx.translate((w - W * cover) / 2, (h - H * cover) / 2);
  ctx.scale(cover, cover);
  drawBackdrop(ctx, view.time);
  ctx.restore();
  ctx.fillStyle = won ? 'rgba(64,36,4,0.42)' : 'rgba(8,6,30,0.62)';
  ctx.fillRect(0, 0, w, h);
  const u = Math.min(w / 900, h / 720); // unit scale for type and the lantern
  // the fallen / triumphant lantern at centre stage
  const cx = w / 2;
  const cy = h * 0.45;
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, (won ? 300 : 150) * u);
  glow.addColorStop(0, won ? 'rgba(255,214,120,0.95)' : 'rgba(140,150,200,0.35)');
  glow.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 340 * u, cy - 340 * u, 680 * u, 680 * u);
  ctx.fillStyle = won ? '#ffb03c' : '#3a4066';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 92 * u, 118 * u, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = won ? 'rgba(122,60,10,0.65)' : 'rgba(16,18,40,0.8)';
  ctx.lineWidth = 4 * u;
  for (const f of [-0.5, -0.25, 0, 0.25, 0.5]) {
    ctx.beginPath();
    ctx.ellipse(cx + f * 92 * u, cy, 34 * u, 112 * u, 0, 0, 6.29);
    ctx.stroke();
  }
  ctx.fillStyle = won ? '#7a1e12' : '#23264a';
  ctx.fillRect(cx - 44 * u, cy - 140 * u, 88 * u, 24 * u);
  ctx.fillRect(cx - 44 * u, cy + 116 * u, 88 * u, 24 * u);
  // tassel under the lantern
  ctx.strokeStyle = won ? '#c22e2e' : '#4a4e6e';
  ctx.lineWidth = 5 * u;
  ctx.beginPath();
  ctx.moveTo(cx, cy + 140 * u);
  ctx.lineTo(cx, cy + 176 * u);
  ctx.stroke();
  if (won) drawSuitGlyph(ctx, 'EMBER', cx, cy, 44 * u, '#fff3df');
  else {
    ctx.strokeStyle = 'rgba(200,210,255,0.5)';
    ctx.lineWidth = 5 * u;
    ctx.beginPath();
    ctx.moveTo(cx - 30 * u, cy + 60 * u);
    ctx.bezierCurveTo(cx - 55 * u, cy, cx + 20 * u, cy - 40 * u, cx - 8 * u, cy - 110 * u);
    ctx.stroke();
  }
  drawPortrait(ctx, won ? 'player' : 'rival', w * 0.17, cy, 66 * u);
  drawPortrait(ctx, won ? 'rival' : 'player', w * 0.83, cy, 66 * u, won ? 0.25 : 0);
  text(ctx, won ? 'YOU' : 'MADAME VESPER', w * 0.17, cy + 92 * u, `800 ${15 * u}px ${SANS}`,
    won ? '#ffd27a' : '#c79bff', 'center', 1.5);
  text(ctx, won ? 'MADAME VESPER' : 'YOU', w * 0.83, cy + 92 * u, `800 ${15 * u}px ${SANS}`,
    won ? '#c79bff' : '#ffd27a', 'center', 1.5);
  text(ctx, won ? 'VICTORY' : 'DEFEAT', cx, h * 0.145, `700 ${88 * u}px ${SERIF}`,
    won ? '#ffe9a8' : '#aab4d8', 'center', 4);
  const subtitle = won
    ? 'Madame Vesper\'s lantern falls dark. The East Stall keeps the night!'
    : 'Your lantern falls dark. Madame Vesper bows over the ashes.';
  ctx.font = `italic 600 ${22 * u}px ${SERIF}`;
  wrap(ctx, subtitle, w * 0.9).forEach((line, i) => {
    text(ctx, line, cx, h * 0.225 + i * 30 * u, `italic 600 ${22 * u}px ${SERIF}`, '#fff3df', 'center', 2);
  });
  // duel record
  const stats = [
    ['Rounds', state.round],
    ['Cards played', state.player.cardsPlayed],
    ['Flame dealt', state.player.damageDealt],
    ['Your flame', `${Math.max(0, state.player.flame)} / ${MAX_FLAME}`],
    ['Vesper\'s flame', `${Math.max(0, state.rival.flame)} / ${MAX_FLAME}`],
  ];
  const bw = Math.min(560, w * 0.94);
  const bx = (w - bw) / 2;
  const by = h * 0.74;
  const bh = 108 * u;
  ctx.fillStyle = 'rgba(10,10,34,0.78)';
  rr(ctx, bx, by, bw, bh, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.55)';
  ctx.lineWidth = 1.8;
  rr(ctx, bx, by, bw, bh, 14);
  ctx.stroke();
  stats.forEach(([label, value], i) => {
    const sx = bx + (bw / 5) * (i + 0.5);
    text(ctx, String(value), sx, by + bh * 0.38, `900 ${27 * u}px ${SANS}`, '#ffe9a8', 'center');
    text(ctx, label, sx, by + bh * 0.72, `700 ${12.5 * u}px ${SANS}`, '#dbe9ff', 'center');
  });
  ctx.restore();
  if (w >= W - 4) {
    ui.restart = { x: 490, y: 622, w: 300, h: 62 };
    drawButton(ctx, ui.restart, 'DUEL AGAIN', 'click or press R', true, view.hoverRestart);
  }
}
