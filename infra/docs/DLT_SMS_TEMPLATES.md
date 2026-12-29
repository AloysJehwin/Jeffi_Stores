# DLT SMS templates (Airtel DLT, PE 1001412319353682317)

Status (2026-12-13, read in the portal):
- **Registered (10), 0 pending.** Seven are on catalog slugs (`dltTemplateId` in `messaging-service/seed/catalog.ts`), and each catalog body is the approved text word for word:
  - otp/verify: **1077026570013983300** (Transactional). `{#numeric#} is your verification code. It is valid for 10 minutes. Do not share this code with anyone. - Jeffi Stores`
  - otp/login: **1077377920014407072** (`jeffis_otp_login_v2`, Transactional). `{#numeric#} is the OTP to sign in to your account. It is valid for 10 minutes. Do not share this code with anyone. - Jeffi Stores`
  - delivery/eta: **1077288850014386704** (`_v2`, Service Implicit). `Your order #{#alphanumeric#} is expected to arrive by {#alphanumeric#}. Please keep your phone reachable for the delivery partner. - Jeffi Stores`
  - order/out-for-delivery: **1077019940016257834** (`_v2`, Service Implicit). `Your order #{#alphanumeric#} is out for delivery today. Please keep your phone reachable for the delivery partner. - Jeffi Stores`
  - order/cancelled: **1077545070016179117** (`_v2`, Service Implicit). `Your order #{#alphanumeric#} has been cancelled. Any refund will reach your original payment method in 5-7 working days. - Jeffi Stores`
  - promo/offer: **1077130180015242499** (Promotional). `{#alphanumeric#}: Get {#numeric#}% off your next order with code {#alphanumeric#}. Shop now on our store. - Jeffi Stores`
  - winback: **1077175330015261441** (Promotional). `{#alphanumeric#}: We miss you! Enjoy {#numeric#}% off your next order with code {#alphanumeric#}. - Jeffi Stores`
  - Registered but unused: `jeffis_otp_verify_v2` 1077127640014345999 (backup OTP text), the old `jeffis_order_cancelled` 1077575690014148782 and a duplicate promo 1077492240015207208.
- **Promotional on JEFFIS:** both offers were approved as Promotional on the alphanumeric header, but AWS sends promotional SMS only from a numeric header. Their sends are skipped on the AWS route until a promotional header exists (`sms.ts`, `loadDlt`).
- **Rejected, superseded by the `_v2` ones:** the original out_for_delivery, delivery_eta and otp_login.
- **Not submitted yet (6 link templates):** #3, #4, #5, #8, #10 and #11. The CTA `https://img.jeffistores.in/JEFFIS/` (ID 1014402476096683233) has been active since 2026-11-30, so they can go in now, with it as the URL variable. Until then these slugs have no DLT ID, so carriers will reject them on the AWS route.
- **Can't be registered on JEFFIS:** #12 cart/abandoned and #13 restock (Service Explicit).
- **No consent templates and no voice headers or templates** are registered.
- **PE-TM chains** (AWS needs all four for the sender-ID registration, see `infra/docs/MESSAGING_NUMBERS.md`):
  - Exotel: active, chain ID 1015990191261637184.
  - Sinch and Karix: waiting on our Approve click.
  - Infobip and Route Ledger: with the TM since 24 Nov.

Every SMS the platform sends comes from these 15 catalog slugs (`messaging-service/seed/catalog.ts`, sent through `infra/shared/store-core/src/lib/shared/sms.ts`). There are no other inline SMS bodies.

## Rules these follow

- **Header:** JEFFIS, the one active header. All stores share it, so every template starts with the store name as a variable and ends with the fixed text "- Jeffi Stores".
- **Variables:**
  - At most 3 variables, with at least 40% static text (the Airtel/TRAI directive).
  - Each `{#var#}` holds at most 30 characters, so links must be short links. See "Before submitting".
- **Variable pre-tagging** has been mandatory since 15 Jan 2026 (TRAI direction of 18 Nov 2025). Pick the type shown for each variable when the portal asks.
- **"Rs." never "₹":** the ₹ sign forces UCS-2 encoding and doubles the SMS cost.
- **Categories:** OTPs and order updates are Service Implicit. Cart and back-in-stock reminders are Service Explicit and need the customer's recorded consent. Offers are Promotional.
- **Service Explicit is closed to JEFFIS:** the TRAI direction of 18 Nov 2025 stops new Service Explicit templates on alphanumeric headers. The portal offers JEFFIS only Promotional, Transactional and Service Implicit. So **#12 cart/abandoned and #13 restock can't be registered on JEFFIS.** Send those reminders by WhatsApp or email, or register them as Promotional on a numeric header.
- **Promotional SMS** can't use the JEFFIS header (that needs a numeric promotional header) and is only delivered between 9 am and 9 pm IST. They are listed for completeness; register them only if offers will go by SMS.

## Templates

