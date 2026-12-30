# Enquiries from IndiaMART, TradeIndia and JustDial

What to press at each site, how quickly enquiries come in, and what to check when they don't. For whoever helps a store
owner set this up.

Buyers on these three sites ask for a product, a price or a call back. Every such enquiry comes into the store's admin by
itself, once, under **Customers → Enquiries**, and becomes a reply or a quotation there. The sites bring enquiries only: no
orders, no stock, no listings.

- **Who has it:** stores in India on Growth, Pro or Enterprise.
- **Who on the team:** the permission "Enquiries (Read)" opens the list; "Enquiries (Write)" also answers, quotes and
  connects the sites.
- **Whose accounts:** always the store's own. There is no shared key.

Sites are connected on **Enquiries → Sites enquiries come from** (the plug at the top right, `/admin/enquiries/sources`).

## IndiaMART

Needs a paid plan with the Lead Manager API. Two ways, best both:

**1. Push: new enquiries at once.** In our admin press **Connect** on IndiaMART and copy the address. At IndiaMART:

1. Open [Lead Manager](https://seller.indiamart.com/leadmanager/crmapi) → the three dots → **Import/Export Leads** → **Push API**.
2. Choose **Other**, type any name and paste the address.
3. Confirm with the one-time code sent to the seller's **main mobile number**.
4. Press the **test button** there. The test enquiry shows up in our list.

**2. Pull: the safety net, and older enquiries.** In the same menu open **Pull API** → **Generate Key**, enter the key on
IndiaMART's card in our admin and save.

- The last seven days come in with the first calls. Enquiries from before the key was made follow about a day later, back to
  a year, a week at a time.
- A new key ends the old one, also the one another program uses. Enter the newest one here.
- IndiaMART ends a key that nothing used for seven days. While the store is connected we use it every few minutes.

## TradeIndia

Needs a paid membership. There is no push.

1. At TradeIndia open **Dashboard → Inquiries & Contacts → My Inquiry API**. In the new portal the page may have moved; their
   support can say where it is.
2. Copy the **user ID**, the **profile ID** and the **key** into the three fields in our admin and save. The key is tried at once.

## JustDial

Needs a paid listing. The seller can't enter anything himself: JustDial's staff do it.

1. In our admin press **Connect** on JustDial and then **Copy the text**. It holds the store's address.
2. Send it to the store's JustDial account manager and ask for a **test lead**.
3. The card says "Waiting for the first enquiry" until JustDial has called the address.

## How quickly

| Way | New enquiries |
|---|---|
| IndiaMART push, JustDial | at once |
| IndiaMART pull | about every 10 minutes (IndiaMART allows one call in five minutes) |
| TradeIndia | about every 15 minutes |

The bell and an email go to everybody who may see enquiries; each has a switch at the bottom of the sites page. An enquiry
from before the site was connected comes in quietly. One that nobody touched for a day stands under "Needs attention" on the
overview.

## When nothing comes in

The site's card says what is wrong, in words, with the site's own message below it.

| What the card says | What to do |
|---|---|
| refuses the key | Make a new key at the site and enter it. The bell rings once when this happens. |
| something is missing | TradeIndia: compare all three fields with their page. |
| was asked too often | Nothing, it goes on by itself. If it comes back all the time, another program probably uses the same key. |
| can't be reached, an answer that can't be read, did not take the period | Nothing at first: the same time is asked for again, so no enquiry is lost. If it stays for a day, tell the developers what the site says. |
| Waiting for the first enquiry | IndiaMART: press their test button. JustDial: ask whether the address is entered, and for a test lead. |

- **IndiaMART's push has stopped, the pull still works:** IndiaMART switches the push off when no call was accepted for more
  than 48 hours. Set it up again at IndiaMART with the same address. Their **Logs** tab shows the last 15 days.
- **The address got into the wrong hands:** press **New address**. The old one works for seven more days, unless "Stop the old
  address at once" is on.
- **An enquiry was deleted here:** it stays away, also when the site sends it again.

## What does not come

Orders, stock and listings; from IndiaMART also missed call attempts, replies and callbacks in its own chat, the buyer's GST and
trust data, and tenders. IndiaMART sends no quantity, so a quotation starts with one piece.

## From enquiry to order

New → **In work** as soon as somebody does anything with it → **Quoted** when its quotation is published → **Won** when that
quotation becomes an order. Lost and Spam are set by hand. Nothing goes to a buyer by itself: the team presses Send.

## Not proven with a real account yet

Built from IndiaMART's official pages; TradeIndia and JustDial publish none, so their part follows how others describe it. Look
closely at the first store that connects each of them:

- **IndiaMART** prints two ways of writing the time and does not say which one a key takes. Both are tried.
- **TradeIndia:** the names of the fields, how often it may be asked and how far back it goes. We ask for 30 days.
- **JustDial:** the names of the fields, and whether "do not call" is meant the way we show it.

## For developers

`infra/shared/store-core/src/lib/enquiries/`: `sources.ts` (the three sites as data), `parse.ts` (what each sends), `pull.ts` and
`state.ts` (reading with the key, where it stopped), `receive.ts` (the public addresses, `/api/webhooks/enquiries/<source>/<secret>`
on the store's own host), `connection.ts` (keys and addresses). The job is `enquiries_sync`. Everything a site sends is kept in
`channel_enquiries.raw`, so a field with an unexpected name is not lost. A buyer's details never go into a log or an error.
