# WhatsApp template library

Ready-made WhatsApp templates for future use cases, in English and ten Indian languages. They are NOT in
`seed/catalog.ts`: a store's Meta sync never submits them and `/system-templates/install` never copies them. A
template goes live only when someone picks it and submits it (`scripts/submit-wa-library.ts`, dry run by default).

Meta's limits decide how many can be live: 250 templates per WhatsApp account, 6,000 once the business is verified,
100 new templates per hour. Each language copy is its own template.

## Files

- `en/<domain>.json`: an array of English templates. Every slug starts with `<domain>/`.
- `<locale>/<domain>.json`: `{ "<slug>": { "body": "...", "buttons": ["..."] } }`, one entry per English slug.
  `buttons` is present only when the English entry has buttons, with the same count and order.
- Locales: `hi bn gu kn ml mr pa ta te ur`.

```json
{
  "slug": "orders/partial_shipment",
  "name": "Partial shipment",
  "use_case": "Part of a multi-item order ships before the rest.",
  "audience": "customer",
  "meta_category": "UTILITY",
  "body": "Hi {{1}}, part of your order {{2}} has shipped. The remaining items will follow in a separate parcel.\n— from {{brand_name}} team",
  "samples": { "1": "Priya", "2": "JS-10234" },
  "buttons": { "type": "url", "label": "Track order" },
  "tags": ["orders"]
}
```

- `audience`: `customer`, `owner` (a store owner, from the platform), `team` (staff) or `lead`.
- `meta_category`: `UTILITY` (about one order, booking or account the person already has; no promotion at all) or
  `MARKETING`. No `AUTHENTICATION`: Meta fixes that text.
- `buttons` (optional): `{ "type": "url", "label": "..." }` adds one link button on the short-link host, filled per
  send; `{ "type": "quick_reply", "labels": ["Yes", "No"] }` adds up to 3 reply buttons.

## Rules (`npm run wa:library:check` enforces them)

- Variables are `{{1}}`, `{{2}}`, … in order, plus `{{brand_name}}`. Every number has a sample.
- English bodies end with `\n— from {{brand_name}} team`; translations end with that line in their language, keeping
  `{{brand_name}}`.
- No variable at the start or end of the body, at most 1024 characters, and at least 3 words per variable, counting
  `{{brand_name}}` as one. No two variables side by side with only spaces between them.
- Button labels at most 25 characters in every language.
- A translation keeps exactly the English variables.
- No slug or body repeats one in the library or the catalog (Meta rejects duplicate content).