| # | Catalog slug | Category | Template text (paste as is) | Variable types, in order | DLT Template ID |
|---|---|---|---|---|---|
| 1 | otp/verify | Service Implicit | `{#var#}: {#var#} is your verification code. It is valid for {#var#} minutes. Do not share it with anyone. - Jeffi Stores` | Alphanumeric (store), OTP (code), Number (minutes) | |
| 2 | otp/login | Service Implicit | `{#var#}: {#var#} is your login code. It is valid for {#var#} minutes. Do not share it with anyone. - Jeffi Stores` | Alphanumeric (store), OTP (code), Number (minutes) | |
| 3 | order/confirmed | Service Implicit | `{#var#}: Your order #{#var#} is confirmed. Track it here: {#var#} - Jeffi Stores` | Alphanumeric (store), Alphanumeric (order no.), URL | |
| 4 | order/payment-failed | Service Implicit | `{#var#}: Payment for your order #{#var#} did not go through. Retry here: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric, URL | |
| 5 | order/shipped | Service Implicit | `{#var#}: Your order #{#var#} has been shipped. Track it here: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric, URL | |
| 6 | delivery/eta | Service Implicit | `{#var#}: Your order #{#var#} will arrive by {#var#}. Please keep your phone reachable. - Jeffi Stores` | Alphanumeric, Alphanumeric, Alphanumeric (date) | |
| 7 | order/out-for-delivery | Service Implicit | `{#var#}: Your order #{#var#} is out for delivery today. Please keep your phone reachable. - Jeffi Stores` | Alphanumeric, Alphanumeric | |
| 8 | order/delivered | Service Implicit | `{#var#}: Your order #{#var#} has been delivered. Tell us how it went here: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric, URL | |
| 9 | order/cancelled | Service Implicit | `{#var#}: Your order #{#var#} has been cancelled. Any refund will reach you in 5-7 working days. - Jeffi Stores` | Alphanumeric, Alphanumeric | |
| 10 | order/variant-change-requested | Service Implicit | `{#var#}: Your order #{#var#} needs your approval for a variant change. Review it here: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric, URL | |
| 11 | order/access-granted | Service Implicit | `{#var#}: Access for your order #{#var#} is ready. Open your vault here: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric, URL | |
| 12 | cart/abandoned | Service Explicit | `{#var#}: You left items in your cart. Complete your order here: {#var#} - Jeffi Stores` | Alphanumeric, URL | |
| 13 | restock | Service Explicit | `{#var#}: Good news, {#var#} is back in stock. You can buy it here before it sells out: {#var#} - Jeffi Stores` | Alphanumeric, Alphanumeric (product), URL | |
| 14 | promo/offer | Promotional | `{#var#}: Get {#var#}% off your next order with code {#var#}. Shop now on our store. - Jeffi Stores` | Alphanumeric, Number, Alphanumeric (code) | |
| 15 | winback | Promotional | `{#var#}: We miss you! Enjoy {#var#}% off your next order with code {#var#}. - Jeffi Stores` | Alphanumeric, Number, Alphanumeric (code) | |

### What changed from the current catalog text

The DLT text has to match what we send word for word (variables aside), so the catalog bodies change to these once they are approved.
- **order/confirmed:** the total is dropped.
- **order/shipped:** courier and AWB are dropped; the tracking link carries them.
- **delivery/eta:** the link is dropped.
- **promo/offer:** the expiry date and link are dropped.
- **winback:** the link is dropped.

Each of those had 4 to 5 variables. Everything else is reworded only to add "Your order" and the "- Jeffi Stores" sign-off.

## Before submitting

1. **Whitelisted domain (done 2026-11-29).** The Domains list had only **jeffistore.in**, which is missing the "s". **jeffistores.in** is now added too.
2. **Links are JEFFIS short links (done 2026-11-30).** A ShortURL CTA must carry the header in its path, so every SMS link is `https://img.jeffistores.in/JEFFIS/<code>`:
   - `sms.ts` turns each link variable (`short_url`, `order_url`, `vault_url`) into an 8-character short link through messaging-service, only once the SMS will actually go. If no code can be made, the full URL goes out instead.
   - `img.<root>/JEFFIS/<code>` redirects like `/<code>` does. The bare `/JEFFIS` prefix, and any unknown or expired code under it, land on `https://jeffistores.in/` (the CTA's actual URL), so Airtel's reviewer gets a working page for the sample link.
   - The link is 42 characters, over the 30-character variable limit. Whether a CTA-bound URL variable is held to that limit isn't stated on the portal: check it on the first template submission.
3. **Store names over 30 characters** would overflow the first variable. The send code should cut the name to 30.

## After approval

- **Template IDs and bodies:** set them in `seed/catalog.ts` (`dltTemplateId`, with the body exactly the approved text). After each rollout, `seed-catalog.ts` (`infra/deploy/k8s/db/50-seeds.sh`) brings a stored SMS up to it when its body or DLT ID differs.
- **India sends on AWS** carry the template's DLT ID. A promotional one with no promotional header is skipped. A campaign SMS (`sms.ts`) with no DLT ID is skipped too; a messaging-service send with no DLT ID still goes out with a warning, and carriers will reject it.
- **AWS route:** sends go through AWS from ap-south-1 with the PE ID and the template ID (`aws-provider.ts` `indiaDltParams`). That needs the AWS sender-ID registration approved first; see the four TM chains in `infra/docs/MESSAGING_NUMBERS.md` and the AWS notes.
