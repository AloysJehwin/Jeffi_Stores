# Store previews

A shop sees its own store before it signs up or pays: its name, its colours and a few products in a ready-made design,
on a link nobody can guess. Making one costs nothing: no AI, only our designs, example products and free library photos.

**Making a preview contacts nobody.** Whoever sends the link asks `docs/SHOP_CONTACT_RULES.md` first.

## Make one

| From | How |
|---|---|
| The console | Workflows, Shops: "Make a preview" on a listed shop. Or Workflows, Store previews: "New preview" for any shop. |
| The admin API | `POST /api/admin/ecom/outreach/store-previews` (scope `ecom_outreach:write`); answers `{ id, url, filling, expiresAt }`. |
| Code | `makePreview(input, actor)` in `controller-service/src/lib/store-preview/store.ts`. |
| A workflow | The step "Make a store preview" (`store.preview`); "Store preview by email" is ready-made with it ([`SHOP_EMAILS.md`](SHOP_EMAILS.md)). |
| A call, a chat | `previewFromWords(words, actor)` in `words.ts` beside it: see below. |

The inputs are plain values, so a step can fill them from its trigger:

| Input | |
|---|---|
| `name` | The shop's name. Needed. |
| `trade` | One of the trades in `lib/outreach/shops/model.ts`. Needed: it picks the design and the examples. |
| `country` | Needed, and open for sign-up. It sets the currency of the prices. |
| `city` | Under the name, and in the sign-up form later. |
| `language` | The language of the bar around the preview. The pages themselves are in English. |
| `colours` | "maroon and gold" or "#7b1e3a", the main colour first. Left out, the design keeps its own. |
| `products` | Up to 24: name, price, category, description, picture. From 8 on there are no examples beside them. |
| `logo`, `picture` | Only from our own media host; any other address is left out. |
| `theme` | A ready-made design such as `minimalist.ocean`. Left out, the trade picks it. |
| `source`, `sourceRef` | Where the shop comes from (`shop_list`, `contact`) and its id there. One preview per shop: made again, it keeps its link. |

`makePreview` refuses with a `PreviewError`: `name` (none given), `country` (no sign-up from there), `removed` (the shop said no on
any channel, was taken off the list, or removed its preview before).

## From words said or typed

`previewFromWords` takes what a shop says of itself and answers `{ ok: true, url, token, ownProducts, expiresAt }`, or
`{ ok: false, error }` with one of the refusals above or `trade`: nobody can tell from the words what they sell, so ask.

- `category` and `sells` in English words: "textile shop", "cotton sarees", "silk saree 4500". The trade is read from them
  (`lib/outreach/shops/trade-words.ts`); a number at the end is the price.
- With `source` and `sourceRef` later words add to earlier ones on the same link: products add up, one named again gets the
  new price, new colours or another trade choose the design again.

`previewStanding({ source, sourceRef, sentAt, reminders })` tells the state, the link while it works, and the next message
with its time: one day after the link if nobody opened it, three if somebody did, a last one on day seven. Never more than
two, and none after a yes or a no.

What an agent may say about a store, its price, our share of the sales and the offer that runs now comes from the settings:
`storeFacts()` and `storeLines()` in `lib/outreach/shops/store-facts.ts`.

## What the shop sees

- `https://ecom.../store-preview/<token>`: the name and the first products on the first screen, then shelves, categories,
  search and product pages.
- Nothing is made up: no reviews, brands, offers, crossed-out prices or services, sizes only for clothes, no cart and no
  checkout. A button that needs the real store says so.
- A bar at the bottom in the shop's language: that this is a preview made by us with example products, "Make this my
  store", and a sheet with "Remove".
- Shared in a chat, the link shows a drawn picture of the shop front that says it is a preview.
- Search engines don't list it, other sites don't get to see the address, and it is left out of our visitor statistics.

"Make this my store" leads through the sign-in to the sign-up form and fills only fields that are still empty. The look
isn't applied: designs are chosen, and paid or covered by a coupon, in the sign-up.

"Remove" deletes the content at once. If we know which shop it is, it also counts as a no to all contact: the shop leaves
the list and its number is suppressed. Staff deleting a preview is no opt-out.

## States

| State | Meaning |
|---|---|
| `made` | Nobody opened it. |
| `opened` | Counted once per visit, by the visitor's browser. Staff open it with `#staff`, which isn't counted. |
| `taken` | An owner made it their store. |
| `ended` | 30 days after it was made the link stops. 30 days later it is deleted, unless an owner took it. |
| `removed` | By the shop itself. Its name, look and products are gone; its id in our list stays, so it gets no second one. |

## Where things are

- `controller-service/src/lib/store-preview/`: `store` (the table), `look` (design and colours), `catalog` and `examples`
  (products), `pictures` (free photos, found after the answer and used again), `design` and `pages` (what of a design is
  shown), `take` (the sign-up form), `words` (from a call or a chat, and the reminders), `refusal` (a no, both ways).
- `controller-service/src/app/(store-preview)/`: the public page, its picture and "Make this my store".
- `controller-service/src/app/(controller)/controller/workflows/previews/`: the console page.
- Table `store_previews` in `controller-service/database/control-plane/`. Its foreign key to `owners` reaches production
  through a migration: a release runs `manual.sql` before it creates new control-plane tables.

## Not there yet

- Uploading a logo or product photos in the console, and reading products from a photo, a sheet or Instagram.
- The agent's tool that calls `words.ts`, and the WhatsApp messages that carry the link.
- The previewed look first in the sign-up's design gallery.
