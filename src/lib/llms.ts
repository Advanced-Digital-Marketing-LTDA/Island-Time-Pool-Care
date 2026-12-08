import { pages, posts, settings } from './content';

// /llms.txt (llmstxt.org): a plain summary of the site for AI tools. Everything comes from the page documents and
// Site settings, so it lists exactly the pages the sitemap lists and says only what the site itself says.
const origin = (site: URL | undefined) => site!.href.replace(/\/$/, '');
const titleOf = (seoTitle: string) => seoTitle.split(' | ')[0].trim();

export const llms = (site: URL | undefined) => {
  const url = (path: string) => `${origin(site)}/${path ? `${path}/` : ''}`;
  const listed = pages.filter((page) => !page.noindex);
  const home = listed.find((page) => page.slug === '');
  const services = listed.filter((page) => page.slug && page.slug !== 'contact');
  const contact = listed.find((page) => page.slug === 'contact');
  const line = (title: string, href: string, description: string) => `- [${title}](${href})${description ? `: ${description}` : ''}`;

  const lines = [`# ${settings.name}`, '', `> ${home?.seoDescription || [settings.footer.blurbLine1, settings.footer.blurbLine2].filter(Boolean).join(' ')}`, ''];
  lines.push([settings.footer.blurbLine1, settings.footer.blurbLine2].filter(Boolean).join(' '));
  if (settings.phone) lines.push(`Phone: ${settings.phone}`);
  lines.push('');
  lines.push('## Pages', '');
  if (home) lines.push(line('Home', url(''), home.seoDescription));
  for (const page of services) lines.push(line(titleOf(page.seoTitle), url(page.slug), page.seoDescription));
  if (contact) lines.push(line(titleOf(contact.seoTitle), url(contact.slug), contact.seoDescription));
  if (posts.length) {
    lines.push('', '## Blog', '');
    for (const post of posts) lines.push(line(post.title, url(`blog/${post.slug}`), post.excerpt));
  }
  return `${lines.join('\n')}\n`;
};
