#!/usr/bin/env node
/* Refresh the file:// fallback copies in js/textures.js from assets/textures/*.png */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const jsPath = resolve(root, 'js/textures.js');
const texDir = resolve(root, 'assets/textures');
const FILES = {
  softDot: 'soft-dot.png',
  flag: 'flag-solstice.png',
  signPanel: 'sign-panel.png',
  turfNormal: 'turf-normal.png',
  grassTuft: 'grass-tuft.png'
};

let src = readFileSync(jsPath, 'utf8');
const start = src.indexOf('/* EMBED-START */');
const end = src.indexOf('/* EMBED-END */');
if (start < 0 || end < 0 || end < start) {
  console.error('EMBED-START / EMBED-END markers not found in js/textures.js');
  process.exit(1);
}
const lines = Object.entries(FILES).map(([key, file]) => {
  const b64 = readFileSync(resolve(texDir, file)).toString('base64');
  const wrapped = b64.match(/.{1,110}/g).map((chunk) => "      '" + chunk + "'").join(' +\n');
  return '    ' + key + ': \'data:image/png;base64,\' +\n' + wrapped;
});
const block = '/* EMBED-START */\n  const EMBED = {\n' + lines.join(',\n') + '\n  };\n  ';
const next = src.slice(0, start) + block + src.slice(end);
writeFileSync(jsPath, next);
console.log('Synced', Object.keys(FILES).length, 'texture embeds into js/textures.js');
