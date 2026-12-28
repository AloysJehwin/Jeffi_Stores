# First contact with a shop that never asked

What the law of a country allows, read at the official source, and what our code makes of it. The rules as data:
`controller-service/src/lib/outreach/shops/contact-rules.ts`; a test holds that file and this page together. This is a
reading for our own use, not legal advice: a country goes from `hold` to `open` only after somebody who may decide it has.

**A country that is not listed here is closed.** To open one, read its rules for cold contact at the official source, add
the link and the day, then the entry in the code.

## Our own rules, in every country

- Only the contact the country allows is taken over from the map. A shop without one is not kept.
- The AI caller calls in India only. WhatsApp is never a first contact: it needs a yes first.
- Whoever says no is never contacted again, on any channel. It counts at once, whatever time the law leaves.
- Listing a shop contacts nobody. The step that calls or writes asks these rules, the suppression list and the daily
  limits again.

## Countries

| Country | State | First contact | Source, read 28 December 2026 |
|---|---|---|---|
| India | open | call | [TRAI, commercial communications regulations (TCCCPR), consolidated](https://www.trai.gov.in/sites/default/files/2026-11/CR_10112026.pdf) |
| United States | open | mail | [FTC, CAN-SPAM guide for business](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business), [15 U.S.C. 7704](https://www.govinfo.gov/content/pkg/USCODE-2022-title15/html/USCODE-2022-title15-chap103-sec7704.htm) |
| Australia | open | mail, after a person has seen the address | [Spam Act 2003](https://www.legislation.gov.au/C2004A01214/latest/text) |
| Ireland | hold | mail, to be decided | [S.I. 336/2011, regulation 13](https://www.irishstatutebook.ie/eli/2011/si/336/made/en/print) |
| United Kingdom | hold | not settled | [gov.uk, direct marketing](https://www.gov.uk/marketing-advertising-law/direct-marketing) |
| Germany | closed | only with consent | [UWG section 7](https://www.gesetze-im-internet.de/uwg_2004/__7.html) |

### India
- Commercial calls come only from a sender registered with an access provider (regulations 3(2) and 32), from the number
  series for promotion, and never to a number that has blocked the category.
- Calls made by software or with an artificial voice are declared to the originating carrier beforehand, with the numbers
  used (regulation 4).
- The hours before 10:00 and after 21:00 are off for everybody who has not switched them on.
- Cold mail: not read yet, so a shop with a mail address only is not kept.

### United States
- Mail between businesses is no exception: the rules hold for it too. They do not ask for consent beforehand.
- Each mail: true sender and subject, recognisable as an offer, a valid postal address, and a free way to say no that works
  for 30 days. A no is honoured within 10 business days.
- Addresses must not be made up, nor collected automatically from a site that says it does not pass them on.

### Australia
- Consent can be inferred from an address the business has published itself (Schedule 2, section 4): it is openly shown for
  that role, no note beside it refuses such mail, and the mail concerns that role. The sender has to prove it. A map entry
  is not that proof, so a person looks at the shop's own page first and notes what they saw.
- Each mail names the sender with contact details that stay valid for 30 days, and has a working way to say no; it counts
  after 5 business days at the latest.
- Lists of collected addresses may not be used for mail that breaks the consent rule (sections 20 to 22).
- Read in the compilation of 10 March 2016: compare it with the latest one before the first mail.

### Ireland, United Kingdom, Germany
- Ireland allows mail to an address used mainly for business, about that business, until the owner objects; calls to mobiles
  only with consent. On hold until the terms for stores in the EU are settled.
- United Kingdom: automated calls need permission from businesses too, mail to individuals as well. What holds for
  companies is not confirmed.
- Germany: mail and automated calls need express consent beforehand, from businesses too.

### Tried, not readable by us
Canada, New Zealand, Singapore, the United Arab Emirates. They stay closed until somebody has read them.

## Where the shops come from
OpenStreetMap, through its public query server. The data is under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/):
it may be kept and used commercially with the credit "© OpenStreetMap contributors", which stands wherever the list is shown.
The server is run for the public and [asks](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) apps with
many users to run their own: ours takes a state at a time, 30 searches an hour at most. If that is not enough, read an
extract of the country on a machine of ours instead of raising the limit. The names of the people who edit the map are
not read. A shop nobody contacted is deleted after 180 days without being found again; one taken off the list keeps only
its map reference after 30 days, so that it does not come back.
