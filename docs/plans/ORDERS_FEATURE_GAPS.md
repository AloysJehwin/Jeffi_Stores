# Orders and delivery: feature gaps against Indian e-commerce

Status: proposal, 18 Dec 2026. Item 1 (fast delivery) is built on `feat/feature-release`; nothing after it is started. **The founder picks what comes next.**

Compared with Amazon.in, Flipkart, Meesho, Myntra, Nykaa and the Shopify India app stack (GoKwik, Razorpay Magic Checkout, fastrr/Shiprocket, Return Prime), as of December 2026. Competitor facts come from their own pages where they exist, otherwise from 2026 explainers. "Unconfirmed" means no primary source was found.

## Decision needed first: same-day is not bookable through Delhivery's API

Delhivery's public B2C API has three speeds: Surface, Express and **NDD (next-day delivery)**. Same-day exists only as two products with no public API:

- Guaranteed same-day (since 2022) needs the store's stock held in Delhivery's own city warehouses.
- Delhivery Direct (intracity bikes and vans) is booked in an app.

So item 1 is built as **fast delivery with two promises the store chooses between**:

- **Next-day** (the default): booked as Express with NDD (`transport_speed: F`). It is offered only when Delhivery's TAT API (`mot=N`) confirms next-day delivery for that warehouse-to-pincode lane. The store must have signed Delhivery's NDD addendum.
- **Same-day**: booked the same way. For stores whose Delhivery contract covers same-day on the pincodes they list. Our code cannot verify that contract.

Delhivery has no rate API for NDD, so the price is the Express quote plus the store's markup.

Questions for each store's Delhivery account manager:

- Is NDD active on the account, and on which lanes?
- What are the cut-off and pickup slot?
- Can NDD prices be fetched over the API?
- Is there a partner API for Direct?

## What we already have

| Area | In place today |
|---|---|
| Checkout | Pincode serviceability and rate at checkout; COD, UPI, Razorpay, bank transfer and manual payment; COD fee; coupons (cart rules, auto-apply, hints); GSTIN capture and the business portal; multiple saved addresses; order notes; service add-ons and warranty lines |
| Promise | Expected delivery date by pincode on product pages and at checkout (store rules or carrier TAT), replaced by the courier's date once shipped; admin can extend it. **New:** fast-delivery option with price, promise and an "order within" countdown |
| After the order | Whole-order cancellation with an approval step; address-change request; variant change; adjustments for unavailable items (refund, or ask the customer); refunds with retry |
| Returns | Refund or replacement on delivered orders, with policy windows, a monthly limit per customer, photos, and reverse pickup with tracking |
| Shipping | Delhivery and Shiprocket plus registry couriers, store-owned credentials, tracking page, failed-delivery (NDR) detection as a staff task, RTO statuses, weight-dispute flag on the Delhivery overview |
| Admin and operations | Warehouses with routing and split shipments, packing station, invoices, e-invoice and e-way bill, editable delivery charge, COD remittance tracking and a "COD pending remittance" filter, staff task to confirm COD collected |
| Retention | Buy again, back-in-stock alerts, wishlist price-drop badges, subscriptions on Razorpay autopay, bulk and campaign mail |

## Gaps

Effort: **S** about a week or less, **M** two to three weeks, **L** a month or more. Value is what it does for a store owner's sales or costs.

