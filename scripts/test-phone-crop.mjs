import assert from 'node:assert/strict';
import sharp from 'sharp';
import { phoneCrop, phoneMaxWidth } from '../src/lib/phoneCrop.ts';

// Checks the phone-sized hero crop on random photos and phone screens, against what the browser shows of the full photo:
// object-fit: cover at object-position 58%, in a box 116% as tall as a hero that is at least 680px tall.
const between = (min, max) => min + Math.random() * (max - min);
const whole = (min, max) => Math.round(between(min, max));
const visible = (width, height, screen, hero) => {
  const shown = Math.min(width, (screen * height) / (hero * 1.16));
  return { left: (width - shown) * 0.58, shown };
};

// Red rises from left to right, so a pixel's red value says which column of the photo it came from.
const photo = (width, height) => {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) pixels.fill(Math.round(((i % width) / (width - 1)) * 255), i * 3, i * 3 + 3);
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
};

await Promise.all(Array.from({ length: 60 }, async () => {
  const width = whole(300, 1400);
  const height = whole(300, 1000);
  const { data, info } = await sharp(await phoneCrop(await photo(width, height))).raw().toBuffer({ resolveWithObject: true });
  const where = `${width}x${height} photo, ${info.width}x${info.height} crop`;
  const columnAt = (x) => (data[(Math.floor(info.height / 2) * info.width + Math.min(info.width - 1, Math.round(x))) * info.channels] / 255) * (width - 1);
  const tolerance = 2 + (width / 255) * 3;

  assert.equal(info.height, height, `${where}: the full height is kept`);

  for (let i = 0; i < 20; i++) {
    const screen = between(280, phoneMaxWidth);
    const hero = between(680, 1100);
    const full = visible(width, height, screen, hero);
    const crop = visible(info.width, info.height, screen, hero);
    assert.ok(Math.abs(crop.shown - full.shown) < 0.01, `${where}: a ${screen}px screen sees as much of the photo as before`);
    for (const edge of [0, 1]) {
      const expected = full.left + full.shown * edge;
      assert.ok(Math.abs(columnAt(crop.left + crop.shown * edge) - expected) <= tolerance, `${where}: a ${screen}px screen sees the same part of the photo`);
    }
  }

  // Nothing is downloaded beyond what the widest phone with the shortest hero shows.
  assert.ok(info.width - visible(width, height, phoneMaxWidth, 680).shown <= 1, `${where}: the crop has no unseen sides`);

  // The same photo at twice the size is cropped at the same place.
  const double = await sharp(await phoneCrop(await sharp(await photo(width, height)).resize(width * 2, height * 2).toBuffer())).metadata();
  assert.ok(Math.abs(double.width - info.width * 2) <= 2 && double.height === height * 2, `${where}: the crop scales with the photo`);
}));
console.log('Phone crop checks passed.');
