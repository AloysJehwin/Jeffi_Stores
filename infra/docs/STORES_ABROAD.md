# Stores outside India

Status: built, December 2026. Sign-ups from abroad are open (`INTL_SIGNUPS_ENABLED`), and staff approve each store. Indian stores work as before.

A store abroad is an ordinary tenant with another **region**. Code asks the region; it never assumes India.

## A store's region

Country, currency, time zone, tax regime, the month its financial year starts and, when it charges a tax of its own, whether its prices include it.

- The control plane keeps the region on the `tenants` row. Provisioning copies it to the store's `site_settings`: `store_country`, `store_currency`, `store_time_zone`, `tax_regime`, `store_fy_start_month`, `prices_include_tax`.
- The contract is `infra/shared/i18n/src/store-region.ts`. A missing or invalid value reads India's, so a store that never set a region sees no change.
- Staff change it on the controller's store page (`RegionCard.tsx`, `controller-service/src/lib/region/set-store-region.ts`). The first order, invoice or payment locks country and currency.

| Where | How to read it |
|---|---|
| Server | `getStoreRegion()` from `@/lib/region/store-region-server` (cached for 30 s), `getStoreFormatters()` |
| Browser | `useStoreConfig().region`, `useStoreIsIndia()`, `useStoreFormatters()` |
| SQL | `(SELECT public.store_country())`, `(SELECT public.store_currency())`, `(SELECT public.store_tz())`; always inside a `SELECT`, so it runs once per query |
| document-service | `document-service/src/lib/store-region.ts` |
| Phone app | `mobile-service/client/src/stores/regionStore.ts` |

## What only an Indian store gets

`infra/shared/store-core/src/lib/region/country-policy.ts` holds the lists: scopes, Site Controls switches, carriers and setup steps. Plan scopes, site controls, the setup guide and the admin menu read them, so a screen doesn't test the country itself for what a store may do.

- GST, Delhivery, Shiprocket, the Indian marketplaces and their ads, Razorpay, UPI, cash on delivery and subscriptions are India's.
- `NOT_YET_INTL_SCOPES`: Google Ads, Meta ads, Merchant Center and the WhatsApp inbox. Take a scope out once its screens have been checked on a store abroad.
- Digital products come back once the store takes an online payment (`ONLINE_PAYMENT_FLAGS`).
- Menu entries carry `indiaOnly` or `abroadOnly` (`infra/shared/store-core/src/lib/admin/nav.ts`).

## Money, days and words

- Money is shown through the formatters above and rounded with `roundStoreMoney` (`infra/shared/store-core/src/lib/orders/store-money.ts`). Amounts for a payment provider go through `toMinorUnits`. `npm run check:store-money` refuses a new `₹`, `INR` or `en-IN`.
- An amount somebody types is read with `readTypedAmount` ("913,20" and "1,234.50" alike; null means ask again) and a field is filled with `typedAmount`, both in `infra/shared/i18n/src/amount.ts`.
- A day is the store's own day: `store_tz()` in SQL, the helpers in `infra/shared/i18n/src/tz.ts` in code. `npm run check:store-time` refuses a new Indian time zone.
- English outside India is written as the store's country writes it: "26 Dec 2026, 07:06" in Germany, "Dec 26, 2026, 7:06 AM" in the US. The formatters above do it. A direct `formatDate()` or `intlTag('en')` takes `region.country` beside the time zone, and never `hour12`.
- A calendar shows its weekdays in the order of `calendarWeek(country)` (`infra/shared/i18n/src/countries.ts`). An empty date field that shows how a date is written takes `<DatePicker showFormat>` or `dateHint(locale)`, never a typed "dd/mm/yyyy".
- An address is stored with its country in English ("Germany"). Show it with `countryLine(address, locale)` (`infra/shared/store-core/src/lib/site/address-lines.ts`): "Deutschland" on the German pages.
- What a file may still keep, with the reason, stands in `infra/scripts/store-locale-allowlist/`. The lists only shrink.
- The platform's own prices stay in rupees everywhere: `formatPlatformMoney()`.
- English that reads differently abroad ("postal code", "tax ID") lives in `infra/shared/i18n/messages/en/intl/<namespace>.json`, those keys alone.
- Starter content (themes, site packs, section templates, slides) is written for India. A store abroad gets it through `lib/site/abroad-words.ts`; `site-abroad-words.test.ts` fails when a new text brings an Indian phrase that isn't in that list.

