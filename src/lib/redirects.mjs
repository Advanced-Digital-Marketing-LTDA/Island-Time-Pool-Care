// Old addresses that now go somewhere else, as { '/old-path': '/new-path/' }. Shared by astro.config.mjs and the page loader, which
// refuses a page at any of these paths. The Duda site this replaces had one page and /pop-up (its contact pop-up).
export const redirects = { '/pop-up': '/contact/' };
