// Starts the built site with security headers on every response.
// Astro's Node server cannot add headers to static pages, so its request handler is wrapped here.
import http from 'node:http';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { handler } = await import('./dist/server/entry.mjs');

const securityHeaders = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  // The Tina editor previews the site in a frame on the same domain.
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  // Scripts are left unrestricted so tags added in Google Tag Manager keep working.
  'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'; upgrade-insecure-requests",
};

const host = process.env.HOST;
const port = Number(process.env.PORT);

http
  .createServer((req, res) => {
    for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
    handler(req, res);
  })
  .listen(port, host, () => console.log(`Server listening on http://${host}:${port}`));
