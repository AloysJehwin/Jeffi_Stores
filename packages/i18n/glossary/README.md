# Glossaries

`<code>.json` fixes how `scripts/i18n-translate.mjs` renders terms in one language: a flat JSON object from an English
term to its rendering. Give a term its own text to keep it in English:

```json
{ "Showcase": "Showcase", "GST": "GST" }
```

Each batch's prompt carries only the terms its English uses, matched as whole words in any case. People write these
files; the script only reads them. A malformed file stops the script before it calls the gateway.
