// Old addresses that now go somewhere else, as { '/old-path': '/new-path/' }. Shared by astro.config.mjs and the page loader, which
// refuses a page at any of these paths. The Duda site this replaces had one page, /home (the same page) and /pop-up (its contact pop-up).
// The rest are earlier addresses of this site, renamed for the search terms people use.
export const redirects = {
  '/pop-up': '/contact/',
  '/home': '/',
  '/calcium-scale-removal': '/pool-calcium-removal/',
  '/blog/calcium-buildup': '/blog/calcium-buildup-in-pool/',
  '/blog/equipment-warning-signs': '/blog/pool-equipment-warning-signs/',
};
