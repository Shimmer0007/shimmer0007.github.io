import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const source = fileURLToPath(new URL('../public/favicon.png', import.meta.url));
const resources = new URL('../android/app/src/main/res/', import.meta.url);
const background = '#0f0d1a';

for (const [density, scale] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  const directory = new URL(`mipmap-${density}/`, resources);
  await mkdir(directory, { recursive: true });
  const size = 48 * scale;
  await sharp(source).resize(size, size).flatten({ background })
    .toFile(fileURLToPath(new URL('ic_launcher.png', directory)));
  const circle = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`);
  await sharp(source).resize(size, size).flatten({ background })
    .composite([{ input: circle, blend: 'dest-in' }])
    .toFile(fileURLToPath(new URL('ic_launcher_round.png', directory)));

  const canvas = 108 * scale;
  const mark = await sharp(source).resize(Math.round(66 * scale), Math.round(66 * scale)).png().toBuffer();
  await sharp({ create: { width: canvas, height: canvas, channels: 4, background: '#00000000' } })
    .composite([{ input: mark, gravity: 'centre' }]).png()
    .toFile(fileURLToPath(new URL('ic_launcher_foreground.png', directory)));
}

console.log('Android launcher icons generated from public/favicon.png');
