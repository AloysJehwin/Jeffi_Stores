# Showcase input parity: call-built sites vs ecom-built sites

Status: done on `claude/call-site-parity-597645`, 2026-12-18. Scope: the inputs a Showcase design gets when an outreach
call builds it, compared with what an owner gives on ecom. Paths are relative to `controller-service/` unless they
start with `infra/shared/` or `infra/docs/`.

## 1. The live case

Contact 67c26ef7 (number ending 4099, Bengaluru, now claimed). The lead row says "Sri Ganesh Sweets", category "Sweet
shop", with that business's Google listing (4.6★, 312 reviews). Its site is ad66864f, slug `site-apple-store`.

**7 Dec call** (workflow run 60c53ce3, script showcase-offer@v2):

- The job's business name was "Apple Store", not the row's. The agent opened with "Is this Apple Store?" and then quoted
  "4.6 stars from 312 reviews": the sweet shop's listing, applied to another business.
- The owner said: refurbished phones, general public, a Christmas sale, a 6-month guarantee, 9 to 9 daily, Whitefield
  Bangalore, the number called, a simple and clean style.
- startPreview failed, so no link was sent. The site was built with phone content, but the contact row kept
  "Sri Ganesh Sweets" / "Sweet shop".

**9 Dec call** (run d58a066a):

- The agent used the row's name ("I'm calling for Sri Ganesh Sweets") and said the preview showed refurbished phones.
- The owner asked for a complete redesign: sweets across Karnataka, a Christmas offer, 9 to 9, Whitefield, simple and
  clear.
- The site was claimed by then. The brief was saved, but each detail started a build that failed on the claimed site:
  five "build started, build failed" pairs.

**After the calls:** four `outreach/preview_ready` WhatsApp sends failed (7 to 8 Dec). On 15 Dec the WhatsApp agent
asked for "any details about Sri Ganesh Sweets".

**Why the preview link never went:** the flagship's customer WhatsApp sender was then the Meta inbox number, and the
outreach templates are not approved there. That routing was fixed on 15 and 16 Dec. The sends now fall back to Twilio,
where the `outreach/*` templates have no approved Content SID: they go as free text, which fails outside the 24-hour
window. Approving them is a founder step, not code. The tools only said "failed", so nobody saw why.

**Root causes, and what fixes each:**

1. **The job's inputs and the contact row were never reconciled.** The name the call opened on, and the owner went on
   with, was never written to the contact, the site or the WhatsApp agent's context.
   - Fixed: startPreview saves the confirmed name before its consent check.
   - Fixed: details given on a call that opened on another business's name than the row's confirm the call's name
     (`addDetails`, `otherBusinessThan`).
   - Fixed: the site and WhatsApp {{2}} both use the contact's name.
   - Fixed: a corrected name drops the row's listing everywhere (`corrections().name`).
2. **Google facts were quoted without checking whose they are.**
   - Fixed: when a call is about another business than the row and nobody has confirmed which, the listing's numbers
     and place leave the agent's facts block (`callSlots`).
   - Fixed: once the name is confirmed, the old listing is dropped from the site, the studio and the stats.
3. **A claimed site was "rebuilt" from a call.**
   - Fixed: `mergeBrief` saves the brief on a claimed site but starts no run, logs `change_for_owner` for the team, and
     tells the agent the site is the owner's now, so it promises no redesign.
   - Fixed: `updateSketch` no longer touches a claimed site. It used to, when the contact was linked to the owner's
     account.
   - Not done here: a draft revision the owner can publish needs a revision model on `showcase_sites` and a publish step
     in the ecom dashboard (§5).
4. **The kind came from the list over what was said.**
   - Fixed: profession, palette, design style and photos follow the owner's words over a clashing category.
   - Fixed: kinds are scored instead of first-match (§2).
5. **A failed startPreview went unrecovered.**
   - Fixed: the confirmed name is kept even when the tool fails at consent.
   - Fixed: after the call, a startPreview that sent no link is logged as `preview_pending` with its reason, for the
     workflow's link step, the follow-up turn and the team. The link step then sends one even when an earlier link went.
   - Fixed: the send's own error (for example "not approved on the sending WhatsApp number yet") now reaches the agent
     and the run detail, not only "failed".
   - Fixed: the live and claim links after a publish (publishSite, and the publish queued for the end of a design) go
     through one sender (`build/publish-links.ts`). A link that did not go is logged as `publish_links_failed` with why,
     the claim link masked. A thrown send no longer fails the publish or skips the claim link.
   - Not done here: the link itself goes out through the workflow's link step and the `preview_ready` template, and
     those failed (§5).

Two code-level causes made it worse on the build side:

