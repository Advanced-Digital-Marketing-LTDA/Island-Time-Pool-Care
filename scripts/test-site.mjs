import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

// Checks the built site (run `npm run build` first). Expectations come from the page documents in
// content/pages, so it holds whatever an editor does with the sections: every page exists with its title, every
// visible section is on it in order, ids and links resolve, and the quote form matches what /api/quote accepts.
const site = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, site), 'utf8');
const json = (path) => JSON.parse(read(path));
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const { blockNames, defaultAnchors, overlayBlocks, quoteBlocks } = await import(new URL('src/lib/blocks.ts', site));
const { redirects } = await import(new URL('src/lib/redirects.mjs', site));
const settings = json('content/settings.json');
const { quote: { interests } } = settings;

// The editor (Tina's block list) and the renderer must offer exactly the same section types.
const lock = json('tina/tina-lock.json');
const pagesCollection = lock.schema.collections.find((collection) => collection.name === 'pages');
const templates = pagesCollection.fields.find((field) => field.name === 'blocks').templates.map((template) => template.name);
assert.deepEqual([...templates].sort(), [...blockNames].sort(), 'Tina section types and the renderer differ (rebuild tina-lock.json: npx tinacms build --local --skip-cloud-checks)');

const pages = readdirSync(new URL('content/pages/', site), { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => {
  const slug = f.slice(0, -5);
  return { slug, path: slug === 'home' ? '' : slug, ...json(`content/pages/${f}`) };
});
assert.ok(pages.some((page) => page.slug === 'home'), 'content/pages/home.json (the front page) is missing');
const folder = (path) => path.replace(/^\/+|\/+$/g, '');
const pageHtml = (path) => read(`dist/client/${folder(path) ? `${folder(path)}/` : ''}index.html`);
const outputExists = (path) => existsSync(new URL(`dist/client/${folder(path) ? `${folder(path)}/` : ''}index.html`, site));

for (const page of pages) {
  const html = pageHtml(page.path);
  const where = `/${page.path}`;
  const visible = (page.blocks ?? []).filter((block) => !block.hidden);
  const title = page.seoTitle || settings.name;
  assert.ok(html.includes(`<title>${escapeHtml(title)}</title>`) || html.includes(`<title>${title}</title>`), `Wrong title on ${where}`);
  assert.match(html, /<meta name="description" content="[^"]{10,}"/, `Missing description on ${where}`);
  assert.match(html, /<link rel="canonical"/, `Missing canonical on ${where}`);
  assert.match(html, /<div id="root">/, `Missing #root on ${where}`);
  assert.match(html, /class="skip-link" href="#top"/, `Missing skip link on ${where}`);
  assert.match(html, /<main id="top">/, `Missing main#top on ${where}`);
  for (const credit of settings.footer.credits) {
    assert.ok(html.includes(`<li><a href="${credit.href}" target="_blank" rel="dofollow noopener">${escapeHtml(credit.label)}</a></li>`), `Missing footer credit "${credit.label}" on ${where}`);
  }
  assert.ok(!html.includes('footer__wordmark'), `The big footer wordmark should be gone from ${where}`);

  // One h1 for each section that carries the page title.
  const expectedH1 = visible.filter((block) => ['hero', 'pageHero', 'splitHero', 'heading'].includes(block._template)).length;
  assert.equal([...html.matchAll(/<h1\b/g)].length, expectedH1, `${where} should have ${expectedH1} h1`);
  // The header floats over the page only when the first section is a hero.
  const overlay = visible.length > 0 && overlayBlocks.includes(visible[0]._template);
  assert.equal(/class="site-header site-header--solid"/.test(html), !overlay, `Wrong header style on ${where}`);
  // The quote form is on the page exactly when the page has a quote section.
  assert.equal(/<section class="estimate section"/.test(html), visible.some((block) => quoteBlocks.includes(block._template)), `Quote form presence is wrong on ${where}`);

  // Every section with a link name is on the page, in the order it was given.
  let last = -1;
  for (const block of visible) {
    const anchor = block.anchor || defaultAnchors[block._template];
    if (!anchor) continue;
    const at = html.indexOf(`id="${anchor}"`);
    assert.ok(at > -1, `Section "${anchor}" is missing from ${where}`);
    assert.ok(at > last, `Sections are out of order on ${where} at "${anchor}"`);
    last = at;
  }

  // Ids are unique and in-page links resolve; nothing renders as "undefined" or "[object Object]".
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `Duplicate ids on ${where}`);
  for (const [, href] of html.matchAll(/<a\b[^>]*href="(#[^"]+)"/g)) assert.ok(ids.includes(href.slice(1)), `Dead in-page link ${href} on ${where}`);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
  assert.doesNotMatch(text, /undefined|\[object Object\]|NaN/, `Broken value rendered on ${where}`);
  // Every external link opens in a new tab and keeps rel="noopener".
  for (const [tag] of html.matchAll(/<a\b[^>]*href="https?:\/\/[^"]+"[^>]*>/g)) assert.ok(/target="_blank"/.test(tag) && /rel="[^"]*noopener/.test(tag), `External link without target="_blank" rel="noopener" on ${where}: ${tag.slice(0, 120)}`);
  // Canonical addresses end in a slash, like the old site's. Only a page marked noindex says so.
  assert.match(html, new RegExp(`<link rel="canonical" href="[^"]+${page.path ? `/${page.path}/` : '/'}"`), `Canonical on ${where} should end in a slash`);
  assert.equal(/<meta name="robots" content="noindex"/.test(html), !!page.noindex, `noindex is wrong on ${where}`);
  // The phone number sits in the header, and a page with its own quote form keeps its buttons on that form.
  assert.equal(html.includes('<address class="footer__address">'), !!settings.address, `The footer address is wrong on ${where}`);
  // The service areas band lists every area once on the pages that carry it; the footer never repeats the list.
  const hasAreas = visible.some((block) => block._template === 'areas');
  assert.equal(/<section class="areas section"/.test(html), hasAreas, `The areas band is wrong on ${where}`);
  assert.ok(!html.includes('class="footer__contact"'), `The footer should not list the service areas (${where})`);
  // The footer shows the social links as logos with a readable name, and no review link; that link lives near the reviews.
  const footerHtml = html.slice(html.indexOf('<footer class="footer"'), html.lastIndexOf('</footer>'));
  for (const link of settings.social.filter((item) => !/review/i.test(item.label))) assert.ok(footerHtml.includes(`href="${escapeHtml(link.href)}"`) && footerHtml.includes(escapeHtml(link.label)), `The footer should link to ${link.label} on ${where}`);
  assert.ok(!/Leave a Google review/.test(footerHtml), `The review link should not be in the footer on ${where}`);
  if (visible.some((block) => block._template === 'reviews')) assert.ok(html.includes('Leave a Google review'), `The review link is missing beside the reviews on ${where}`);
  // A collapsible FAQ keeps every question and answer in the page.
  for (const block of visible.filter((b) => b._template === 'faq' && b.collapsible)) assert.equal([...html.matchAll(/<details class="faq__item/g)].length, (block.questions ?? []).length, `Collapsible FAQ items are missing on ${where}`);
  assert.ok(html.includes(`class="site-header__phone" href="${settings.phoneHref}"`), `Header phone link missing on ${where}`);
  if (visible.some((block) => quoteBlocks.includes(block._template))) assert.ok(/class="button button--light site-header__cta" href="#quote"/.test(html), `The header quote button should stay on the page's own form on ${where}`);
  // Internal links: use the slash form and point at a page that was built.
  for (const [, href] of html.matchAll(/<a\b[^>]*href="(\/[^"]*)"/g)) {
    const path = href.split(/[?#]/)[0];
    if (path === '/' || path.startsWith('//')) continue;
    if (/\.[a-z0-9]+$/i.test(path)) continue;
    assert.ok(path.endsWith('/'), `Internal link ${href} on ${where} should end in a slash`);
    assert.ok(outputExists(path), `Internal link ${href} on ${where} points at a page that was not built`);
  }
  // Gallery photos carry their own alt text.
  for (const block of visible.filter((b) => b._template === 'collection')) for (const photo of block.photos ?? []) assert.ok(html.includes(`alt="${escapeHtml(photo.alt || photo.description || photo.title)}"`), `Photo alt text missing on ${where}: ${photo.title}`);
  // A page with an FAQ section shows every question and describes the same questions in its structured data.
  const faqBlocks = visible.filter((block) => block._template === 'faq');
  if (faqBlocks.length) {
    const questions = faqBlocks.flatMap((block) => block.questions ?? []);
    for (const item of questions) assert.ok(html.includes(escapeHtml(item.question)), `FAQ question missing from ${where}: ${item.question}`);
    assert.equal((html.match(/"@type":"Question"/g) ?? []).length, questions.length, `FAQ structured data and visible questions differ on ${where}`);
  }
  // A forced line break with no space beside it makes screen readers join the two words.
  for (const [heading] of html.matchAll(/<h[1-3]\b[\s\S]*?<\/h[1-3]>/g)) assert.doesNotMatch(heading, /\S<br>/, `Heading runs words together: ${heading.slice(0, 80)}`);
}

// Sitemaps keep the addresses of the old site: /sitemap_index.xml (also /sitemap.xml) lists /page-sitemap.xml and /post-sitemap.xml.
for (const index of ['sitemap_index.xml', 'sitemap.xml']) {
  const html = read(`dist/client/${index}`);
  assert.ok(html.includes('/page-sitemap.xml</loc>') && html.includes('/post-sitemap.xml</loc>'), `${index} should list the page and post sitemaps`);
}
const pageSitemap = read('dist/client/page-sitemap.xml');
for (const page of pages) {
  const loc = `/${page.path ? `${page.path}/` : ''}</loc>`;
  assert.equal(pageSitemap.includes(loc), !page.noindex, `page-sitemap.xml should ${page.noindex ? 'leave out' : 'list'} /${page.path}`);
}
const postSitemap = read('dist/client/post-sitemap.xml');
for (const f of readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json'))) assert.ok(postSitemap.includes(`/blog/${f.slice(0, -5)}/</loc>`), `post-sitemap.xml is missing the post ${f}`);
const robots = read('dist/client/robots.txt');
assert.match(robots, /^Sitemap: https?:\/\/.+\/sitemap_index\.xml$/m, 'robots.txt should point to the sitemap');
for (const agent of ['*', 'Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) assert.ok(robots.includes(`User-agent: ${agent}\n`), `robots.txt should name ${agent}`);
assert.doesNotMatch(robots, /^Disallow: \/$/m, 'robots.txt must not block the whole site');

// llms.txt lists every indexable page with its search description, and nothing kept out of search.
const llmsTxt = read('dist/client/llms.txt');
assert.match(llmsTxt, new RegExp(`^# ${settings.name}\n`), 'llms.txt should start with the business name');
for (const page of pages) {
  const loc = `/${page.path ? `${page.path}/` : ''})`;
  assert.equal(llmsTxt.includes(loc), !page.noindex, `llms.txt should ${page.noindex ? 'leave out' : 'list'} /${page.path}`);
  if (!page.noindex) assert.ok(llmsTxt.includes(page.seoDescription), `llms.txt is missing the description of /${page.path}`);
}

// Posts, and the 404 page.
for (const f of readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json'))) {
  const slug = f.slice(0, -5);
  const post = json(`content/posts/${f}`);
  const html = pageHtml(`blog/${slug}`);
  assert.ok(html.includes(`<title>${escapeHtml(post.seoTitle)}</title>`), `Wrong title on /blog/${slug}`);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1, `/blog/${slug} needs exactly one h1`);
  // The date a reader sees, the one in the page data and the one in the sitemap must be the same date.
  const shown = html.match(/<time datetime="([^"]+)"/)?.[1];
  const modified = html.match(/"dateModified":"([^"]+)"/)?.[1].slice(0, 10);
  const listed = postSitemap.split('</url>').find((entry) => entry.includes(`/blog/${slug}/</loc>`))?.match(/<lastmod>([^<]+)/)?.[1].slice(0, 10);
  assert.ok(shown && shown === modified && shown === listed, `/blog/${slug} gives different last updated dates: ${shown}, ${modified}, ${listed}`);
}
assert.match(read('dist/client/404.html'), /Page not found/);

// Every post is listed on the blog page by itself, when the site has a blog page.
const postSlugs = readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
if (outputExists('blog')) {
  const blogIndex = pageHtml('blog');
  for (const slug of postSlugs) assert.ok(blogIndex.includes(`href="/blog/${slug}/"`), `The blog page does not list the post ${slug}`);
  assert.equal([...blogIndex.matchAll(/class="blog-card"/g)].length, postSlugs.length, 'The blog page should show one card per post');
}

// Old addresses go to pages that exist.
for (const [from, to] of Object.entries(redirects)) assert.ok(outputExists(to), `${from} redirects to ${to}, which is not built`);

// The running server answers every old address, with or without the closing slash, with a permanent redirect to its new page.
const port = 4397;
const server = spawn(process.execPath, ['server.mjs'], { cwd: site, env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve());
    server.on('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  const origin = `http://127.0.0.1:${port}`;
  for (const [from, to] of Object.entries(redirects)) {
    for (const path of [from, `${from}/`]) {
      const res = await fetch(`${origin}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 301, `${path} should redirect permanently`);
      assert.equal(new URL(res.headers.get('location'), origin).pathname, to, `${path} should redirect to ${to}`);
    }
    assert.equal((await fetch(`${origin}${to}`, { redirect: 'manual' })).status, 200, `${to} should load without another redirect`);
  }
} finally {
  server.kill();
}

// Both menus only link to pages that exist, and the current page marks itself.
const navTargets = [...settings.nav, ...settings.footer.nav].map((item) => item.href).filter((href) => href.startsWith('/') && !href.startsWith('/#'));
for (const target of new Set(navTargets)) assert.ok(outputExists(target), `The menu links to ${target}, which is not built`);
const headerTargets = settings.nav.map((item) => item.href);
for (const page of pages.filter((p) => p.path && headerTargets.includes(`/${p.path}/`))) {
  assert.ok(pageHtml(page.path).includes(`<a href="/${page.path}/" aria-current="page">`), `/${page.path}/ should mark itself current in the menu`);
}
// Every service area in the footer links to its own page.
// An area added without a page of its own is plain text; one with a page must point at a built page.
for (const area of settings.footer.areas.filter((item) => item.href)) assert.ok(outputExists(area.href), `The ${area.name} service area has no built page`);

// The business and each service describe themselves in structured data.
const frontHtml = pageHtml('');
assert.ok(!frontHtml.includes('"employee"'), 'The business schema should not name a person');
// The home page links to the page of every served city, in its own text.
const { services } = await import(new URL('src/lib/services.ts', site));
for (const { slug } of services) assert.ok(pageHtml(slug).includes('"@type":"Service"'), `/${slug}/ should describe its Service`);
for (const area of settings.footer.areas.filter((item) => item.href)) assert.ok(pageHtml(area.href).includes(`"@type":"Service","name":"Pool service in ${area.name}"`), `${area.href} should describe its Service`);
assert.ok(frontHtml.includes('"@type":"WebSite"'), 'The home page should describe the WebSite');
for (const link of settings.social.filter((item) => !/review/i.test(item.label))) assert.ok(frontHtml.includes(`"${link.href}"`), `The business schema should list ${link.label}`);
if (settings.address) assert.ok(frontHtml.includes(`"streetAddress":"${settings.address.street}"`), 'The business schema should carry the address');
for (const slug of postSlugs) {
  const html = pageHtml(`blog/${slug}`);
  assert.ok(html.includes('"@type":"BlogPosting"') && html.includes('"@type":"BreadcrumbList"'), `/blog/${slug}/ should describe its BlogPosting and breadcrumbs`);
}

// The form and the endpoint must agree on field names and choices.
const formPage = pages.find((page) => (page.blocks ?? []).some((block) => quoteBlocks.includes(block._template) && !block.hidden));
const home = pageHtml(formPage.path);
const form = home.match(/<form class="estimate-form"[\s\S]*?<\/form>/)[0];
const formFields = new Set([...form.matchAll(/\bname="([^"]+)"/g)].map((m) => m[1]));
const endpoint = read('src/pages/api/quote.ts');
// The reCAPTCHA token is added by the form's script, not by a field in the markup.
const endpointFields = new Set([...endpoint.matchAll(/\b(?:v|form\.get)\('([^']+)'\)/g)].map((m) => m[1]).filter((name) => name !== 'g-recaptcha-response'));
assert.deepEqual([...formFields].sort(), [...endpointFields].sort(), 'Form fields and /api/quote fields differ');
const unescapeHtml = (text) => text.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
assert.deepEqual([...form.matchAll(/<option value="([^"]+)">/g)].map((m) => unescapeHtml(m[1])), [...interests], 'Interest options differ');
// A sent request goes to the thank-you page.
assert.match(form, /data-thanks="([^"]+)"/, 'The quote form should name its thank-you page');
assert.ok(outputExists(form.match(/data-thanks="([^"]+)"/)[1]), 'The thank-you page of the quote form is not built');
assert.ok(!/preferredContact/.test(form), 'The quote form should not ask how to be reached');
assert.ok(home.includes(escapeHtml(settings.footer.tagline)), 'settings.json footer text missing from the page');

// The home page's scripts take over from markup that must render in its resting state.
const front = pageHtml('');
// The trust bar under the hero shows every credential given in the content.
const heroTrust = (pages.find((page) => page.slug === 'home').blocks.find((block) => block._template === 'hero')?.trust ?? []);
for (const item of heroTrust) assert.ok(front.includes(escapeHtml(item.text)), `The hero trust bar is missing: ${item.text}`);
assert.match(front, /id="mobile-menu"[^>]*aria-hidden="true"[^>]*inert/);


// The home page ends with the quote form, once.
const homeBlocks = pages.find((page) => page.slug === 'home').blocks.filter((block) => !block.hidden);
assert.equal(homeBlocks.at(-1)?._template, 'quoteForm', 'The quote form belongs at the very bottom of the home page');
assert.equal([...front.matchAll(/<form class="estimate-form"/g)].length, 1, 'The home page should have exactly one quote form');

console.log('site checks passed');
