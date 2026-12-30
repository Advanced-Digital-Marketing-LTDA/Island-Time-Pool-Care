import { defineConfig } from 'tinacms';
import { blockNames } from '../src/lib/blocks';

type Item = Record<string, unknown>;
type Fields = any[];

const str = (name: string, label: string, description?: string) => ({ type: 'string' as const, name, label, description });
const text = (name: string, label: string, description?: string) => ({ type: 'string' as const, name, label, description, ui: { component: 'textarea' } });
const num = (name: string, label: string, description?: string) => ({ type: 'number' as const, name, label, description });
const image = (name: string, label: string) => ({ type: 'image' as const, name, label });
const strings = (name: string, label: string, description?: string) => ({ type: 'string' as const, name, label, description, list: true });
const items = (name: string, label: string, itemLabel: string, fields: Fields, description?: string) => ({
  type: 'object' as const,
  name,
  label,
  description,
  list: true,
  ui: { itemProps: (item: Item) => ({ label: item?.[itemLabel] as string }) },
  fields,
});
const group = (name: string, label: string, fields: Fields) => ({ type: 'object' as const, name, label, fields });
const links = (name: string, label: string, description?: string) =>
  items(name, label, 'label', [str('label', 'Label'), str('href', 'Link', '"#section" jumps to a section of the home page; "/page" opens another page.')], description);

// Titles are written as two lines: the first in the normal color, the second ("emphasis") in the accent color.
const heading = () => [str('title', 'Heading, first line'), str('titleEm', 'Heading, second line (accent color)')];
// The same two lines, where the first part can itself run over several lines (press Enter for a new line).
const headingLines = () => [
  text('title', 'Heading, first part', 'Press Enter to start a new line.'),
  str('titleEm', 'Heading, last line (accent color)', 'Optional.'),
];
const href = (name: string, label: string) =>
  str(name, label, 'Use "#name" for a section on this page, "/page" for another page, or "/#name" for a section on the home page.');

const singleton = (name: string, label: string, fields: Fields) => ({
  name,
  label,
  path: 'content',
  format: 'json' as const,
  match: { include: name },
  ui: { allowedActions: { create: false, delete: false } },
  fields,
});

