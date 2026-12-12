// Writes the icons of the app (frontend/public) and of the landing page of vu.place
// (deploy/landing) from the grid in app-icon.ts: npm run icons --workspace=tools
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BORDO, ico, iconPng, iconSvg } from './app-icon.js';

const root = join(import.meta.dirname, '../..');
const writeTo = (dir: string) => (name: string, data: string | Buffer) => {
  writeFileSync(join(root, dir, name), data);
  console.log(`${dir}/${name}`);
};
const write = writeTo('frontend/public');

// The tab and home screen icons, the same on both sites
const favicons = {
  'favicon.svg': iconSvg(),
  'favicon.ico': ico([16, 32, 48].map((size) => ({ size, png: iconPng(size) }))),
  // iOS rounds the corners itself
  'apple-touch-icon.png': iconPng(180, { rounded: false }),
};
for (const dir of ['frontend/public', 'deploy/landing']) {
  for (const [name, data] of Object.entries(favicons)) writeTo(dir)(name, data);
}

// Only the app can be installed: the landing page has no manifest
write('icon-192.png', iconPng(192));
write('icon-512.png', iconPng(512));
// Android cuts maskable icons to its own shape; the letters stay in the middle 80 % circle
write('icon-maskable-512.png', iconPng(512, { rounded: false, scale: 0.62 }));
write(
  'manifest.webmanifest',
  JSON.stringify(
    {
      name: 'VU Place',
      short_name: 'VU Place',
      start_url: '/',
      display: 'standalone',
      background_color: BORDO,
      theme_color: BORDO,
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        {
          src: '/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    null,
    2
  ) + '\n'
);
