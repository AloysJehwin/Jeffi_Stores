# A video entry

Each series file in `series/` exports an array of entries. `node check-content.mjs` checks them all.

## Fields

| Field | Required | What it is |
|---|---|---|
| `id` | yes | kebab-case, unique, at most 48 characters. Prefix by series: `feat-`, `steps-`, `biz-`, `india-`, `myth-`, `faq-`, `ba-`, `tip-`, `festive-`, `plat-`. |
| `series` | yes | `feature`, `steps`, `business`, `india`, `myth`, `before-after`, `tip`, `festive` or `platform`. |
| `title` | yes | The post title, at most 80 characters (YouTube adds `#Shorts`). |
| `template` | yes | One of the templates below. |
| `theme` | no | `sand`, `rose` (light), `gold`, `burgundy`, `band` (dark). Vary them across a series. |
| `eyebrow` | no | A short label above the hook, at most 30 characters: `For bakeries`, `Myth`, `Quick tip`. |
| `hook` | yes | The first 2 seconds, at most 48 characters and 8 words. Wrap one or two words in `*stars*` for the accent colour. |
| `beats` | yes | 3 or 4 beats. `text` at most 64 characters, burned in on screen. Template fields below. |
| `cta` | no | The line above `ecom.jeffistores.in` at the end, at most 32 characters. Default `Start your store`. |
| `duration` | no | 15 to 20 seconds. Default 17. |
| `formats` | no | Defaults by series (see `library.mjs`). `9x16` is always there. |
| `caption` | yes | One or two plain sentences for the post, at most 320 characters. The checker builds each platform's caption from it. |
| `captionHi` | no | The same caption in Hindi. |
| `hashtags` | no | Two or three topic hashtags; the series adds its own. |
| `facts` | yes | Ids from `facts.mjs` for every claim the video makes. |
| `numbersOk` | no | Numbers allowed on screen that no fact states. Use rarely, for counting words such as a tip's number. |
| `data` | per template | See below. Everything in `data` is mock-up content: made-up store names, products and prices. |
| `batch` | no | `1` for the first review batch. |
| `path` | no | A free tool page (`TOOL_PATHS` in `facts.mjs`, or `/tools`). The links and the Hindi caption point there instead of the home page. |
| `hold` | no | Why the video is held back. A held entry stays in its file but is left out of every render, check, doc and manifest until the reason is gone. |

## Rules

- Every claim comes from a fact in `facts.mjs`. A number in the title, hook, eyebrow, beats or caption must appear in one of the video's facts; the checker fails otherwise.
- No competitor is named. Integrations the product uses (Razorpay, Delhivery, Shiprocket, WhatsApp, Amazon, Flipkart, Myntra, AJIO, Google, Meta) may be named as integrations.
- No real people, customers, phone numbers or addresses. Mock-up names are invented stores and first names only.
- Plain words, short sentences, no emoji. Indian English: catalogue, colour.

## Templates and their data

| Template | What it shows | `data` | Beats |
|---|---|---|---|
| `steps` | Numbered steps on a gold thread | none | `{ title, text, icon }` |
| `checklist` | An app's features ticking in | `{ app: 'Coupons & discounts', icon }` | `{ text, icon? }` |
| `kinetic` | Pure kinetic type, beat by beat | none | `{ text }`; optional `big` (a word or a fact's number) |
| `myth-fact` | The myth struck out, the fact stamped | none | first `{ text }` is the fact; the others `{ text, icon? }` back it up |
| `before-after` | A messy manual card, wiped into the clean app | `{ before: { title, notes: [3–5 scribbles] }, after: { title, rows: [{ label, meta, pill, tone: 'ok' \| 'info' \| 'warn' }] } }` | 3 beats: the pain, the switch, the result |
| `storefront` | A phone: browse, product, checkout, order placed | `{ store, slug, kind, pay: 'upi' \| 'cod' \| 'card', products: [4 × { name, price }] }` | browse, product, pay, after the order |
| `chat` | A phone chat: messages and cards arrive | `{ title, label?, messages: [3–8 × { from: 'them' \| 'me', text } or { from: 'me', card: { kind: 'product' \| 'template' \| 'invoice' \| 'payment', title, sub, button } }] }` | spread over the messages |
| `invoice` | A GST document building line by line | `{ doc, seller, buyer, gst, interstate?, discount?: { label, pct }, items: [2–4 × { name, hsn, qty, rate }] }` | lines, tax split, (IGST if `interstate`), share |
| `parcel` | A shipment's route and status | `{ from, to, carrier, order }` | label, pickup, transit, delivered |
| `dashboard` | Admin dashboard: tiles, chart, alerts | `{ kpis: [3–4 × { label, value, prefix? }], alerts: [{ text, tone }] }` | `{ text, focus: 'kpis' \| 'chart' \| 'alerts' \| 'orders' }` |
| `scan` | A camera scanning a slip, label or shelf | `{ scans: [1–3 × { code: 'qr' \| 'barcode', kind: 'order' \| 'product' \| 'shelf', title, rows: [[key, value]], status? }] }` | one per scan, then a closing beat |
| `stat` | Big numbers counting up | none | `{ value: number, prefix?, suffix?, label }`; every value from a fact |
| `languages` | "Buy now" in all 9 languages | `{ phrase: 'buyNow' \| 'addToCart' }` (the translations are read from the repo) | `{ text }` |
| `festive` | A festive pattern, a coupon card and the prep list | `{ motif: 'mandala' \| 'diyas' \| 'colours' \| 'kolam' \| 'crescent' \| 'stars' \| 'rakhi' \| 'pookalam', coupon?: { code, line } }` | `{ text, icon }` |
| `app-wall` | The app grid filling in | `{ focus?: group key }` (the apps are read from the repo) | `{ text }` |

`kind` for `storefront` picks the product art: `kirana`, `fashion`, `saree`, `footwear`, `electronics`, `mobile`, `hardware`, `bakery`, `sweets`, `pharmacy`, `beauty`, `home`, `furniture`, `books`, `stationery`, `toys`, `sports`, `jewellery`, `spices`, `organic`, `pets`, `auto`, `gifts`, `handicraft`.

Icons are lucide names in kebab-case (`ticket-percent`, `truck`, `receipt`). `node build-icons.mjs` bundles the ones the library uses; the checker rejects any it could not find.
