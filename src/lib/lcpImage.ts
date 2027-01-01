// The picture that paints a page's first screen (the Largest Contentful Paint). It is served from this site, so the browser
// already has the connection open.
export async function lcpImage(src: string, _sizes = '100vw') {
  return { src };
}

// Where a hero photo's phone-sized crop is served ("/images/example.webp" is at "/phone/images/example.webp.webp").
// src/pages/phone/[...photo].webp.ts makes the file at build time.
export const phoneImage = (src: string) => `/phone${src}.webp`;
