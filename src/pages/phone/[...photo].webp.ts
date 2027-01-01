import path from 'node:path';
import type { APIRoute } from 'astro';
import { pages } from '../../lib/content';
import { phoneCrop } from '../../lib/phoneCrop';

// The phone-sized crop of every photo hero, made at build time from the photo chosen in the editor (see src/lib/phoneCrop.ts).
export function getStaticPaths() {
  const heroes = pages.flatMap((page) => page.blocks).filter((block) => block._template === 'hero' && !block.hidden && block.image && !block.video);
  return [...new Set(heroes.map((block) => String(block.image)))].map((src) => ({ params: { photo: src.slice(1) } }));
}

export const GET: APIRoute = async ({ params }) =>
  new Response(new Uint8Array(await phoneCrop(path.join('public', params.photo!))), { headers: { 'Content-Type': 'image/webp' } });
