import sharp from 'sharp';

// The home hero is taller than it is wide on a phone, so most of a landscape photo's width is never seen there.
// Phones get only the part they show. The numbers below mirror the hero's CSS, so change them together:
// .hero (min-height) and .hero__image (object-position) in src/styles/theme.css, .hero__image (height) in src/styles/app.css.
export const phoneMaxWidth = 480;
const heroMinHeight = 680;
const imageHeight = 1.16;
const focusX = 0.58;

// Cutting the sides in the same proportion as object-position keeps the photo framed exactly as the full one.
export async function phoneCrop(photo: Buffer | string): Promise<Buffer> {
  const { width, height } = (await sharp(photo).metadata()).autoOrient;
  const cropWidth = Math.min(width, Math.ceil((height * phoneMaxWidth) / (heroMinHeight * imageHeight)));
  const left = Math.round((width - cropWidth) * focusX);
  return sharp(photo).autoOrient().extract({ left, top: 0, width: cropWidth, height }).webp({ quality: 80, effort: 6 }).toBuffer();
}
