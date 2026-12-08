import type { APIRoute } from 'astro';
import { robots } from '../lib/robots';

export const GET: APIRoute = ({ site }) => new Response(robots(site), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
