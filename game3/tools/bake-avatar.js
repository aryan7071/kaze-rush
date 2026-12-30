// Packs a .vrm file into a script so the game can load it from a plain file:// page (no fetch allowed there).
// Usage: node tools/bake-avatar.js <input.vrm> <name>   ->  assets/avatar.js
const fs = require('fs'), path = require('path');
const [, , input, name] = process.argv;
if (!input || !name) { console.error('usage: node tools/bake-avatar.js <input.vrm> <name>'); process.exit(1); }
const b64 = fs.readFileSync(input).toString('base64');
const out = path.join(__dirname, '..', 'assets', 'avatar.js');
fs.writeFileSync(out, '// VRoid sample avatar (CC0). Source: opengameart.org/content/vroid-studio-cc0-models\n(window.KZ_ASSETS = window.KZ_ASSETS || {})[' + JSON.stringify(name) + '] = "' + b64 + '";\n');
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1) + ' MB');
