// Copies the built game engine and the rider files into public/game.
import { readdirSync, mkdirSync, copyFileSync, statSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), game = join(here, '..', '..', 'game3'), out = join(here, '..', 'public', 'game');
rmSync(out, { recursive: true, force: true });               // everything in here is generated
mkdirSync(join(out, 'chars'), { recursive: true });
copyFileSync(join(game, 'dist', 'game.js'), join(out, 'game.js'));
let n = 0, bytes = 0;
for (const f of readdirSync(join(game, 'assets', 'chars'))) {
  if (!/^[a-z0-9]+\.(vrm|webp)$/.test(f)) continue;
  copyFileSync(join(game, 'assets', 'chars', f), join(out, 'chars', f)); n++; bytes += statSync(join(game, 'assets', 'chars', f)).size;
}
if (!n) throw new Error('no rider files found in game3/assets/chars (run game3/tools/pack-avatars.mjs)');
console.log('game copied: game.js, ' + n + ' rider files (' + (bytes / 1048576).toFixed(1) + ' MB)');
