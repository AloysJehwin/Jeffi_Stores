# DLT SMS templates (Airtel DLT, PE 1001412319353682317)

Status (2026-11-30, afternoon):
- **Approved (active)**, with the Template ID to put on each catalog slug:
  - #1 `jeffis_otp_verify`: **1077026570013983300** (Transactional). Text: `{#numeric#} is your verification code. It is valid for 10 minutes. Do not share this code with anyone. - Jeffi Stores`
  - #9 `jeffis_order_cancelled_v2`: **1077545070016179117** (Service Implicit). Text: `Your order #{#alphanumeric#} has been cancelled. Any refund will reach your original payment method in 5-7 working days. - Jeffi Stores`
  - #15 `jeffis_winback`: **1077175330015261441**; #14 `jeffis_promo_offer`: **1077130180015242499** (a duplicate submission was also approved as 1077492240015207208; don't use it).
  - Also active but not to be used: the original `jeffis_order_cancelled` (1077575690014148782, the old text with the store-name variable).
- **Pending with the registrar** (new registrations; resubmitting the rejected ones kept failing with an Airtel server error):
  - #2 `jeffis_otp_login_v2` (Transactional): `{#numeric#} is the OTP to sign in to your account. It is valid for 10 minutes. Do not share this code with anyone. - Jeffi Stores`
  - #1 `jeffis_otp_verify_v2` (Transactional), a backup in case Airtel wants the purpose stated: `{#numeric#} is the OTP to verify your phone number. It is valid for 10 minutes. Do not share this code with anyone. - Jeffi Stores`
  - #6 `jeffis_delivery_eta_v2`: `Your order #{#alphanumeric#} is expected to arrive by {#alphanumeric#}. Please keep your phone reachable for the delivery partner. - Jeffi Stores`
  - #7 `jeffis_out_for_delivery_v2`: `Your order #{#alphanumeric#} is out for delivery today. Please keep your phone reachable for the delivery partner. - Jeffi Stores`
- **Rejected, replaced by the v2 templates above:** the original `jeffis_out_for_delivery`, `jeffis_delivery_eta` and `jeffis_otp_login`. Airtel's reasons were too many variables (drop the store-name variable), OTPs belong in Transactional, and an OTP must say what it is for.
- **Code follow-up once approved:** the catalog SMS bodies (`messaging-service/seed/catalog.ts`) must match the approved text word for word, without the store-name variable, and carry these Template IDs.
- **Waiting on the CTA** (6): #3, #4, #5, #8, #10 and #11 each have a link. On this portal a URL variable must be picked from a registered CTA (DLT → Manage CTA). The domain **jeffistores.in** was added on 2026-11-29, and the CTA **`https://img.jeffistores.in/JEFFIS/`** (type URL, subtype ShortURL, header JEFFIS, actual URL `https://jeffistores.in/`) was submitted the same day and is "Pending for Approval". Once it's approved, submit these six with it as the URL variable.
- **Not submitted:** #12 and #13 (Service Explicit isn't allowed on JEFFIS). Submit each row below under **DLT → Manage Templates** on the Airtel portal (signed in as admin@jeffistores.in). When one is approved, note its **Template ID** in the last column. Then put it on the matching catalog slug (the SMS template's DLT ID field in the messaging templates editor, or `dltTemplateId` in `messaging-service/seed/catalog.ts`).

Every SMS the platform sends comes from these 15 catalog slugs (`messaging-service/seed/catalog.ts`, sent through `packages/store-core/src/lib/shared/sms.ts`). There are no other inline SMS bodies.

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

- **Template IDs:** put each one on its slug (column above), then re-sync the catalog to stores.
- **Catalog bodies:** change them to the approved text exactly.
- **AWS route:** sends go through AWS from ap-south-1 with the PE ID and the template ID (`aws-provider.ts` `indiaDltParams`). That needs the AWS sender-ID registration approved first; see the four TM chains in `docs/MESSAGING_NUMBERS.md` and the AWS notes.
