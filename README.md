# Island Time Pool Care

Astro website for [islandtimepoolcare.com](https://www.islandtimepoolcare.com): weekly pool service, repairs, leak detection and renovations in the Northwest Houston area. The site exists to get a homeowner to request a free quote or call.

Static pages served by the standalone Node adapter, page content stored as JSON in Git and edited in TinaCMS (drag to reorder sections, add, hide, delete). It ships as a Docker image that Coolify builds and runs on Contabo. Quote requests are emailed through Proton SMTP.

It started as a copy of the Island Life Custom Pools site, with the rules of the Site-Bootstrap-ADM template applied: site at the repository root, `/healthz` and `/build.json`, `SITE_URL` as a build variable, and no indexing until launch.

Use Node 24.19 and npm 11.9.

```sh
npm ci
cp .env.example .env
npm run dev          # http://127.0.0.1:4321
npm run dev:cms      # same, plus the editor at /admin
npm run check        # type check
npm run build
node scripts/test-site.mjs     # checks the built pages
node scripts/test-blocks.mjs   # stress-tests the page builder; builds twice
```

## Content

- `content/pages/*.json`: every page. The file name is the address (`weekly-pool-maintenance.json` is `/weekly-pool-maintenance/`, `home.json` is the front page); a page is a list of sections. Never delete `home`.
- `content/settings.json`: business name, logo, phone, menu, footer, social links, the quote form copy and its service choices.
- `content/posts/*.json` and `content/blog.json`: blog articles (none yet).
- `tina/config.ts`: the editor schema. After changing it, run `npx tinacms build --local --skip-cloud-checks` and commit `tina/tina-lock.json` (CI checks this).
- `src/sections/`: the design of each section type. `src/lib/blocks.ts`, `src/components/Blocks.astro` and `tina/config.ts` must list the same section types (`scripts/test-site.mjs` checks).
- Images are in `public/images` and served by this site.

A save in Tina rebuilds the site. If the build catches a mistake the live site keeps its previous version and Tina shows no error: read the latest deployment log in Coolify (an unknown section type, a link name used twice on a page, a page file name that is not lowercase letters, numbers and dashes, or a missing `home` page).

## Quote form

Posts to `/api/quote` and emails the lead through Proton SMTP. Runtime variables in Coolify: `SMTP_USER` (the address that owns the token), `SMTP_TOKEN`, `LEAD_TO` (comma-separated); `SMTP_HOST` and `SMTP_PORT` default to `smtp.protonmail.ch` and `587`. Without them the route returns 503 and the visitor sees the call-us message. Use a separate SMTP token for this site. After a send the visitor goes to `/thank-you/`. A hidden `website` field is the spam trap; reCAPTCHA v3 turns on when both the site key (Site settings) and `RECAPTCHA_SECRET` are set. The site launches only after a real lead email has arrived.

## Deploy

In Coolify: Dockerfile build pack, repository root as context, `/Dockerfile`, exposed port 3000 (the Dockerfile sets `HOST=0.0.0.0` and `PORT=3000`). Build variables: `SITE_URL` (the https address; the build stops without it), source commit available during build, and for the editor `TINA_CLIENT_ID`, `TINA_TOKEN`, `GITHUB_BRANCH=main` (without them there is no `/admin`). Check the home page, a missing page, `/healthz` and `/build.json` after deploying.

**Indexing:** every page is `noindex` and `robots.txt` disallows everything until the build variable `ALLOW_INDEXING=true` is set. Set it when the site goes live and the Duda site is switched off.

```sh
docker build --build-arg SITE_URL=https://www.islandtimepoolcare.com \
  --build-arg SOURCE_COMMIT="$(git rev-parse HEAD)" -t island-time-pool-care .
docker run --rm -p 127.0.0.1:3000:3000 island-time-pool-care
```

## License

The code is licensed under the [PolyForm Shield License 1.0.0](LICENSE). The business name, logo, colors and copy belong to Island Time Pool Care.
