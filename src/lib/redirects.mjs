// Old addresses that now go somewhere else, as { '/old-path': '/new-path/' }. Shared by astro.config.mjs and the page loader, which
// refuses a page at any of these paths. The current Duda site has one page and /pop-up, so nothing redirects yet.
export const redirects = {};
