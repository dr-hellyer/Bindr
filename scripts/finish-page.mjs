// After `vite build --mode page`: add the page's own data, drop what it doesn't ship.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const out = 'dist-page', keep = ['english', 'japanese', 'zh-hans'];
for (const f of readdirSync(`${out}/models`)) {
  const language = /^(?:vectors|cards)-(.+)\.bin$/.exec(f)?.[1];
  if (language && !keep.includes(language)) rmSync(`${out}/models/${f}`);
}
for (const f of readdirSync(`${out}/data`)) if (![...keep, 'species'].includes(f.slice(0, -5))) rmSync(`${out}/data/${f}`);
rmSync(`${out}/shops`, { recursive: true, force: true });
for (const f of ['sw.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-mask.png', 'preview.jpg']) rmSync(`${out}/${f}`, { force: true });
cpSync('page-data', out, { recursive: true });
cpSync('LICENSES', `${out}/licenses`, { recursive: true });
const html = readFileSync(`${out}/index.html`, 'utf8').replace(/ crossorigin/g, '').replace(/ *<link rel="(icon|manifest|apple-touch-icon)"[^>]*>\n/g, '');
writeFileSync(`${out}/index.html`, html);
