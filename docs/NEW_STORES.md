# New stores

Controller, Marketing, New stores (`/marketing/new-stores`): what each way of reaching businesses brought and cost, for
today, this week and since the start, against a goal staff type in. Counts only: no names, and nothing a store sold.

| What | Where |
| --- | --- |
| The page | `controller-service/src/app/(controller)/controller/marketing/new-stores/` |
| Its API | `GET /api/controller/marketing/new-stores?span=today\|week\|all`, `?days=<page>`; `PATCH` for goal and mail (`marketing:read`, `marketing:write`) |
| Code | `controller-service/src/lib/marketing/new-stores/` |
| Tables | `new_store_days` (one row a day), `new_store_settings` (goal, evening mail); `tenants.own_products_at`, `tenants.products_seen_at` |
| Job | `new_stores` in `cron-jobs.ts`, hourly |

## When a store counts

It is live with a product of its own, and its first plan payment has arrived. It counts from the later of the two.

- **Live**: provisioning finished. A store closed or paused since leaves the count and is named below the goal.
- **A product of its own**: every new store starts with samples. A sample's SKU is made of its own name; a product with
  another SKU, or a sample the shop renamed, is its own. The hourly job looks into the databases of live stores (40 a run)
  until each has one, and keeps only the moment. A live store nobody could look into is named on the page.
- **First plan payment**: the first charge of kind `store_plan` above zero, not in test mode.
- Our own stores and those of our team never count.

The goal has a first and a last day, three numbers (at least, planned, at best) and marks on the way. None of them has a
default in the code. Without a goal the page looks back 30 days.

## Where each number comes from

A business, shop or person counts once, on the day it first happened, so the days add up to the total. Test runs, dry runs
and test numbers are left out.

| Way | Contacts | Answers | Previews | Cost |
| --- | --- | --- | --- | --- |
| Calls in India | first call that did not fail (`outreach_calls`) | somebody picked up, no voicemail | made for a contact | price of the call and of its AI, AI steps of the workflow |
| WhatsApp after a yes | first message (`outreach_messages`) | first message from them | not counted | messages sent, AI steps |
| Emails abroad | first email (`outreach_mails`) | first reply | went out by email | AI steps; the mailbox is unknown |
| People who know us | first campaign message (`ecom_campaign_recipients`) | first click on a link | made by hand | messages sent |
| Partners | not counted | applications | not counted | commission |
| Ads | visits from a paid click (`ecom_sessions`) | not counted | not counted | asked at Google and Meta |
| On their own | not counted | not counted | not counted | designs we gave for free |

An AI design of a store that nobody paid for is a cost of the way its owner came.

A cost nobody recorded is a gap: the page says "unknown" or "at least", never 0. Not included at all: line rent, salaries,
the servers of a trial store, and messages somebody sends by hand from their own phone.

## Which way a sign-up came

One person gets one way, the first that fits (`way.ts`):

1. An approved partner sent them: **partners**.
2. They took over a preview: **emails** if its link went out by email, **calls** if it was made for a contact, else
   **people who know us**.
3. We had called their number before they signed up: **calls**.
4. We had emailed their address (or the shop's address or number) before: **emails**.
5. We had a WhatsApp chat with their number before: **WhatsApp**.
6. Their first visit was a paid click: **ads**.
7. One of our campaigns had reached them before, or their first visit came from a link in one: **people who know us**.
8. **On their own**.

Live stores and first payments go to the way of the store's first owner. Somebody who only has a Showcase site is no
sign-up here.

## The kept days

At 20:00 India time the job writes the day's row, so that yesterday stays what it was. After midnight the row is filled up
with the rest of the evening. Two days later it is final (seven when an ad platform gave no answer): contacts, answers,
previews and costs are then read from the row, while sign-ups, live stores and first payments are always counted afresh,
because a payment can arrive late for its day. Days the job missed are filled in, up to 45 days back.

## The evening mail

Off until somebody switches it on under "Goal and evening mail" and picks members of the team. One mail an evening after
20:00 India time, in the member's language, with the day's row and where the goal stands. If nobody got it, the next hourly
run tries again.
