import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';
import { redirects } from './src/lib/redirects.mjs';

try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const site = new URL(process.env.SITE_URL || 'http://localhost:4321');

export default defineConfig({
  site: site.href,
  // Behind Coolify's proxy Astro only sees the internal host. Trusting X-Forwarded-Host for our own
  // domain keeps the form-post origin check from rejecting real visitors.
  security: {
    allowedDomains: [{ protocol: site.protocol.slice(0, -1), hostname: site.hostname, port: site.port || undefined }],
  },
  output: 'static',
  // The public key of a reCAPTCHA v3 site. It is built into the pages, so a changed key needs a new build. Without it the forms have
  // no spam check; a value that is not a site key stops the build.
  env: { schema: { RECAPTCHA_SITE_KEY: envField.string({ context: 'client', access: 'public', optional: true, startsWith: '6L', length: 40 }) } },
  // The old blog addresses now live under /blog/.
  redirects,
  adapter: node({ mode: 'standalone' }),
  build: { inlineStylesheets: 'always' },
  // Build the CSS for Safari 14 / Chrome 90 and up. Vite's default (recent browsers only) rewrites every `@media (min-width: 768px)` into
  // `@media (width >= 768px)`, which older phones and Macs ignore, so they lose all the responsive layout (margins, padding, columns).
  vite: { build: { cssTarget: ['chrome90', 'safari14', 'firefox88', 'edge90'] } },
  // Hero pictures are downloaded from the CDN and written next to the page at build time (see src/lib/lcpImage.ts).
  image: { domains: ['ilcpmedia.b-cdn.net'] },
  devToolbar: { enabled: false },
});
