// Search engines are kept out of the whole site until the build is made with ALLOW_INDEXING=true (set it as a build variable in
// Coolify when the site goes live and Duda is switched off). Until then every page carries noindex and robots.txt disallows everything.
export const indexable = process.env.ALLOW_INDEXING === 'true';