- `sketchCopy` took `categoryName(category) || deriveProfession(account)`, and `deriveProfession` could not read
  "we basically sell …".
- `kindOf` took the first match, so "Sweet shop … phones" was read as a bakery.

The regression fixtures for this case:

- `tests/lib/outreach/agent/runtime.test.ts`: a call about another business than the lead row.
- `tests/lib/outreach/agent/tools-showcase.test.ts`: the same, at the tools.
- `tests/lib/outreach/build.test.ts`: what the caller says wins, and a claimed site is never built.
- `tests/lib/outreach/lead-facts.test.ts`, `sketch-copy.test.ts` and `build-reconcile.test.ts`.

## 2. One source of truth

The contact is the single source of truth. Its `category`, `city` and `business_name` columns and `extra.brief` decide (lead-facts.ts precedence: staff > call = chat > input).

Every consumer now reads that contact:

| Consumer | Before | Now |
|---|---|---|
| Profession on the site (`businessWith`) | Category, even when it named another trade | Category unless it names another kind than what they said; else derived from their words; a stale one is cleared |
| Kind (palette, `uiStyle`, stock photos, mood pictures) | First kind matched in `category + whatTheyDo` | Scored kind of what they said, the category only when their words name none (`kindText`, `kindIndex`) |
| Site name / WhatsApp {{2}} | Run input name | Contact's name (`nameOf(c) \|\| input`) for both |
| Agent's "what you told us" (call, WhatsApp, `getLead`) | Replay of every `addDetails` event | `saidBrief(contact)`: brief parts a person said (provenance) |
| Listing facts (rating, reviews, years, notes, address, maps) | Kept after corrections | Dropped from the agent's facts block, the site's stats and the studio facts once a person names another business (`corrections().name`), trade or place |
| Studio `tagline` | The sketch's line, passed as "Their tagline" | Not passed; the studio writes its own |
| Studio `uiStyle` kept across runs | Always kept | Kept only while it suits the (corrected) kind |

## 3. The consistency check (build/reconcile.ts)

Before every full design run (`build/run.ts runOnce`), the run makes one model call:

- **How it runs:** `askJson`, feature `site_builder`, `modelHint: 'copy'`, platform-funded up to ₹5 inside the run's session budget. It always goes through the gateway.
- **What it reads:** the contact's records against the owner's own words. Those are the latest call's day of transcripts plus the WhatsApp replies since, plus the listing's notes unless corrected.
- **What it writes:**
  - **Contradictions:** a contradiction is acted on only when the owner's quote is found in what they actually said. Then it rewrites the category (kind of business) or the city as said on the call, never over staff. Unproven ones are only logged in the `brief_checked` event.
  - **Corrections flow everywhere:** after a correction the sketch is updated (`updateSketch`) before the design, so the contact, site details, theme and messages agree. The running build's hash moves with it, so no extra run is queued.
  - **Inferred fields:** what the call did not collect is inferred: audience, mood, tagline, about, offerings with one-line descriptions, standout points and the profession (only when a quote backs it). These are stored apart in `extra.inferred` and tied to the brief's hash, so a changed brief drops them.
- **No invented facts:** every inferred line passes the starter's claim filter (`makesClaim`), so no numbers, prices, ratings, reviews, years, boasts, phones, emails or links.

How the inferred values are used:

- **Site details:**
  - The tagline goes on the site (English sites only).
  - The about is used only when the owner's words give none.
  - Services get the inferred descriptions and offerings. All are marked `ai`, so the editor shows them as suggestions.
- **Studio:** they reach the studio in `notes`, labelled "Inferred from the call, not the owner's words and not facts". An inferred about never goes in as `about`, which the studio reads as the owner's words.
- **Owner's words win:** whatever a person said always takes precedence over an inferred value.

## 4. Field-by-field audit

Ecom: the owner fills the Details step and the studio questions, then picks one of three directions (`api/(ecom)/ecom/onboard/studio/*`).

Call: the agent fills `extra.brief` through tools, and `build/run.ts` builds unattended.