// A new document's file name (its URL) is made from its title.
const slugifyFrom = (field: string) => (values: Record<string, unknown>) =>
  String(values?.[field] ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

// ---- Page sections ("blocks"). Each one is a design; its fields are its content. The names are the section
// types in src/lib/blocks.ts and the components in src/components/Blocks.astro.
const common: Fields = [
  str('anchor', 'Link name', 'A name other links can jump to: "about" makes "#about" work. Lowercase letters, numbers and dashes. Must be unique on the page.'),
  { type: 'boolean', name: 'hidden', label: 'Hide this section', description: 'Keeps the section here but does not show it on the site.' },
];
const labelOf = (item: Item) => {
  const first = ['title', 'line1', 'eyebrow', 'label', 'readLabel'].map((key) => item?.[key]).find((value) => typeof value === 'string' && value);
  return `${item?.hidden ? '(hidden) ' : ''}${((first as string) ?? '').replace(/\s*\n\s*/g, ' ')}`;
};
const block = (name: (typeof blockNames)[number], label: string, fields: Fields, defaultItem?: Item) => ({
  name,
  label,
  ui: { itemProps: (item: Item) => ({ label: `${label}${labelOf(item) ? ' — ' + labelOf(item) : ''}` }), defaultItem },
  fields: [...fields, ...common],
});

const templates = [
  block('hero', 'Hero: full-width photo', [
    image('image', 'Photo'), str('imageAlt', 'Photo description'),
    image('mark', 'Small logo mark above the heading (optional)'),
    str('video', 'Background video (optional)', 'The file name in public/videos, for example "/videos/hero.mp4". Use a small H.264 MP4 with no sound: about 1080 pixels wide and under 4 MB.'),
    str('videoMobile', 'Smaller video for phones (optional)', 'For example "/videos/hero-mobile.mp4". About 540 pixels wide and under 2.5 MB.'),
    image('videoPoster', 'Still shown before the video loads, and when motion is reduced'),
    str('kicker', 'Line above the heading'),
    str('line1', 'Heading, line 1'), str('line2', 'Heading, line 2 (accent color)'), str('line3', 'Heading, line 3'),
    text('intro', 'Introduction'), str('cta', 'Button label'), href('ctaHref', 'Button link'),
    str('scrollLabel', 'Scroll link label'), href('scrollHref', 'Scroll link'), strings('foot', 'Bottom-right list'),
    items('trust', 'Trust bar along the bottom', 'text', [
      str('text', 'Text'), str('highlight', 'Bold figure before the text (optional)', 'For example "4.9".'),
      { type: 'string', name: 'icon', label: 'Icon (optional)', options: ['award', 'trophy', 'user-check', 'shield-check', 'check'] },
      { type: 'boolean', name: 'stars', label: 'Show five stars (optional)' },
      { type: 'boolean', name: 'review', label: 'Link to the Google review page (optional)', description: 'The link comes from the Google review entry in Site settings, social links.' },
      image('image', 'Small picture (optional)'), str('imageAlt', 'Picture description', 'Leave empty when the text beside it already says it.'),
    ], 'Short credentials shown in a bar at the bottom of the photo. Leave the list empty for no bar.'),
    { type: 'boolean', name: 'scrim', label: 'Dark band behind the text', description: 'Turn on for bright photos, so the text stays easy to read.' },
  ], { ctaHref: '#quote' }),
  block('about', 'About and services', [
    str('label', 'Small heading'), ...headingLines(), text('lede', 'Introduction'), image('image', 'Photo'), str('imageAlt', 'Photo description'),
    str('caption', 'Photo caption'),
    items('services', 'Services', 'title', [str('id', 'Link name', 'Links such as "#patios" jump to this row.'), str('title', 'Title'), text('description', 'Description'), str('href', 'Page this service links to (optional)')]),
    text('details', 'Closing note'), str('detailsLinkLabel', 'Link at the end of the closing note (optional)'), href('detailsLinkHref', 'Link'),
    str('cta', 'Button label'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('showcase', 'Design gallery (three photos)', [
    str('label', 'Small heading'), ...heading(), text('intro', 'Introduction'),
    str('video', 'Video (replaces the photos)', 'A video on the CDN, for example "/videos/name.mp4". Leave empty to show the three photos.'),
    image('videoPoster', 'Video poster picture', 'Shown before play. With one, the video is not downloaded until a visitor presses play.'),
    str('videoLabel', 'Video description', 'Read aloud by screen readers.'),
    items('cards', 'Gallery items', 'name', [
      { type: 'string', name: 'layout', label: 'Position', description: 'The layout fits one of each.', options: ['pool', 'patio', 'kitchen'] },
      str('name', 'Title'), str('category', 'Tags'), str('detail', 'Caption'), image('image', 'Photo'), str('alt', 'Photo description'),
    ]),
    str('cta', 'Button label'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('reviews', 'Reviews (three at a time)', [
    str('label', 'Small heading'), text('title', 'Heading', 'Press Enter to start a new line.'),
    items('reviews', 'Reviews', 'name', [str('name', 'Client name'), str('detail', 'Detail line'), text('quote', 'Review')],
      'Each review is shown with five stars. They rotate by themselves, three at a time.'),
    str('cta', 'Button label'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('process', 'Steps', [
    str('label', 'Small heading'), ...headingLines(), text('intro', 'Introduction'), str('cta', 'Button label'), href('ctaHref', 'Button link'),
    items('steps', 'Steps', 'title', [str('title', 'Title'), text('description', 'Description')]),
  ], { ctaHref: '#quote' }),
  block('quoteForm', 'Quote form', [], { anchor: 'quote' }),
  block('pageHero', 'Page opening: title and photo', [
    str('homeLabel', 'Breadcrumb home label'), str('eyebrow', 'Breadcrumb page name'), str('title', 'Heading, first line'),
    str('italicTitle', 'Heading, second line (accent color)'), text('introduction', 'Introduction'), str('ctaLabel', 'Button label'), href('ctaHref', 'Button link'),
    image('image', 'Photo'), str('imageAlt', 'Photo description'), str('scrollLabel', 'Scroll link label'), href('scrollHref', 'Scroll link'),
    { type: 'boolean', name: 'photoFirst', label: 'Show the photo above the heading on phones and tablets (optional)', description: 'Use on landing pages, so the photo is on screen when the page opens.' },
  ], { homeLabel: 'Home', ctaHref: '#quote', scrollHref: '#overview' }),
  block('overview', 'Overview with checklist', [str('label', 'Small heading'), str('title', 'Heading'), text('lede', 'Text'), strings('checklist', 'Checklist'), str('linkLabel', 'Link label (optional)', 'Shown under the checklist, for example the source of its figures.'), href('linkHref', 'Link'), str('ctaLabel', 'Button label (optional)'), href('ctaHref', 'Button link')], { anchor: 'overview', ctaHref: '#quote' }),
  block('feature', 'Photo and text band', [
    image('image', 'Photo'), str('imageAlt', 'Photo description'), str('eyebrow', 'Small heading'), str('title', 'Heading'), text('text', 'Text'),
    str('linkLabel', 'Link label'), href('linkHref', 'Link'),
  ], { linkHref: '#quote' }),
  block('collection', 'Photo collection', [
    { type: 'boolean', name: 'compact', label: 'Compact row', description: 'Three photos side by side with just a title each, for a short preview on a page like the home page.' },
    str('label', 'Small heading'), ...heading(), text('intro', 'Introduction'), str('linkLabel', 'Link label (end of the introduction)'), href('linkHref', 'Link'),
    items('photos', 'Gallery items', 'title', [
      {
        type: 'string', name: 'layout', label: 'Position',
        description: 'How the photo sits in the grid. Alternate wide or feature photos with pairs of portrait, portrait-offset, landscape-left and landscape-right photos to keep the rhythm.',
        options: ['feature', 'wide', 'portrait', 'portrait-offset', 'landscape-left', 'landscape-right'],
      },
      str('title', 'Title'), str('category', 'Tags'), text('description', 'Caption', 'Shown under the title. Also the photo\'s alt text when "Alt text" is empty.'),
      text('alt', 'Alt text', 'What the photo shows, for people who cannot see it. Describe only what is in the picture.'), image('image', 'Photo'),
      str('href', 'Page this photo links to (optional)', 'For example "/custom-pools/".'), str('linkLabel', 'Link label', 'For example "See custom pools". Shown under the caption when there is a link.'),
      str('position', 'Crop focus (optional)', 'Where the crop is anchored, for example "center top" or "60% center". Defaults to the center.'),
    ]),
  ]),
  block('callToAction', 'Call to action band', [
    str('label', 'Small heading'), ...heading(), text('text', 'Text'), str('button', 'Button label'), href('buttonHref', 'Button link'),
    str('callLabel', 'Phone label', 'Shown before the phone number from Site settings, with the first row of the footer hours. Leave empty to hide the phone line.'),
  ], { buttonHref: '/#quote' }),
  block('heading', 'Page title (blog style)', [str('label', 'Small heading'), ...heading(), text('intro', 'Introduction')]),
  block('postList', 'Blog article list', [str('readLabel', 'Article link label')], { readLabel: 'Read the article' }),
  block('panorama', 'Heading, wide photo and text', [
    ...headingLines(), image('image', 'Photo'), str('imageAlt', 'Photo description'), text('text', 'Text'), str('cta', 'Button label'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('spotlight', 'Heading, photo, text and button', [
    ...headingLines(), image('image', 'Photo'), str('imageAlt', 'Photo description'), text('text', 'Text'), str('buttonLabel', 'Button label'), href('buttonHref', 'Button link'),
  ], { buttonHref: '#quote' }),
  block('trust', 'Trust badge and statement', [
    image('badgeImage', 'Badge picture', 'Replaces the shield icon.'), str('badgeAlt', 'Badge picture description'), str('badgeLine1', 'Badge text, line 1'), str('badgeLine2', 'Badge text, line 2'), str('title', 'Heading'), text('text', 'Text'),
    str('cta', 'Button label'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('splitHero', 'Page opening: text, button and photo', [
    str('homeLabel', 'Breadcrumb home label'), str('eyebrow', 'Breadcrumb page name'), ...headingLines(), text('text', 'Introduction'),
    str('buttonLabel', 'Button label'), href('buttonHref', 'Button link'), image('image', 'Photo'), str('imageAlt', 'Photo description'),
  ], { homeLabel: 'Home', buttonHref: '#quote' }),
  block('faq', 'Questions and answers', [
    str('label', 'Small heading'), ...headingLines(),
    items('questions', 'Questions', 'question', [text('question', 'Question'), text('answer', 'Answer'), str('linkLabel', 'Link label (optional)'), href('linkHref', 'Link')]),
    str('cta', 'Button label'), href('ctaHref', 'Button link'),
    { type: 'boolean', name: 'collapsible', label: 'Collapsed answers', description: 'Shows the questions as a short list; a visitor opens an answer to read it. The text stays on the page.' },
    { type: 'boolean', name: 'twoColumns', label: 'Two columns on wide screens', description: 'For a long list of questions: the heading runs across the top and the questions sit in two columns.' },
  ], { ctaHref: '#quote' }),
  block('prose', 'Long text (policy page)', [
    items('sections', 'Sections', 'title', [str('title', 'Heading'), strings('lines', 'Text', 'One paragraph per line. Start a line with "- " to make it a bullet.'), str('linkLabel', 'Link label (optional)', 'Shown at the end of the section, for example its source.'), href('linkHref', 'Link')]),
    str('updated', 'Closing line', 'For example "Last updated: November 14, 2026".'),
  ]),
  block('areas', 'Service areas band', [
    str('label', 'Small heading (optional)'), str('title', 'Heading (optional)', 'Leave empty to use the service areas heading from Site settings.'), text('intro', 'Introduction (optional)'),
    str('linkLabel', 'Link label (optional)', 'Shown under the list. Leave empty to show the line under the service areas from Site settings.'), href('linkHref', 'Link'),
    { type: 'boolean', name: 'summaries', label: 'Show each area’s short line', description: 'The short line comes from Site settings, footer, service areas.' },
    str('exclude', 'Leave out this area page (optional)', 'For example "/service-areas/pool-service-cypress/" on the Cypress page, so the list shows the other areas.'),
  ], { anchor: 'areas', linkHref: '/contact/' }),
  block('inclusions', 'What’s included: list beside a photo', [
    str('label', 'Small heading'), text('title', 'Heading', 'Press Enter to start a new line.'),
    strings('paragraphs', 'Introduction', 'One paragraph per line.'),
    items('items', 'Included items', 'title', [str('title', 'Title'), text('description', 'Description')], 'Shown as a list that opens one item at a time. The first item starts open.'),
    image('image', 'Photo'), str('imageAlt', 'Photo description'),
    image('mark', 'Logo mark in the round stamp (optional)'), text('stamp', 'Round stamp text (optional)', 'Press Enter to start a new line. Leave empty for no stamp.'),
    text('caption', 'Caption beside the photo (optional)', 'Press Enter to start a new line.'),
    str('cta', 'Button label (optional)'), href('ctaHref', 'Button link'),
  ], { ctaHref: '#quote' }),
  block('services', 'Service tiles on the navy band', [
    str('label', 'Small heading'), text('title', 'Heading', 'Press Enter to start a new line.'), text('intro', 'Introduction'),
    items('items', 'Services', 'title', [
      str('title', 'Service name'), image('image', 'Photo'), str('imageAlt', 'Photo description'),
      str('href', 'Page this tile opens (optional)', 'For example "/weekly-pool-maintenance/". Leave empty and the tile opens a window with the text below.'),
      text('description', 'Window text', 'Shown in the window when the tile has no page.'), text('note', 'Window highlight', 'A short second paragraph under the highlight label.'),
    ], 'The first three tiles sit in one row on wide screens and the rest in a row of two.'),
    str('noteLabel', 'Highlight label in the window'), str('quoteLabel', 'Quote link label in the window'), href('quoteHref', 'Quote link'),
  ], { quoteHref: '#quote' }),
  block('difference', 'Why choose us: photo and reasons', [
    image('image', 'Photo'), str('imageAlt', 'Photo description'), str('label', 'Small heading'),
    text('title', 'Heading', 'Press Enter to start a new line.'),
    items('points', 'Reasons', 'title', [str('title', 'Title'), text('text', 'Text')]),
  ]),
  // The form's consent wording is fixed in src/lib/smsConsent.ts, so the section has no text fields of its own.
  block('smsOptIn', 'SMS sign-up form', [], { anchor: 'sms' }),
];

export default defineConfig({
  branch: 'main',
  clientId: process.env.TINA_CLIENT_ID,
  token: process.env.TINA_TOKEN,
  build: { outputFolder: 'admin', publicFolder: 'public' },
  media: { tina: { mediaRoot: 'images', publicFolder: 'public' } },
  schema: {
    collections: [
      singleton('settings', 'Site settings', [
        str('name', 'Business name'),
        image('logo', 'Logo'),
        image('ogImage', 'Link preview image', 'The photo shown when a page is shared in a message or on social media.'),
        str('phone', 'Phone (as shown)'),
        str('topbar', 'Top bar text', 'Short line in the navy bar above the header, beside the phone number. Leave empty for no bar.'),
        str('phoneHref', 'Phone link', 'The tel: link, for example tel:+18323044099.'),
        str('gtmId', 'Google Tag Manager ID', 'For example GTM-XXXXXXX. The tag is added to every page. Leave empty for no tag.'),
        group('address', 'Business address', [str('street', 'Street'), str('city', 'City'), str('region', 'State'), str('postalCode', 'ZIP code'), num('latitude', 'Latitude'), num('longitude', 'Longitude')]),
        str('foundingDate', 'Year the business started', 'For example "2016".'),
        strings('awards', 'Awards', 'One per line, as they should be written, for example "Best of Houzz 2020 (Service)". Used by search engines.'),
        links('nav', 'Main menu', 'Header and mobile menu.'),
        str('headerCta', 'Header button label'),
        str('menuCta', 'Mobile menu button label'),
        group('footer', 'Footer', [
          str('blurbLine1', 'Tagline, first line'),
          str('blurbLine2', 'Tagline, second line'),
          str('exploreTitle', 'Footer links heading'),
          links('nav', 'Footer links'),
          str('contactTitle', 'Contact column heading', 'Shown over the phone number, the quote link and the line under the service areas.'),
          str('areasTitle', 'Service areas heading'),
          text('areasNote', 'Line under the service areas', 'Shown under the service areas section, for example that you serve the Greater Houston area.'),
          items('areas', 'Service areas', 'name', [str('name', 'City'), str('href', 'City page (optional)', 'For example "/service-areas/pool-service-cypress/". The area becomes a link in the service areas sections and the footer. Leave empty for an area without its own page.'), str('summary', 'Short line (optional)', 'Shown under the city name on the service areas page.')]),
          str('hoursTitle', 'Hours heading'),
          items('hours', 'Hours', 'days', [str('days', 'Days'), str('time', 'Hours')]),
          str('copyright', 'Copyright name', 'Shown after © and the current year.'),
          str('tagline', 'Bottom line'),
          links('credits', 'Credit lines', 'Small lines at the very bottom of every page, one per line. Leave the link empty for plain text.'),
        ]),
        links('social', 'Social and review links', 'Shown in the footer and given to search engines (links with "review" in the label are left out of the search-engine description).'),
        group('quote', 'Quote form (every page)', [
          str('label', 'Small heading'),
          str('titleLine', 'Heading, first line'),
          str('titleEm', 'Heading, second line (accent color)'),
          text('intro', 'Introduction'),
          str('callLabel', 'Phone call label'),
          text('discount', 'Discount note'),
          strings('interests', 'Project choices', 'The "I’m interested in" list. The form and the server accept exactly these.'),
          str('submitLabel', 'Send button label'),
          str('submitPendingLabel', 'Send button label while sending'),
          text('note', 'Note under the button'),
          text('errorText', 'Error message', 'Use {phone} where the phone number should appear.'),
        ]),
      ]),

      {
        name: 'pages',
        label: 'Pages',
        path: 'content/pages',
        format: 'json',
        ui: {
          // The folder and file name are the address. City pages live in the service-areas folder; editors cannot add folders.
          allowedActions: { createNestedFolder: false },
          filename: { slugify: slugifyFrom('seoTitle') },
          defaultItem: () => ({ seoTitle: 'New page', blocks: [] }),
        },
        fields: [
          { ...str('seoTitle', 'Page title', 'Also the title in search results and browser tabs. The file name becomes the page address: "custom-patios" is /custom-patios/, and a page in the service-areas folder is under /service-areas/. The page named "home" is the front page: never delete it, or the site stops building.'), isTitle: true, required: true },
          text('seoDescription', 'Search description'),
          { type: 'boolean', name: 'noindex', label: 'Keep out of search results', description: 'For pages such as the thank-you page: search engines skip the page and it is left out of the sitemap.' },
          {
            type: 'object',
            name: 'blocks',
            label: 'Sections',
            description: 'Drag to reorder. Add, hide or delete sections to change the page. A page opens best with a hero, a page opening or a page title.',
            list: true,
            ui: { visualSelector: false },
            templates,
          },
        ],
      },

      singleton('blog', 'Blog article text', [
        str('backLabel', 'Back link label'),
        str('tocLabel', 'Contents heading'),
        str('ctaPrompt', 'Closing question'),
        str('ctaLink', 'Closing link label'),
        str('answerLabel', 'Quick answer heading'),
        str('takeawaysLabel', 'Key takeaways small heading'),
        str('takeawaysTitle', 'Key takeaways heading'),
        str('relatedLabel', 'Related articles small heading'),
        str('relatedTitle', 'Related articles heading'),
        str('updatedLabel', 'Label before the last updated date'), str('faqTitle', 'Heading above the questions'),
        group('author', 'Author box', [
          str('label', 'Small heading'),
          str('name', 'Name'),
          str('role', 'Role'),
          text('bio', 'Bio'),
          str('link', 'Link label'),
        ]),
      ]),

      {
        name: 'posts',
        label: 'Blog articles',
        path: 'content/posts',
        format: 'json',
        ui: { filename: { slugify: slugifyFrom('title') } },
        fields: [
          { type: 'datetime', name: 'date', label: 'Date', required: true, description: 'Only used to put the newest article first.' },
          { type: 'datetime', name: 'updated', label: 'Last updated', required: true, description: 'Shown on the article. Change it when you change the text.' },
          str('category', 'Category'),
          { ...str('title', 'Title'), isTitle: true, required: true },
          text('excerpt', 'Summary'),
          image('image', 'Photo'),
          str('imageAlt', 'Photo description'),
          str('seoTitle', 'Search title'),
          text('seoDescription', 'Search description'),
          items('sections', 'Sections', 'title', [
            str('id', 'Link name', 'Lowercase letters and dashes, unique in this article. Used by the contents list.'),
            str('title', 'Heading'),
            items('paragraphs', 'Paragraphs', 'text', [text('text', 'Paragraph')]),
            strings('bullets', 'Bullet list (optional)'),
            str('linkLabel', 'Link at the end of the section (optional)'), str('linkHref', 'Link', 'For example "/pool-equipment-repair/" or "/blog/cloudy-pool-water/".'),
          ]),
          text('intro', 'Introduction', 'The opening paragraph. Leave empty to open with the summary.'),
          text('answer', 'Quick answer (optional)', 'A short direct answer shown in a box under the introduction.'),
          strings('takeaways', 'Key takeaways (optional)'),
          items('faq', 'Questions', 'question', [text('question', 'Question'), text('answer', 'Answer'), str('linkLabel', 'Link label (optional)'), href('linkHref', 'Link')]),
          str('serviceLabel', 'Service link label (optional)', 'For example "Explore this service".'),
          str('serviceHref', 'Service page', 'For example "/weekly-pool-maintenance/".'),
        ],
      },
    ],
  },
});