## Languages

- `infra/shared/i18n/src/config.ts` gives each language a status. `live`: offered everywhere and indexed. `beta`: offered to stores abroad only, with `noindex` and outside the sitemap. `hidden`: nowhere.
- `storeLocaleChoices(country)` is what an owner may choose from. An Indian store sees English and India's languages.
- `staffLocaleChoices(country)` is what staff, business buyers and the owner may read their own pages in (`lib/i18n/app-locales.ts`): abroad the beta ones too, in an Indian store the live ones.
- To make a beta language live: a person reads its texts (`infra/shared/i18n/review/<code>.json` lists the machine's), then its status changes.
- Interface texts: `infra/scripts/i18n-translate.mjs` and `infra/shared/i18n/glossary/README.md`. Product texts are translated from the store's own language (`content_locale`).
- **Right to left.** Use the logical classes (`ps-`, `me-`, `text-start`, `start-0`); `npm run check:rtl` refuses the others. Wrap numbers, codes, phones and emails in `<Ltr>`, addresses and names in `<bdi>`; where only text goes, use `ltrText` and `ownWayText` from `@jeffi/i18n`. A cut text (`truncate`) needs nothing. Arrow keys and scrolling go through `infra/shared/store-core/src/lib/shared/reading-direction.ts`. Mails: `infra/shared/mail-shell/src/rtl.ts`. Papers: `infra/shared/i18n/src/pdf-rtl.ts`.
- Papers in another script need its Noto Sans files (`DOCUMENT_FONTS_DIR` or `DOCUMENT_FONTS_URL`). Without them they are printed in English.

## Paying the store

- **By hand:** PayPal, SEPA, bank transfer, PromptPay, Pix and others (`infra/shared/store-core/src/lib/payments/manual-methods/`). Payee details are checked per method, and a QR code is drawn where the country has one. The shopper sends a reference and a screenshot; staff confirm on the order.
- **By card or PayPal, through the store's own account:** `lib/payments/stripe/` and `lib/payments/paypal/`, off until their switches are on. The owner enters the keys in Site Controls → Payments; saving tests them and registers the webhook.
- A store abroad is never paid through the platform's accounts. The Razorpay, UPI and cash on delivery routes refuse it.
- **Giving money back and asking for more:** staff refund a payment made by hand themselves. When a changed order becomes dearer, nothing collects the difference outside rupees yet (`CANNOT_COLLECT` in `lib/orders/adjustments.ts`): staff turn off "Settle payment" or ask for a new order.

## Shipping and tax

- **Zones** (`shipping_zones`, `infra/shared/store-core/src/lib/shipping/zones.ts`): countries or postcodes, a price or weight bands, days. The first zone that takes an address prices it; an address no zone takes isn't delivered to.
- **Tracking:** links for foreign carriers in `manual-carriers.ts`; automatic updates with the store's own Ship24 key (`lib/shipping/aggregators/`).
- **Tax:** `tax_regime` is `none` or `simple`. With `simple` the owner keeps rates per country and state (`tax_rates`, Settings → Taxes). We suggest usual rates (`lib/tax/rates.ts`); the owner confirms them. Orders, counter sales and quotations keep what they charged in `tax_lines`.
- **Beside a price** stands what `priceNote` (`infra/shared/i18n/src/store-region.ts`) says: that it holds the tax, or that checkout adds it. In Europe also that delivery is extra, linked to the shipping policy, while one active zone costs something (`deliveryIsExtra`, `lib/shipping/zones-load.ts`); never for digital products.

## Messages

Email always works. SMS and WhatsApp reach a store abroad's customers only with a number that staff bound to it, and only in the countries that sender lists. Prices per country are in `infra/shared/pricing/src/abroad.ts`. See [MESSAGING_NUMBERS.md](MESSAGING_NUMBERS.md).

## Law

`infra/shared/store-core/src/lib/legals/` writes a store's legal pages from its country. `isEuropeanStore()` (EU, EEA, UK) adds what those countries ask for:

- the withdrawal button and form (`withdrawal_requests`), and at least 14 days to return;
- "Order and pay" on the button, and the contract's details in the order email;
- nothing stored in the browser and nothing fetched from Google before the visitor agrees;
- an optional birth date;
- on the product page no number of days for faulty goods, no guarantee and no "100% Genuine": the tile says that the store repairs or replaces them and that the buyer's legal rights apply. A warranty the store enters on the product is shown.

Stores in the EU show their phone number on the legal pages, and nowhere else.

Some of these countries require certified till software for cash takings, and the counter sale is not certified. A store in Europe sees a line above the sale form that asks the owner to check with a tax adviser before taking cash there.

## Signing up

- `controller-service/src/lib/region/signup-countries.ts`: `SIGNUP_ALLOWLIST` may sign up, other countries join the waitlist, `SIGNUP_BLOCKLIST` is refused.
- Identity papers and tax IDs per country: `controller-service/src/lib/kyb/intl.ts`. Staff approve. Payment starts optional. A rejected application is approved again once its corrections are in.
- Before sign-up the country is unknown: the ecom site's HTML is India's, and `useVisitorAbroad()` (`_visitor/Visitor.tsx`) swaps the words for a visitor whose clock is elsewhere.

## The owner's console

- Payouts, Ledger, Delivery and Licences are India's: a store abroad has no menu entry for them, and their addresses lead to the overview (`requireIndia()` in `controller-service/src/lib/ecom/require-store.ts`).
- Dates name the store's time zone. The platform's own bills and renewal days stay on Indian time.
- The SMS and WhatsApp add-on is offered once staff have bound a number of the store's own.

## Switches

| Switch | Values | Where | What it opens |
|---|---|---|---|
| `INTL_SIGNUPS_ENABLED` | `true` | The controller's environment (on in `infra/deploy/k8s/platform/40-controller-service.yaml`), or `platform_infra` row `intl_signups_enabled` | Sign-ups from the allowlist |
| `INTL_BILLING_ENABLED` | `true` | The controller's environment, or `platform_infra` row `intl_billing_enabled` | Owners abroad pay the platform by card |
| `STRIPE_PAYMENTS` | `off`, `test`, `live` | The stores' vault entry | Card payments through a store's own Stripe account |
| `PAYPAL_PAYMENTS` | `off`, `sandbox`, `live` | The stores' vault entry | PayPal payments through a store's own account |

Without a setting each is off. A `platform_infra` row wins over the environment and needs no release. The vault entry is read when a pod starts, so roll the stores out after changing it.

Before `INTL_BILLING_ENABLED` goes on: a business abroad that wants only a Showcase gets a workspace of India, billed in rupees. The country picked on the pricing page has to come along through `/signup?service=showcase` and `/onboard/showcase` to `ensureShowcaseWorkspace()`, and the agents then name that country's prices (`spokenPrice(id, prices)`).

## Adding a country

1. It stands in `infra/shared/i18n/src/countries.ts`, with a currency the stores support (two decimals or none).
2. Address lines: `infra/shared/store-core/src/lib/shared/address-formats.ts`. Phones: `infra/shared/store-core/src/lib/shared/phone.ts`.
3. Identity papers and tax ID: `lib/kyb/intl.ts`.
4. The law its legal pages name: `lib/legals/international.ts`.
5. Optional: usual tax rates, message prices, a QR code for its bank transfers.
6. Add it to `SIGNUP_ALLOWLIST`.

## Trying it

- The test box has a German store: `test-store abroad up` ([infra/deploy/test-store/README.md](../deploy/test-store/README.md)). Pictures of it: `node infra/scripts/razer/run.mjs shots … --abroad`; of any page from right to left: `--mirrored`.
- In a test, mock `getStoreRegion()` or `useStoreConfig()` with a German region. `storeAbroad()` from `infra/shared/store-core/tests/helpers/next-intl.ts` switches the texts.
