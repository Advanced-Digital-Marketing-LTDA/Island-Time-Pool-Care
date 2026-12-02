// The picture that paints a page's first screen (the Largest Contentful Paint). It is served from this site, so the browser
// already has the connection open.
export async function lcpImage(src: string, _sizes = '100vw') {
  return { src };
}
