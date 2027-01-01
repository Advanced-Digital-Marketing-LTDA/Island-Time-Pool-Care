# Island Time Pool Care

Astro website for [islandtimepoolcare.com](https://www.islandtimepoolcare.com): weekly pool service, repairs, leak detection and renovations in the Northwest Houston area. The site exists to get a homeowner to request a free quote or call.

Static pages served by the standalone Node adapter, page content stored as JSON in Git and edited in TinaCMS (drag to reorder sections, add, hide, delete). It ships as a Docker image that Coolify builds and runs on Contabo. Quote requests and SMS sign-ups go to Frappe CRM as leads.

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
node scripts/test-forms.mjs    # runs the form endpoints against a stand-in Frappe CRM; needs a build with RECAPTCHA_SITE_KEY set
node scripts/test-phone-crop.mjs # checks the phone-sized hero crop over random photos and screens
```

## Content

- `content/pages/**/*.json`: every page. The file name is the address (`weekly-pool-maintenance.json` is `/weekly-pool-maintenance/`, `service-areas/pool-service-katy.json` is `/service-areas/pool-service-katy/`, `home.json` is the front page); a page is a list of sections. Never delete `home`.
- `content/settings.json`: business name, logo, phone, menu, footer, social links, the quote form copy and its service choices.
- `content/posts/*.json` and `content/blog.json`: blog articles (none yet).
- `tina/config.ts`: the editor schema. After changing it, run `npx tinacms build --local --skip-cloud-checks` and commit `tina/tina-lock.json` (CI checks this).
- `src/sections/`: the design of each section type. `src/lib/blocks.ts`, `src/components/Blocks.astro` and `tina/config.ts` must list the same section types (`scripts/test-site.mjs` checks).
- Images are in `public/images` and served by this site. The build also makes a phone-sized crop of the home hero photo (`src/lib/phoneCrop.ts`), so phones do not download the sides they never show.

A save in Tina rebuilds the site. If the build catches a mistake the live site keeps its previous version and Tina shows no error: read the latest deployment log in Coolify (an unknown section type, a link name used twice on a page, a page file name that is not lowercase letters, numbers and dashes, or a missing `home` page).

## Quote form

Posts to `/api/quote`, which creates a CRM Lead in Frappe CRM (source Website) with a note holding the service, ZIP code and message, and a second note with the consent record when the visitor chooses text messages. The SMS sign-up page (`/sms-opt-in/`) posts to `/api/sms-opt-in`, which creates a lead whose note is the consent record. Runtime variables in Coolify: `FRAPPE_URL` (Island Time's CRM site, `https://itpc.crm.advanceddigitalmarketingltda.com`), `FRAPPE_API_KEY` and `FRAPPE_API_SECRET` (an API user's keys, with permission to create CRM Lead and FCRM Note). Without them the routes return 503; if Frappe refuses, they return 502. Either way the visitor sees the error message and nothing is sent anywhere else. After a send the visitor goes to `/thank-you/`. A hidden `website` field is the spam trap; reCAPTCHA v3 turns on when both `RECAPTCHA_SITE_KEY` (the public key, a build variable) and `RECAPTCHA_SECRET` (runtime) are set. The site launches only after a real lead has arrived in the CRM.

## Pool quote page

`/pool-quote/` is a step-by-step quote page for ads (pool type, water, ZIP code, then first name and mobile number). It is not in the menu, the sitemap or search. Its facts, reviews and served ZIP codes are in `content/pool-quote.json`; adding a ZIP code there also needs its outline in `src/data/service-zip-shapes.json` (US Census ZCTA boundaries) for the map. It posts to `/api/pool-quote`, which creates a CRM lead and then, if the visitor ticked the transactional messages box, texts them through Twilio, asking for a YES. The page has the same optional consent boxes as the quote form, and each opt-in that passes reCAPTCHA is saved as an "SMS opt-in consent" note on the lead. Runtime variables in Coolify: the Frappe ones above, plus `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and `RECAPTCHA_SECRET`, with `RECAPTCHA_SITE_KEY` as a build variable. The lead is always saved first and needs only the Frappe variables: without them the route returns 503, if Frappe refuses it returns 502, and either way the visitor is told it did not go through. A text needs the visitor's consent, the Twilio variables and a passed reCAPTCHA; when it cannot be sent, the lead gets a "No text sent: call this lead" note and the visitor is asked to call. A request that does not pass reCAPTCHA (it failed, or the check is not set up) is saved with that written in its note, up to 10 an hour per address. Texts are capped at 2 a day per number, 10 an hour per address and 100 a day in all (`LIMITS` in `src/pages/api/pool-quote.ts`). The YES replies arrive at the Twilio number, so set where that number forwards incoming messages in Twilio.

## Deploy

In Coolify: Dockerfile build pack, repository root as context, `/Dockerfile`, exposed port 3000 (the Dockerfile sets `HOST=0.0.0.0` and `PORT=3000`). Build variables: `SITE_URL` (the https address; the build stops without it), `RECAPTCHA_SITE_KEY` (the public reCAPTCHA v3 key; the build stops if the value is not one), source commit available during build, and for the editor `TINA_CLIENT_ID`, `TINA_TOKEN` (without them there is no `/admin`). Check the home page, a missing page, `/healthz` and `/build.json` after deploying.

```sh
docker build --build-arg SITE_URL=https://www.islandtimepoolcare.com \
  --build-arg SOURCE_COMMIT="$(git rev-parse HEAD)" -t island-time-pool-care .
docker run --rm -p 127.0.0.1:3000:3000 island-time-pool-care
```

## License

The code is licensed under the [PolyForm Shield License 1.0.0](LICENSE). The business name, logo, colors and copy belong to Island Time Pool Care.
