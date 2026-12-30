// Shrinks VRM avatars for the web: every texture is scaled down and stored as WebP, which cuts a 17 MB file to 2-3 MB
// with no visible change at the size a rider is drawn. Needs ffmpeg on the PATH.
//
// Usage: node tools/pack-avatars.mjs <id>=<input.vrm> [<id>=<input.vrm> ...]
//   -> assets/chars/<id>.vrm and assets/chars/<id>.webp (a small portrait: the file's own thumbnail)
// The first one also becomes assets/avatar.js, so the game still runs from a plain file:// page.
//
// The avatars shipped with the game are VRoid Project sample models released under CC0. See CREDITS.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), outDir = path.join(here, '..', 'assets', 'chars');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kzav-'));
fs.mkdirSync(outDir, { recursive: true });
const MAX = 1024, MAX_NORMAL = 512, THUMB = 256;

function shrink(buf, max, q) {
  const a = path.join(tmp, 'in.bin'), b = path.join(tmp, 'out.webp');
  fs.writeFileSync(a, buf);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-vf', `scale='min(${max},iw)':'min(${max},ih)':flags=lanczos`, '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', '-frames:v', '1', b]);
  return fs.readFileSync(b);
}

function pack(id, file) {
  const src = fs.readFileSync(file);
  if (src.readUInt32LE(0) !== 0x46546c67) throw new Error(file + ': not a GLB/VRM file');
  const jl = src.readUInt32LE(12), json = JSON.parse(src.slice(20, 20 + jl).toString('utf8')), bin = src.slice(20 + jl + 8, 20 + jl + 8 + src.readUInt32LE(20 + jl));
  const meta = (json.extensions && json.extensions.VRM && json.extensions.VRM.meta) || {};
  const thumbImg = meta.texture >= 0 && json.textures[meta.texture] ? json.textures[meta.texture].source : -1;
  const used = new Map();                                              // bufferView -> new bytes
  let portrait = null;
  (json.images || []).forEach((im, i) => {
    const bv = json.bufferViews[im.bufferView], raw = bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const normal = /nml|normal/i.test(im.name || '');
    if (i === thumbImg) { portrait = shrink(raw, THUMB, 86); used.set(im.bufferView, shrink(raw, 64, 60)); }
    else used.set(im.bufferView, shrink(raw, normal ? MAX_NORMAL : MAX, normal ? 82 : 88));
    im.mimeType = 'image/webp';
  });
  // lay every buffer view out again, in order, 4-byte aligned
  const parts = []; let off = 0;
  json.bufferViews.forEach((bv, i) => {
    const data = used.get(i) || bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), pad = (4 - (off % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    bv.byteOffset = off; bv.byteLength = data.length; parts.push(data); off += data.length;
  });
  { const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; } }
  json.buffers = [{ byteLength: off }];
  let jbuf = Buffer.from(JSON.stringify(json), 'utf8'); const jpad = (4 - (jbuf.length % 4)) % 4; if (jpad) jbuf = Buffer.concat([jbuf, Buffer.alloc(jpad, 0x20)]);
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jbuf.length + 8 + off, 8);
  jh.writeUInt32LE(jbuf.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(off, 0); bh.writeUInt32LE(0x004e4942, 4);
  const out = Buffer.concat([head, jh, jbuf, bh, ...parts]);
  fs.writeFileSync(path.join(outDir, id + '.vrm'), out);
  if (portrait) fs.writeFileSync(path.join(outDir, id + '.webp'), portrait);
  console.log(id.padEnd(10), (src.length / 1e6).toFixed(1) + ' MB ->', (out.length / 1e6).toFixed(2) + ' MB', '| licence in file:', meta.licenseName, '| commercial:', meta.commercialUssageName, '| title:', meta.title);
  return out;
}

const jobs = process.argv.slice(2).map(a => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)]; });
if (!jobs.length || jobs.some(j => !/^[a-z0-9]+$/.test(j[0]) || !j[1])) { console.error('usage: node tools/pack-avatars.mjs <id>=<input.vrm> ...'); process.exit(1); }
jobs.forEach(([id, file], n) => {
  const out = pack(id, file);
  if (n === 0) fs.writeFileSync(path.join(here, '..', 'assets', 'avatar.js'), '// VRoid Project sample avatar (CC0), textures shrunk by tools/pack-avatars.mjs. See CREDITS.md.\n(window.KZ_ASSETS = window.KZ_ASSETS || {})[' + JSON.stringify(id) + '] = "' + out.toString('base64') + '";\n');
});
fs.rmSync(tmp, { recursive: true, force: true });
