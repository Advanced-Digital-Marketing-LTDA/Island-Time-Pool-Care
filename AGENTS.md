# Repository guidance

This is the Island Time Pool Care website (see `README.md`). Changes go through pull requests into `main`. Do not merge or deploy unless asked.

Only claim what the client's copy or the existing site already says; do not invent prices, ratings, reviews, credentials, service areas or photography. Images are in `public/images`; add only the client's own photos.

Frappe CRM, reCAPTCHA and Tina settings are Coolify variables; keep private values out of the repository. Use Node 24.19 and npm 11.9 with one lockfile and the standalone production command.

Before opening a pull request run `npm run check`, `npm run build`, `node scripts/test-site.mjs`, `node scripts/test-blocks.mjs` and `node scripts/test-forms.mjs`. After changing the editor schema in `tina/config.ts`, refresh `tina/tina-lock.json` with `npx tinacms build --local --skip-cloud-checks`.

## Tests

Test core mechanics, not scenarios. Test each mechanic in isolation with invariants (rules that always hold) and metamorphic properties (change one input, check the direction of the result) over generated inputs. Never assert on one named scenario, date, seed or exact outcome. Every test must fail when its mechanic is broken.
