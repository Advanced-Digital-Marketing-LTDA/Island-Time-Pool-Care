# Design

The Island Time design: navy and aqua with a sunset gradient, rounded photos, pill buttons. The design layer is `src/styles/theme.css`, loaded after `app.css`; it restyles the shared sections without changing their markup.

## Color
Tokens live in `:root` in `src/styles/theme.css`.
- Navy `--p-navy` and deep navy `--p-navy-deep`: headings, the top bar, the footer, the navy button.
- Aqua `--p-aqua`, `--p-aqua-dark` and `--p-aqua-pale`: small labels, rules, links and soft fills.
- Sunset to sun gradient (`--sunset-gradient`): the main button, the quote band and the closing band of inner pages.
- Navy gradient (`--navy-gradient`): the services band and the title band of inner pages.
- Paper `--p-paper` for page backgrounds, ink `--p-ink` and `--p-ink-soft` for body text.

## Typography
Montserrat (variable, self-hosted) for headings, labels and buttons; Source Sans (self-hosted, 400/600/700) for body text. Hero and page titles are heavy (800); the hero title is uppercase with the accent line in sun yellow.

## Shape and surfaces
Pill buttons, 52px tall: the sunset gradient with navy text is the main action; navy with white text is the quieter one. Wherever a quote button sits, the phone number beside it is an outlined pill of the same height, so calling and asking for a quote carry equal weight. Photos and cards round at 18px or 28px, on every page (inner heroes, feature photos and guide cards too). The fixed header is a navy top bar (text and phone number) over a white bar with the logo, menu and quote button.

## Sections built for this design
- `inclusions`: heading, paragraphs and a one-open-at-a-time list beside a framed photo with a round stamp.
- `services`: unnumbered photo tiles on the navy band; a tile links to its page or opens a window with the service text and a quote link.
- `difference`: a rounded photo beside a ruled list of reasons.

## Rules
- Headings on light surfaces are navy at weight 750 (page titles 800); accent words are aqua dark.
- One label per intent: quote actions say "Get a free quote" (compact header says "Free quote").
- No invented facts, metrics, logos, awards, reviews or photography.
