// Search engines and AI crawlers may read every page; only the form endpoint is off limits. AI crawlers are named so
// the permission is explicit for them, and each group repeats the rule because a named crawler ignores the "*" group.
const crawlers = [
  '*',
  'Googlebot', 'Google-Extended', 'Bingbot', 'Applebot', 'Applebot-Extended', 'DuckDuckBot',
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'CCBot', 'Meta-ExternalAgent', 'Amazonbot',
];

export const robots = (site: URL | undefined) =>
  `${crawlers.map((agent) => `User-agent: ${agent}`).join('\n')}\nAllow: /\nDisallow: /api/\n\nSitemap: ${new URL('/sitemap_index.xml', site).href}\n`;
