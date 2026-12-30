# Glossaries

`<code>.json` fixes how `infra/scripts/i18n-translate.mjs` renders terms in one language: a flat JSON object from an English
term to its rendering. Give a term its own text to keep it in English:

```json
{ "Showcase": "Showcase", "GST": "GST" }
```

Each batch's prompt carries only the terms its English uses, matched as whole words in any case, in the singular, plural
or past ("batches", "dispatched"). The six files hold the same terms. People write these files; the script only reads
them. A malformed file stops the script before it calls the gateway.

`senses.json` says what a rendering is for where the English word has a second meaning, and the prompt passes it on:
`"plan" as "Tarif" where it means the subscription a store pays for`. Give such a term its sense there, once for all
languages, or leave it out: a word whose meanings are equally common ("Share", "Lead") is told apart by the places the
script sends with it.

A key starting with `$` is not a term. `"$style"` says how the language addresses the reader (German "Sie", French
"vous", Spanish "tú", Brazilian Portuguese "você", Indonesian "Anda", plain Modern Standard Arabic); it goes into every
prompt for that language. Terms are rendered "inflected as the sentence needs", so a noun keeps its case and a verb
its form.

Check what a run would send and cost, without calling anything:
`node infra/scripts/i18n-translate.mjs --dry-run --locales de --namespaces storefront,checkout` (characters, batches and a rough
price per language; languages from outside India are translated from a store abroad's English, `messages/en/intl`).