| Input | Ecom | Call (before) | Call (now) |
|---|---|---|---|
| `storeName` | Owner types it | Run input name (could differ from the contact) | Contact's name |
| Profession / category | Owner types it | Input category, even a wrong one | What they said; corrected by the check |
| `sell` | Owner's words | `whatTheyDo` | Same |
| `tagline` | Owner's own | Sketch's audience line sent as "Their tagline" | Not sent; inferred one shown on the sketch only |
| `about` | Owner's own | Sketch's tidy copy of `whatTheyDo` | Same; inferred about only on the site, never as their words |
| `audience` | Asked | Only if said | Said, else inferred (in notes, marked) |
| `mood` | Asked | Only if said | Said, else inferred (in notes, marked) |
| `uiStyle` | Owner picks | From the first kind matched (could be the wrong trade) | Named look, else one of the styles that suit the said kind, re-picked when the kind changes |
| `references` | Up to 3 sites | None | None (a call cannot give links; gap kept) |
| `logoUrl` | Uploaded | None | None (gap kept; the design uses the name) |
| `notes` | Owner's words | Highlights, change requests, language | Plus the inferred block (offerings, standout, feel), marked |
| `facts` | None | Listing numbers, even stale/example ones | Only while no person contradicted the listing |
| `contact` / hours / address | Details step | Said on the call | Same; address dropped with a corrected place or business |
| Services | Starter, from the brief | Sketch's bare titles blocked the starter forever | Titles with inferred descriptions; the build's starter fills any still bare (`bareServices`, `starterFill`), keeping the owner's titles first |
| Photos | Owner's uploads + mood pictures | Stock for the first-matched kind | Stock for the said kind; mood pictures as on ecom |
| Directions | Three, owner picks | One (unattended) | One (by design: no one to pick) |
| Model, budget, free generation | `deep` model, session budget | Same | Same, plus ₹5 for the check |

## 5. Gaps kept on purpose and follow-ups outside this change

1. **A claimed site's redesign as a draft revision (done):** what the owner says on a call or WhatsApp for a claimed
   site is built as a new version beside it (`showcase_site_revisions`, `outreach/build/revision.ts`), never onto the
   site or their studio. It is the first design's generation on the 'deep' hint, platform-funded within the Showcase
   free cap, 3 a day per site, one open at a time. The ecom Showcase dashboard shows it being made, ready (Preview,
   Publish, Discard) or failed, in all 9 languages. Publish compiles its page onto the site, merges the details and
   content it changes and moves the owner's studio to it. The agent tells the owner it is waiting on their dashboard
   and never that the site changed. Left: no QA pass on a version (`qa.ts` writes to a studio session); a build cut
   off by a pod restart shows as failed after 15 minutes and is not retried; `requestChange` still refuses claimed
   sites rather than adding to the brief.
2. **The `outreach/*` templates on Twilio:** they need approved Content SIDs (preview_ready, site_live, claim and the
   rest). Until then a link outside the 24-hour window fails. This is a founder step.
3. **Workflow call node facts (done):** every call job's facts go through `callContext`
   (`workflows/nodes/shared.ts`). When the facts name another business than the lead row's, the listing's numbers and
   place are left out of the job (`sameBusinessFacts` in `lead-facts.ts`).
4. **References and logo:** a call cannot collect either. A later WhatsApp step could ask for a logo photo.
5. **Workflow tests reuse a test number's contact (done):** a top-level test run of a test number first calls
   `forgetSaid` (`lead-facts.ts`). It puts back the values the person's words replaced, drops `extra.brief`,
   `inferred` and the person stamps, records `test_facts_reset`, then upserts this test's inputs again (`runs.ts
   startRun`). Live runs, child runs and re-runs keep what was learned. A dry test of a test number resets too.
6. **Example values submitted as real inputs (done):** a new test row starts blank, with the example as a placeholder
   (`TestRunForm`). Test step sends the pinned row or nothing (`pinnedInput`, `dry-run.ts testStep`). Examples still fill
   the expression previews, where nothing is sent. Rows pinned earlier while examples were prefilled keep those values.
7. **Places `category` is the search query (done):** the import stores the place's own kind (`placeCategory` in
   `places/model.ts`): `primaryTypeDisplayName`, else `primaryType` in words, else its first specific type, else the
   query. The two type fields are Pro and the mask already holds Enterprise fields, so the search costs the same.
   Searches stored before the change lack them and fall back to `types`.
8. **`session.ts knownBrief` (done):** removed. The admin skills preview reads `saidBrief`, like the live agent.
9. **`prompt.ts` (done):** a listing's numbers and place get their own block, "From a public listing, not confirmed",
   with the rule to ask before mentioning any as theirs. They join the main block only once the person gave the
   business name themselves and the call is about that same business (`listingConfirmed` in `callSlots`).
10. **Studio inferred input (done):** `StudioAnswers.inferred` (kind, audience, mood, offerings, standout, tagline)
    replaces the notes line. The brief prompts label it "Inferred, not the owner's words and not facts". `aboutFrom:
    'drafted'` makes `showcaseBrief` and the starter content call the about "drafted for them (not their words)". The
    outreach build always sends `aboutFrom: 'drafted'`. Left for the studio's own files: `prompts.ts` and `plan.ts` still
    describe the about as "the story in their words" (`plan.ts:625`); they could read `brief.aboutFrom`.
