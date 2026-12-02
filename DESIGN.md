# Design

Inherited from the Island Life Custom Pools site (ruled lists instead of cards, one button system, square-cornered sections), recolored for Island Time Pool Care.

## Color
Tokens live in `:root` in `src/styles/index.css`.
- Navy `#03135E` (`--brand-ink`): text, dark bands, the primary button on light surfaces.
- Orange `#F5A623` (`--brand-orange`): the primary button on dark surfaces and the accent word in the hero headline.
- Teal `#0686B5` (`--brand-blue`): accents on large headings. White or navy text on this teal fails 4.5:1, so it is never small text.
- Derived from the three: a darker teal `#05729A` for accent text and hover, light tints for bands and hairlines.

## Typography
Montserrat (variable, self-hosted) for headings (700) and body (400).

## Shape and surfaces
One button system: 52px tall, 0.35em radius. Navy with white text on light surfaces (`.button--dark`), orange with navy text on dark ones (`.button--light`). The header is always solid white-cream because the logo is navy.

## Rules
- One label per intent: quote actions say "Get a free quote" (compact header says "Free quote").
- No invented facts, metrics, logos, awards or photography.
