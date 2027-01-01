# Repository guidance

This is the Island Time Pool Care website (see `README.md`). Changes go through pull requests into `main`. Do not merge or deploy unless asked.

Only claim what the client's copy or the existing site already says; do not invent prices, ratings, reviews, credentials, service areas or photography. Images are in `public/images`; add only the client's own photos.

Frappe CRM, reCAPTCHA and Tina settings are Coolify variables; keep private values out of the repository. Use Node 24.19 and npm 11.9 with one lockfile and the standalone production command.

Before opening a pull request run `npm run check`, `npm run build`, `node scripts/test-site.mjs`, `node scripts/test-blocks.mjs`, `node scripts/test-forms.mjs` and `node scripts/test-phone-crop.mjs`. After changing the editor schema in `tina/config.ts`, refresh `tina/tina-lock.json` with `npx tinacms build --local --skip-cloud-checks`.

## Tests

Test core behavior, not examples.

- Test each function or feature on its own, over many generated inputs.
- Check invariants (rules that must always hold) and metamorphic properties (change one input, check that the result moves the right way).
- Never tie a test to one specific example, record, date, seed or exact output.
- Every test must fail when the behavior it covers is broken.
- Write a few tests that cover a behavior, not many that each cover one case.
