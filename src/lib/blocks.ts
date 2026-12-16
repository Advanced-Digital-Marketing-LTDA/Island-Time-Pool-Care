// The section types an editor can put on a page. Tina's block list (tina/config.ts) and the renderer
// (src/components/Blocks.astro) must offer exactly these; scripts/test-site.mjs checks that they agree.
export const blockNames = [
  'hero', 'about', 'showcase', 'reviews', 'process', 'quoteForm',
  'pageHero', 'overview', 'feature', 'collection', 'callToAction', 'heading', 'postList',
  'panorama', 'spotlight', 'trust', 'splitHero', 'faq', 'prose', 'areas',
  'inclusions', 'services', 'difference', 'smsOptIn',
] as const;
export type BlockName = (typeof blockNames)[number];

export interface Block {
  _template: BlockName;
  hidden?: boolean;
  anchor?: string;
  [field: string]: unknown;
}

// Sections that sit under the transparent header. None: the navy logo needs the solid header on every page.
export const overlayBlocks: readonly BlockName[] = [];
// Sections built to open a page: they clear the fixed header themselves. Anything else gets a spacer.
export const clearsHeader: readonly BlockName[] = ['hero', 'pageHero', 'splitHero', 'heading'];
// Sections that other links point at by default (the header "Free quote" button goes to #quote).
export const defaultAnchors: Partial<Record<BlockName, string>> = { quoteForm: 'quote', areas: 'areas', smsOptIn: 'sms' };
// Sections that hold the quote form: the header and footer "Free quote" buttons jump to it.
export const quoteBlocks: readonly BlockName[] = ['quoteForm'];
