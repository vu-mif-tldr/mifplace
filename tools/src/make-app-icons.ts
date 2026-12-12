// Writes the icons of the app (frontend/public) from the grid in app-icon.ts:
// npm run icons --workspace=tools
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BORDO, ico, iconPng, iconSvg } from './app-icon.js';

const root = join(import.meta.dirname, '../..');
const write = (name: string, data: string | Buffer) => {
  writeFileSync(join(root, 'frontend/public', name), data);
  console.log(`frontend/public/${name}`);
};

// The tab and home screen icons
write('favicon.svg', iconSvg());
write('favicon.ico', ico([16, 32, 48].map((size) => ({ size, png: iconPng(size) }))));
// iOS rounds the corners itself
write('apple-touch-icon.png', iconPng(180, { rounded: false }));

// The app can be installed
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
