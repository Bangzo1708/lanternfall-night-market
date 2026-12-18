// LANTERNFALL — Duel of the Night Market (Node 22, standard library only).
//
// The game itself is the static site in game/: an original card duel between two
// lantern-keepers, played offline in a desktop browser with mouse and keyboard —
// title screen, both hands on a market table, readable costs and suits, flame
// totals, victory and defeat screens, procedural art and sound, no network.
//
// This program hands the entry in: it copies game/ and screenshots/ beside this
// file into /output (MAKEFUN_OUTPUT_DIR stands in outside the grader) and writes
// /output/dossier.json with the vendored make.fun library, so the judge's summary
// matches the shipped files byte for byte. It never touches /output itself beyond
// creating the output directory the platform provides.
//
// Local play:  node serve.ts        then open http://localhost:8080
// Local check: mkdir -p /tmp/lanternfall-out
//              MAKEFUN_OUTPUT_DIR=/tmp/lanternfall-out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: at most 4 screenshots of 256 KiB, game/ within 993 entries
// and 48 MiB, paths within 1000 bytes. text_max_bytes shapes the dossier text.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
  const shotBytes = shots.reduce((sum, n) => sum + lstatSync(join(out, 'screenshots', n)).size, 0);
  console.log(`LANTERNFALL handed in: dossier.json ${Buffer.byteLength(dossier)} bytes, `
    + `${shots.length} screenshots (${shots.join(', ')}), ${shotBytes} screenshot bytes total.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; name every obvious one locally so a
  // single run shows all fixes needed. The grader hides run output, so this
  // report is for the maker's own check before submitting.
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  for (const line of obviousRefusals(out)) console.error(`  ${line}`);
  process.exitCode = 1;
}

/** Cheap local checks mirroring the caps: screenshot count/size/type, game size. */
function obviousRefusals(dir: string): string[] {
  const found: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length === 0) found.push('screenshots/ holds no image (first by name is the cover)');
    if (shots.length > 4) found.push(`screenshots/ has ${shots.length} files (max 4): ${shots.join(', ')}`);
    for (const name of shots) {
      const bytes = lstatSync(join(shotsDir, name)).size;
      if (bytes > 262144) found.push(`screenshots/${name} is ${bytes} bytes (max 262144)`);
      if (!/\.(png|jpe?g)$/i.test(name)) found.push(`screenshots/${name} is not a PNG or JPEG name`);
    }
  } else {
    found.push('screenshots/ is missing');
  }
  const gameDir = join(dir, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) {
    found.push('game/index.html is missing (the page a browser opens)');
  }
  let entries = 0;
  let bytes = 0;
  const stack = [gameDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!existsSync(current)) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      entries += 1;
      const path = join(current, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile()) bytes += lstatSync(path).size;
      else found.push(`game/ holds a non-plain file: ${path}`);
    }
  }
  if (entries > 993) found.push(`game/ has ${entries} files and directories (max 993)`);
  if (bytes > 50331648) found.push(`game/ files come to ${bytes} bytes (max 50331648)`);
  return found;
}
