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
  limits again. How emails go out: [`SHOP_EMAILS.md`](SHOP_EMAILS.md).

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
Read on 28 and 29 December 2026; the numbers are those of the consolidated regulations.

- **Who may call.** Only a sender registered with an access provider (regulations 3(2) and 32), from the number series for
  promotion. A call that mixes an offer with anything else is a promotional call.
- **Calls by software.** A call started by software or spoken by an artificial voice is declared to the originating provider
  beforehand, with the numbers used (regulation 4). Undeclared, it counts as unsolicited.
- **Hours: 10:00 to 21:00.** The bands before and after are off for everybody who has not switched them on (Schedule II,
  item 3). People can block single bands, days, subjects, and robo-calls as a kind of call.
- **Whom not to call is not public.** The provider, or a telemarketer registered for it, compares the list with the registers
  of preferences and consents: subject, consent, hours, day (Schedule I, item 6(2)). Only that answer may set a contact's
  do-not-disturb state to clear. A number look-up can rule a number out, never clear it: Exotel's `DND` field
  ([reference](https://developer.exotel.com/docs/voice-v1/api-reference/number-metadata)) comes with the note that it
  [may not be accurate](https://support.exotel.com/support/solutions/articles/126130-metadata-of-a-phone-number). Whoever
  ticks "I checked this number" in the console vouches for the provider's answer, not for a look-up.
- **A yes.** Consent that is in the register goes before a blocked subject; hours and days still count. An enquiry to us in
  writing or digitally, kept as proof, allows an answer for seven days, an application for three months, unless they end it
  (definition of a relationship).
- **Collected numbers.** Senders who gather numbers with software from the Internet or directories (definition br) and use
  them for unsolicited calls are barred from the network (Schedule IV, item 3). "Unsolicited" is narrower than it sounds: a
  call against somebody's consent or registered preferences, one that deceives, one from a sender who is not registered
  (definition bw), or one by software that was not declared (regulation 4). A promotional call may go to everybody who has
  not blocked its subject (explanation under "Promotional voice call"). So a registered sender with a compared list is not
  plainly barred, but no rule says that such a list is fine.
- **Handing in such a list is a step of its own.** Whoever compares lists with the registers has to report those that were
  probably collected by software (Schedule I, item 4, scrubbing function). So the provider says in writing that it accepts a
  list from the map before it gets the list, not only before the first call.
- **Limits.** In 24 hours at most 3% of the calls may end without a voice on our side and 1% be silent (Schedule IV,
  item 3). Complaints from five people within ten days, or three if the number is already suspected, stop the sender's lines
  at once. A confirmed breach bars all of them for 15 days, a second one for a year (regulation 25).
- **Not settled.** Whether a list from the map is accepted; whether calls placed through Exotel's voice API are compared
  with the registers by Exotel; whether a voice call needs a registered text; how many calls one number may make a day.
  Exotel's own page names other [hours](https://developer.exotel.com/docs/faqs/calling-hours) (9:00 to 21:00) and says its
  API does not stop a call outside them: the regulation counts, and our own code has to keep the hours.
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
