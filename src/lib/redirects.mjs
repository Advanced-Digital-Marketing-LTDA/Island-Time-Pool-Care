// Old addresses that now go somewhere else, as { '/old-path': '/new-path/' }. Shared by astro.config.mjs and the page loader, which
// refuses a page at any of these paths. The Duda site this replaces had one page, /home (the same page) and /pop-up (its contact pop-up).
// The rest are earlier addresses of this site, renamed for the search terms people use.
export const redirects = {
  '/pop-up': '/contact/',
  '/home': '/',
  '/calcium-scale-removal': '/pool-calcium-removal/',
  '/blog/calcium-buildup': '/blog/calcium-buildup-in-pool/',
  '/blog/equipment-warning-signs': '/blog/pool-equipment-warning-signs/',
  '/pool-service-houston': '/service-areas/pool-service-houston/',
  '/pool-service-cypress': '/service-areas/pool-service-cypress/',
  '/pool-service-tomball': '/service-areas/pool-service-tomball/',
  '/pool-service-spring': '/service-areas/pool-service-spring/',
  '/pool-service-katy': '/service-areas/pool-service-katy/',
  '/pool-service-the-woodlands': '/service-areas/pool-service-the-woodlands/',
  '/pool-service-sugar-land': '/service-areas/pool-service-sugar-land/',
  '/pool-service-pearland': '/service-areas/pool-service-pearland/',
};
