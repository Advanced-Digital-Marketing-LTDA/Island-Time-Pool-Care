// Images and videos are served by this site from public/images and public/videos; content stores the path ("/images/example.webp").
// To move them to a CDN later, change these helpers: every section and page loads its pictures through them.
export function responsive(src: string, _sizes = '100vw') {
  return { src };
}
