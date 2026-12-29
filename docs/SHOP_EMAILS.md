# Emails to shops that never asked

A shop abroad gets a short, personal email with a picture of its own store, and at most two follow-ups. Which countries
allow that, and what each email has to carry, stands in [`SHOP_CONTACT_RULES.md`](SHOP_CONTACT_RULES.md); the store it
shows in [`STORE_PREVIEWS.md`](STORE_PREVIEWS.md).

**Nothing goes out by itself.** A new installation writes drafts only. A person switches sending on, and reads and releases
every shop's emails before the first one leaves.

## From the list to an answer

1. **Workflows, Shops.** "Write an email" on a shop, or "Write emails" for up to 50 ticked ones. Where a country asks for it
   (Australia), a person first opens the shop's own page and notes what stands there about the address.
2. **The workflow** ("Store preview by email", ready-made) makes the store preview and writes the drafts. Several workflows
   may write emails; the window offers every published one that has the step "Email a business and wait" and an input
   `email`, unless it is about a phone number.
3. **Workflows, Emails to shops.** Read, change, send or stop. A draft nobody released is given up after 30 days.
4. **Sending** (below), then the follow-ups on their days, in the same conversation.
5. **An answer** reaches the one Support inbox, ends the follow-ups and lets the workflow go on. A no counts everywhere.

## The two workflow steps

Both take plain values, so any trigger can fill them.

| Step | Fields | Ends with |
|---|---|---|
| Make a store preview (`store.preview`) | name, what it sells, country, city, products, colours | `ok` with the link; `error` with the reason |
| Email a business and wait (`email.outreach`) | address, name, country, state, where the address was found, what was seen, preview link, subject, text, up to two follow-ups with their days, days to wait | `replied`, `no_answer`, `stopped`, `failed` |

`email.outreach` refuses, with the reason in its output: a closed country, an address that takes no mail, a business that
said no or got a first email before, a shop that is off the list, and Australia without a note of what was seen.

## Before a draft is written: the address

Checked on our own server, without sending anything and without asking an outside service (`mail/address.ts`, `check.ts`):
its form, examples left in a template (`you@example.com`), addresses nobody may write to (`noreply@`, `abuse@`),
throw-away domains, typing mistakes (`gmial.com`), and over DNS whether the domain has a mail server or refuses all mail.
What the name servers said is kept for 30 days with its date. Whether the mailbox itself exists is not known before the
first email: one that comes back is never written to again.

## Sending

| Mode | |
|---|---|
| `draft` | Nothing goes out. This is how it starts. |
| `test` | Only to the test addresses of the settings, at once. A day of waiting passes in a minute. |
| `live` | To shops too, each released by a person. |

Live sending needs four things, and the settings name the ones that are missing: a **mailbox of its own**, a sender's name,
a sender's address and a postal address.

- The mailbox is the secret `OUTREACH_SMTP_URL` (`smtps://user:password@host`), with SPF, DKIM and DMARC for its domain. The
  account that sends order emails is never used for these: too many complaints would stop every store's emails.
- Whatever arrives in that mailbox is passed on to `hello@` on our reply domain, so that emails that come back are read too.
- One email at a time: inside the daily limit (at most 100), some minutes after the one before, Monday to Friday from 9:00 to
  17:00 where the shop is, follow-ups first. Never the same one twice: when the server went down while sending, the
  email counts as sent and is marked "not confirmed".
- Before each one the no-contact lists are asked again.
- Sending stops by itself, until a person switches it on again, when two shops in seven days marked us as spam, when more
  than 5% of at least 20 emails in seven days came back, or when the mailbox refuses our emails.

The cron job `outreach-calls` sends what is due every two minutes. A new mailbox starts with 5 to 10 emails a day and grows over
weeks: providers trust a sender they know.

## What every email carries

The words come from the workflow, the rest from the code, so that nobody can leave it out: the sender's name and postal
address, that this is an offer, where we found the address, and a link that stops everything with one click. The mail
program's own "unsubscribe" button works too.

## A no

One list for phone and email: `outreach_suppressions` (numbers) and `ecom_marketing_suppressions` (addresses, and numbers
for campaigns) are always written and asked together (`mail/no-contact.ts`). These are a no:

- the link in the email, or the mail program's button;
- an answer that says so ("not interested", "take us off your list"); in doubt a person reads it;
- marking it as spam;
- removing the store preview;
- a no on the phone, in a chat or to a campaign.

It puts every address and number we know of the business on the lists, takes its shop off ours, so that nobody writes, calls
or makes a preview for it again, and ends open emails. A no that came on another way is heard within minutes. A test
changes no list.

"Delete their data" in the console removes the emails with their runs, what the shop list knows of the shop and its previews.
The map's reference and a no stay, so that it is neither found nor written to again.

## Where things are

- `controller-service/src/lib/outreach/mail/`: `begin` (from the step to a draft), `address`, `check` (before writing),
  `compose` (the email), `settings`, `send` (the queue), `threads` (one business from the draft to the end), `inbound`,
  `answer`, `returns` (what comes back), `opt-out`, `no-contact` (a no, everywhere), `list`, `write` (for the console),
  `erase`.
- `controller-service/src/app/(controller)/controller/workflows/mails/`: the page, the settings and the writing window.
- Routes: `/api/admin/ecom/outreach/mails` (list, release, stop), `/[id]` (read, change, delete), `/settings`, `/workflows`;
  scope `ecom_outreach`.
- Tables `outreach_mail_settings`, `outreach_mail_domains`, `outreach_mail_threads`, `outreach_mails` in
  `controller-service/database/platform-only/tables/outreach-mails.sql`. The words of an ended email are deleted after 180
  days; that and when we wrote stays, so that nobody gets a second first email.

## Not there yet

- Asking the mail server whether a mailbox exists. A free open-source checker can do it on a machine of ours with its own
  address; from the servers of the platform it would harm their name.
- Emails in other languages than English, and countries other than the United States and Australia.