| # | Gap | What competitors do | What we have | Effort | Value |
|---|---|---|---|---|---|
| 1 | **Fast delivery** (same-day / next-day) | Amazon: same-day on about 10 lakh items, next-day on 40 lakh, with an "order within" countdown. Myntra M-Express in 24–48 h. fastrr shows per-item dates at checkout | **Built in this change** (see below) | M | High in metros; it is a paid option the store earns on |
| 2 | **COD confirmation before shipping** | Shiprocket Engage, GoKwik and Razorpay ask the buyer to confirm on WhatsApp, with an IVR call as fallback, before the parcel ships. COD orders come back 22–38% of the time against 2–5% prepaid | Only a staff task to confirm the cash was collected | M | **Highest**: every RTO costs two-way freight. Needs WhatsApp/SMS templates the founder gets approved |
| 3 | **Prepaid discount and COD-to-prepaid nudge** | GoKwik, Razorpay and fastrr offer a prepaid discount; Razorpay sends a WhatsApp link to switch a COD order to prepaid | COD fee only | S | High: cuts RTO and gets paid sooner. Fees must be shown upfront (the drip-pricing probe below) |
| 4 | **Partial COD (advance token)** | GoKwik, Razorpay and fastrr: pay ₹X online, the rest in cash | None | M | High for stores with many COD orders |
| 5 | **Failed-delivery reattempt by the buyer** | Shiprocket: buyer picks a new date or number on WhatsApp, up to 3 reattempts; Flipkart reschedules on WhatsApp | NDR is detected and becomes a staff task; no buyer flow | M | High: saves RTOs on orders already shipped |
| 6 | **Item-level cancel before dispatch** | Amazon: per item until shipped; Flipkart: free for the first hours, then a fee | Whole-order cancel only | S | Medium: fewer full cancellations, less support work |
| 7 | **Size and variant exchange** | Myntra and Meesho: exchange inside the return window; Return Prime: instant exchange that ships the new item before the return arrives | Replacement only (same item) and a variant change before shipping | M | High for fashion stores |
| 8 | **Refund to store credit** | Myntra credit in about 2 hours, Amazon Pay balance in about 2 hours | Refunds go to the original payment method only | M | Medium: keeps the money in the store; needs a wallet ledger for customers |
| 9 | **Credit notes on returns** | Required under CGST section 34 for returns against GST invoices; marketplaces issue them | Credit notes exist only for marketplace purchase orders | S | Medium: compliance for GST-registered stores |
| 10 | **30-day prior price on discounts** | Law from 1 Jan 2027 (Consumer Protection E-Commerce Amendment Rules 2026): show the lowest price of the last 30 days next to any discount | No price history outside the Amazon channel | M | **Compliance deadline in two weeks**; touches product pages, listings and feeds |
| 11 | **Gift wrap, gift message, price-hidden slip** | Amazon: priced gift wrap, message, prices hidden on the slip; Shopify gift apps | None | S | Medium, seasonal (Diwali, Rakhi). Wrap as a GST line needs a ruling (unconfirmed) |
| 12 | **Delivery-day choice and slots** | Amazon Day (one chosen weekday); JioMart and BigBasket scheduled slots | None | M | Medium for grocery, furniture and large items |
| 13 | **Open-box delivery with an OTP** | Flipkart, Amazon and Myntra for high-value items; Amazon reportedly charges ₹149 | None; depends on the courier offering it | L | Medium; mostly depends on Delhivery or Shiprocket support |
| 14 | **Risk-scored COD** (hide COD or charge more for risky buyers) | Razorpay COD Intelligence, fastrr RTO tiers, GoKwik's 70+ rules | COD on or off per store and pincode | L | High, but needs order history across stores or a vendor score |
| 15 | **Account-level return controls** | Amazon return fee for frequent returners; Meesho "fair usage" | Monthly return limit per customer | S | Low to medium |
| 16 | **Pay Later and Pay in 3** | Amazon Pay Later, Flipkart Pay Later with PayU | Whatever Razorpay's checkout offers | S | Low: mostly Razorpay configuration |
| 17 | **Fast delivery on the mobile app and in the order list** | n/a | The Expo checkout and the admin orders list don't show fast delivery yet | S | Follow-up to item 1 |

Not gaps: back-in-stock and price-drop alerts (we have both, and the big marketplaces don't); INR subscriptions on autopay (Shopify India can't do it natively; we can).

## Suggested build order

1. **Fast delivery**: built; needs store-by-store NDD confirmation before stores switch it on.
2. **30-day prior price** (item 10): the law applies from 1 Jan 2027, so it comes before anything optional.
3. **COD confirmation, prepaid discount and COD-to-prepaid link** (items 2 and 3): the biggest cost saving. The confirmation template and DLT entry need the founder's approval, so start that paperwork in parallel.
4. **Buyer reattempt on failed delivery** (item 5): reuses the WhatsApp flow from step 3.
5. **Item-level cancel and credit notes** (items 6 and 9): small, and they close support and GST gaps.
6. **Size and variant exchange, then store credit** (items 7 and 8).
7. **Partial COD** (item 4), then **gift options** (item 11) before the next festive season.
8. Later, by demand: delivery slots, open-box delivery, risk-scored COD, Pay Later, return controls.

## Item 1 as built

- **Store setting** (Site Controls → Delivery → "Same-day and next-day delivery"):
  - on/off, the promise (next-day or same-day), and the ship-from warehouse;
  - order cut-off and deliver-by time, both India time;
  - flat and percentage markup, cash on delivery allowed or not, maximum weight, and an optional pincode list.
- **Checkout:** both checkouts (the standard page and site-builder checkout parts) show the option next to standard delivery when all of these hold:
  - the store switched it on and Delhivery is connected;
  - it is before the cut-off on a working day of the warehouse;
  - every item is in stock at that warehouse and under the weight limit;
  - Delhivery serves the pincode for the payment mode;
  - the lane qualifies (next-day: Delhivery's TAT says next delivery day; same-day: the listed pincodes, or the warehouse's own district);
  - Delhivery quotes an Express rate.

  The option shows its price, "Arrives today/tomorrow by 9 pm" and an "order within" countdown. Order routes quote it again before placing the order and refuse a stale choice with a message.
- **Order:**
  - `orders.delivery_speed` and `delivery_promise_at` are set;
  - the expected delivery date moves to the promised day;
  - the order is assigned to the fast-delivery warehouse.
- **Booking:** Delhivery Express with `transport_speed: F` on the store's own account, and the promised date is kept rather than the TAT.
- **Shown on:**
  - the customer, business and admin order pages and the tracking card;
  - the order-confirmed and order-shipped app notifications.
- **Not yet (known gaps):**
  - WhatsApp and SMS: their approved templates have no promise field. New templates mean Meta approval plus a DLT entry.
  - The order confirmation email shows no delivery date for any order, so it doesn't carry the promise either.
  - The Expo app checkout.
  - A badge in the admin orders list.
  - Pickup requests still ask Delhivery for 14:00, which fits a 12:00 cut-off but not a later one.
  - Delhivery's rate (50 calls per 5 minutes) and TAT limits apply per IP and are shared by every store. Quotes are cached per lane for 6 hours, but a busy store could still hit the limit.
