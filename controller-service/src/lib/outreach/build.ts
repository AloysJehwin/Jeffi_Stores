import { cleanBusiness } from '@/lib/showcase/clean'
import { mintPreview } from '@/lib/showcase/preview-token'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseBusiness } from '@/lib/showcase/types'
import { publishOwnerShowcase } from '@controller/lib/showcase-builder/publish'
import { styleSite, type DetailField } from '@controller/lib/showcase-builder/change-site'
import { recipeOf } from '@controller/lib/showcase-builder/design'
import { firstDesign } from '@controller/lib/showcase-builder/pick'
import { syncShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { siteAiKnownDown } from '@/lib/site/ai-status'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { findOrCreateOwnerByContact } from '@/lib/tenant-registry'
import { createClaimToken, siteHolderId, transferOutreachSite } from './claim'
import { getContact } from './contacts'
import { recordEvent } from './events'
import { canTransition, transition } from './state'
import type { ContactStatus, OutreachContact } from './types'
import { businessWith, mergeBriefs, missingOf, readBrief, readInferred, readyToBuild, siteLanguageCode, wordsHash, type LeftOut, type OutreachBrief, type StoredBrief } from './build/brief'
import { designOf, isRunning, MAX_BUILDS, planRun, readBuild, withContact, writeExtra, type BuildState, type DesignState, type Wish } from './build/state'
import { createOutreachDraft } from './build/sketch'
import { startRun } from './build/run'
import { dropSketchPhotos, fillSketch, startPictures, writeFirstLink } from './build/sketch-content'
import { kindPalette, kindText } from './build/sketch-copy'
import { contactFacts, currentFacts, dropReviews, factStatsOf, heldBrief, mergeFacts, pastedReviews, readFacts, refreshFactStats, type BuildFacts } from './build/facts'
import { leadOf, type BriefPatch, type BuildSeed } from './build/patch'
import { corrections, joinPlans, nameOf, otherName, personSaid, planFacts, readStamps, tradeOf, withPlan, writeFacts, type FactSource } from './lead-facts'
import { changePage, SORRY, together, type ChangeResult } from './build/change'
import { newWish, tellWish, tellWishes, asWish } from './build/wishes'
import { askedBack, besides, takenOff } from './build/leave-out'
import { requestRevision, type RevisionAsk } from './build/revision'
import { pinLater, pinnedNow } from './build/map-pin'

// The in-call Showcase build (OUTREACH_AND_ECOM_ADS_PLAN.md §2–3), behind the call tools and the WhatsApp bot:
//   startDraft    a draft held by the outreach owner, wearing its one ready-made design at once, and its preview link
//   mergeBrief    the progressive brief (outreach_contacts.extra.brief); the page's details follow it at once, and its
//                 words are written in the background once a person says what they do (build/run.ts)
//   requestChange a change done on the page by the design engine, as the portal's are (build/change.ts)
//   publish       live (the 7-day trial starts, preview links drop to 30 minutes) plus a claim link; a yes before the design
//                 is done waits (publishOrQueue) and goes out when the build ends (build/auto-publish.ts)
//   linkOwner     an email given on the call: the ecom account it names (found or made) takes the site at once
// Generation state is extra.build (build/state.ts). Nothing here sends a message.

export type { OutreachBrief } from './build/brief'

export type OutreachBuildCode = 'no_contact' | 'opted_out' | 'no_site' | 'not_built' | 'building' | 'details' | 'claimed' | 'publish_failed'

/** A refusal the caller can say as it is. */
export class OutreachBuildError extends Error {
  constructor(
    readonly code: OutreachBuildCode,
    message: string
  ) {
    super(message)
    this.name = 'OutreachBuildError'
  }
}

const seedText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export type { BriefPatch, BuildSeed } from './build/patch'

/** The seed's brief fields (those with a value). */
function seedBrief(seed?: BuildSeed): OutreachBrief {
  const out: OutreachBrief = {}
  // Its `language` is the call's: the site is English (mergeBrief).
  for (const k of ['whatTheyDo', 'address', 'hours'] as const) if (seedText(seed?.[k])) out[k] = seedText(seed?.[k])
  const hl = (seed?.highlights ?? []).map(seedText).filter(Boolean)
  if (hl.length) out.highlights = hl
  return out
}

/** Their trade as far as we have it: what they said, else what the lead came with (the run's, then the contact's category). None once they named another business (`named`: now) without saying what it does. */
function broughtTrade(c: OutreachContact, seed?: BuildSeed, named?: string | null): string {
  if (personSaid(c, 'whatTheyDo') && c.category) return c.category
  return corrections(c).name || (!!named && otherName(nameOf(c), named)) ? '' : seedText(seed?.whatTheyDo) || c.category || ''
}

/** The seed's real data (those with a value). */
const seedFacts = (seed?: BuildSeed): BuildFacts => readFacts(seed ?? {})

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The contact's facts (stored, then its lead row), then the seed's for the gaps. */
const factsFor = (c: OutreachContact, seed?: BuildSeed): BuildFacts => mergeFacts(currentFacts(c, seedFacts(seed)), contactFacts(c))

/** factsFor, saved on the contact when that adds something. */
async function saveFacts(contact: OutreachContact, seed?: BuildSeed): Promise<BuildFacts> {
  const facts = factsFor(contact, seed)
  const stored = readFacts(rec(contact.extra).facts)
  if (Object.keys(facts).length && JSON.stringify(facts) !== JSON.stringify(stored)) {
    await withContact(contact.id, (c, tx) => writeExtra(tx, c.id, { facts: mergeFacts(readFacts(rec(c.extra).facts), facts) })).catch(err => console.warn(`[outreach-build] facts not saved for ${contact.id}: ${errText(err)}`))
  }
  return facts
}

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

/** The contact's status moved on (a contact still in its call goes through interested); never fails the build. */
async function advance(c: Pick<OutreachContact, 'id' | 'status'>, to: ContactStatus, data: Record<string, unknown>): Promise<void> {
  try {
    if (c.status === to) return
    if (!canTransition(c.status, to)) {
      if (!(c.status === 'calling' && canTransition('interested', to))) return
      await transition(c, 'interested', { actor: 'build', data })
    }
    await transition(c, to, { actor: 'build', data })
  } catch (err) {
    console.warn(`[outreach-build] status ${to} not set for ${c.id}: ${errText(err)}`)
  }
}

const STOPPED: ContactStatus[] = ['opted_out', 'suppressed', 'dnd']

/** The contact, unless it is unknown or asked not to be contacted (nothing is built for those). */
export async function contactOrThrow(contactId: string): Promise<OutreachContact> {
  const c = await getContact(contactId).catch(() => null)
  if (!c) throw new OutreachBuildError('no_contact', 'I could not find this business in our list.')
  if (c.opted_out_at || STOPPED.includes(c.status)) throw new OutreachBuildError('opted_out', 'This business asked us not to contact them, so nothing more is built.')
  return c
}

/** A draft's empty address and hours take what came with the lead. */
function withHeld(business: ShowcaseBusiness, site: Pick<ShowcaseSiteRow, 'status'>, c: OutreachContact): ShowcaseBusiness {
  if (site.status !== 'draft') return business
  const { address, hours } = heldBrief(c)
  return { ...business, ...(!business.address && address ? { address } : {}), ...(!business.hours && hours ? { hours } : {}) }
}

export async function startDraft(contactId: string, input: { businessName: string; language: string }, seed?: BuildSeed, opts?: { photos?: boolean }): Promise<{ siteId: string; previewUrl: string }> {
  const t0 = Date.now()
  const contact0 = await contactOrThrow(contactId)
  const holderId = await siteHolderId(contact0)
  const facts = await saveFacts(contact0, seed)
  // The contact's name, the one its messages use (WhatsApp's {{2}}); the one passed in only when it has none. Its number is no name: the site's address is made from this.
  const given = input.businessName === contact0.phone ? '' : input.businessName
  const nameFor = (c: OutreachContact) => cleanBusiness({ name: nameOf(c) || given }).name
  const made = await withContact(contactId, async (c0, tx) => {
    const trade = broughtTrade(c0, seed)
    const plan = planFacts(c0, { businessName: given, whatTheyDo: trade, category: trade, city: seed?.city, address: seed?.address, hours: seed?.hours }, 'input')
    await writeFacts(tx, c0.id, plan)
    const c = withPlan(c0, plan)
    const existing = c.showcase_site_id ? await getShowcaseById(c.showcase_site_id) : null
    if (existing) return { site: existing, created: false, contact: c }
    const held = heldBrief(c)
    const business = pinnedNow(cleanBusiness({ name: nameFor(c), profession: trade && (c.category || ''), city: c.city || '', address: held.address, hours: held.hours, mapUrl: facts.mapsUrl || '' }))
    if (business.name.length < 2) throw new OutreachBuildError('details', 'I need the name of the business to start the site.')
    const site = await createOutreachDraft(holderId, business, c.city)
    await writeExtra(tx, c.id, { build: { ...readBuild(c.extra), callLanguage: input.language } }, { showcaseSiteId: site.id })
    return { site, created: true, contact: c }
  })
  let site: ShowcaseSiteRow = made.site
  const name = nameFor(made.contact)
  const ours = site.ownerId === holderId
  if (ours && !made.created) {
    const business = withHeld(name.length >= 2 ? { ...site.business, name } : site.business, site, made.contact)
    if (JSON.stringify(business) !== JSON.stringify(site.business)) site = (await updateShowcase(site.id, { business })) ?? site
  }
  // The first link is complete without AI: the listing's numbers, pasted reviews and the everyday questions at once.
  const undesigned = ours && !readBuild(made.contact.extra).builtAt
  if (undesigned) {
    await writeFirstLink(site.id, site.business, facts, made.contact.city, siteLanguageCode(readBrief(made.contact.extra)))
    site = (await getShowcaseById(site.id)) ?? site
  }
  // Its one design: new, or one that never landed (a crash between the draft and its design). Picked for what the site
  // has, in the colours of the look they named or that suit their kind of business, unlike the last sites of its trade.
  let theme: string | null = null
  if (ours && !site.page) {
    const b0 = readBrief(made.contact.extra)
    const kind = kindPalette(kindText(tradeOf(made.contact, seedText(seed?.whatTheyDo)), b0.whatTheyDo ?? seedText(seed?.whatTheyDo)))
    const worn = await firstDesign(site, { wish: b0.style, kind }).catch(err => ({ ok: false as const, error: errText(err) }))
    const recipe = worn.ok ? recipeOf(worn.session) : null
    if (recipe) theme = `${recipe.id}.${recipe.colours}`
    else {
      console.warn(`[outreach-build] no design for ${contactId}: ${worn.ok ? 'none worn' : worn.error}`)
      await recordEvent(contactId, 'sketch_failed', { actor: 'build', data: { site_id: site.id } }).catch(() => {})
    }
  }
  // A short map link is followed after the answer; the page shows the map once its place is known.
  if (ours) void pinLater(site.id, site.business)
  // Nothing waits for its pictures. mergeBrief starts them itself, once what they said is saved (`photos: false`).
  if (undesigned && opts?.photos !== false) startPictures(site, readBrief(made.contact.extra), { id: contactId, category: tradeOf(made.contact, seedText(seed?.whatTheyDo)), city: made.contact.city })
  const preview = await mintPreview(site.id)
  if (!preview) throw new OutreachBuildError('no_site', 'The site could not be found.')
  // The admin contact page reads the links from the events (contacts have no URL columns).
  if (made.created) {
    await recordEvent(contactId, 'draft_started', { actor: 'build', data: { site_id: site.id, slug: site.slug, theme, ms: Date.now() - t0, previewUrl: preview.url, expiresAt: preview.expiresAt } })
    await advance(made.contact, 'building', { site_id: site.id })
  } else await recordEvent(contactId, 'preview_link', { actor: 'build', data: { site_id: site.id, previewUrl: preview.url, expiresAt: preview.expiresAt } })
  return { siteId: site.id, previewUrl: preview.url }
}

/** The page follows the brief: its details (shown live), the studio's answers, and until the words are written the sketch's own. */
export async function updateSketch(c: OutreachContact, brief: StoredBrief, build: BuildState, seed?: BuildSeed, opts?: { photos?: boolean }): Promise<void> {
  const stale = corrections(c)
  const category = tradeOf(c, seedText(seed?.whatTheyDo))
  const city = c.city || seedText(seed?.city) || null
  const site = c.showcase_site_id ? await getShowcaseById(c.showcase_site_id) : null
  // A claimed site is the owner's, held under their account like one they gave an email for: never touched from here.
  if (!site || c.status === 'claimed' || site.ownerId !== (await siteHolderId(c))) return
  // Reviews pasted for the lead are another business's once they name another business or trade.
  if (stale.name || stale.trade) await dropReviews(site.id, pastedReviews(c, seed)).catch(err => console.warn(`[outreach-build] reviews not dropped for ${c.id}: ${errText(err)}`))
  const inferred = readInferred(c.extra, brief)
  let business = businessWith(site.business, brief, category, inferred)
  // The input's address, hours and map are of another place or business than the one they said, its trade of another business.
  if (stale.place || stale.name) business = cleanBusiness({ ...business, address: brief.address ?? '', hours: brief.hours ?? '', mapUrl: '', ...(category || brief.whatTheyDo ? {} : { profession: '' }) })
  business = withHeld(business, site, c)
  const fresh = JSON.stringify(business) === JSON.stringify(site.business) ? site : ((await updateShowcase(site.id, { business })) ?? site)
  const session = await getStudioSession(site.ownerId, 'showcase', site.id)
  if (!session) return
  await syncShowcaseStudio(session, fresh)
  // Filled until the words are written (the caller watches the page meanwhile); then the words and the design stay, and
  // only the numbers follow what is known now (a correction they gave beats the start form).
  if (build.builtAt) {
    await refreshFactStats(fresh, factStatsOf(factsFor(c, seed), city || fresh.business.city, siteLanguageCode(brief))).catch(err => console.warn(`[outreach-build] numbers not refreshed for ${c.id}: ${errText(err)}`))
    return
  }
  await fillSketch(fresh, brief, { id: c.id, category, city, inferred }, factsFor(c, seed), { photos: opts?.photos }).catch(err => console.warn(`[outreach-build] sketch not filled for ${c.id}: ${errText(err)}`))
}

/** The owner claimed the site: it is theirs, and nothing from outreach changes or rebuilds it. */
async function ownedSite(c: OutreachContact): Promise<boolean> {
  if (c.status === 'claimed') return true
  const site = c.showcase_site_id ? await getShowcaseById(c.showcase_site_id) : null
  return !!site && site.ownerId !== (await siteHolderId(c))
}

/**
 * `partial` is what its `source` says (an input unless an agent tool names the caller or the chat); `seed` fills gaps.
 * `hold` saves the brief without starting the design and `sketch: false` leaves the sketch alone: the Business facts step (build/steps.ts).
 * On a site its owner claimed the brief is saved and the change logged for the team (change_for_owner); what they say on
 * a call or chat is built as a new version beside the site for them to publish from their dashboard (build/revision.ts,
 * `revision`), never onto it.
 */
export async function mergeBrief(contactId: string, partial: BriefPatch, seed?: BuildSeed, opts?: { unlimited?: boolean; hold?: boolean; sketch?: boolean; source?: FactSource }): Promise<{ building: boolean; missing: (keyof OutreachBrief)[]; design: DesignState; aiDown: boolean; owned: boolean; needsName?: boolean; revision?: RevisionAsk | null }> {
  const contact = await contactOrThrow(contactId)
  const language = (personSaid(contact, 'language') && contact.language) || seedText(seed?.language) || contact.language || 'en'
  const owned = await ownedSite(contact)
  // A Showcase is made in English (other languages through the Multilingual add-on): a site language said now is not taken.
  const said = Object.fromEntries(Object.entries(partial ?? {}).filter(([k, v]) => v != null && k !== 'language')) as BriefPatch
  // On a call or chat the seed only fills gaps: the log names what they told us.
  const source = opts?.source ?? 'input'
  const person = source !== 'input'
  let hasSite = !!contact.showcase_site_id
  if (!hasSite && !owned) {
    // A site's address is made from its name: one they just gave comes first, and before there is any the details are only saved.
    const named = (person && said.businessName) || ''
    if (named) await withContact(contactId, (c, tx) => writeFacts(tx, c.id, planFacts(c, { businessName: named }, source)))
    const name = named || nameOf(contact) || seedText(seed?.businessName)
    if (name) {
      await startDraft(contactId, { businessName: name, language }, seed, { photos: false })
      hasSite = true
    }
  }
  const given = Object.keys(person ? said : { ...seedBrief(seed), ...said })
  const r = await withContact(contactId, async (c, tx) => {
    const trade = broughtTrade(c, seed, person ? said.businessName : null)
    const filled = planFacts(c, { ...leadOf(seedBrief(seed)), whatTheyDo: trade, category: trade, businessName: seed?.businessName, city: seed?.city }, 'input')
    const told = planFacts(withPlan(c, filled), leadOf(said), source, { refresh: true })
    const facts = joinPlans(filled, told)
    // The site's language is one a person chose (call, chat, staff); one an input set before is the call's and goes.
    const chosen = readBrief(withPlan(c, facts).extra)
    if (chosen.language && !personSaid(withPlan(c, facts), 'siteLanguage')) facts.brief = { ...chosen, language: undefined }
    // The years they say beat the start form's everywhere, numbers band too (contactFacts reads them last).
    const years = person ? readFacts({ yearsRunning: said.yearsRunning }).yearsRunning : undefined
    const saidFacts = years ? { ...rec(rec(c.extra).saidFacts), yearsRunning: years } : null
    const planned = withPlan(c, facts)
    const row = saidFacts ? { ...planned, extra: { ...rec(planned.extra), saidFacts } } : planned
    const brief = readBrief(row.extra)
    const build = readBuild(c.extra)
    const renamed = told.changed.includes('businessName') && corrections(row).name && !personSaid(row, 'whatTheyDo')
    const newTrade = !!(told.newTrade || renamed)
    // The words are written once a person has spoken (the call answered, or a chat), and again only for another trade
    // they name; nothing else starts a run. Before anyone spoke the ready-made page goes out as it is (wordsWait).
    // While the site AI is known down none starts: the page keeps its ready-made words.
    const spoke = person || Object.values(readStamps(row.extra)).some(st => !!st && st.source !== 'input')
    const due = hasSite && !opts?.hold && !owned && readyToBuild(brief) && (newTrade || (!build.builtAt && !isRunning(build)))
    const run = due && spoke ? planRun(build, wordsHash(brief), Date.now(), siteAiKnownDown(), opts?.unlimited ? Infinity : MAX_BUILDS) : { action: 'none' as const, next: due && !build.builtAt ? { ...build, wordsWait: true } : build }
    const plan = run.action === 'start' ? { ...run, next: { ...run.next, wordsWait: undefined } } : run
    await writeFacts(tx, c.id, facts, { brief, build: plan.next, ...(saidFacts ? { saidFacts } : {}) })
    await recordEvent(c.id, 'brief_updated', { actor: 'build', data: { keys: given } }, tx)
    if (owned && given.length) await recordEvent(c.id, 'change_for_owner', { actor: 'build', data: { keys: given, site_id: c.showcase_site_id } }, tx)
    if (plan.next.waitingOnAi && !build.waitingOnAi) await recordEvent(c.id, 'build_waiting_ai', { actor: 'build' }, tx)
    if (plan.action !== 'none') await recordEvent(c.id, plan.action === 'start' ? 'build_started' : 'build_queued', { actor: 'build', data: { build: plan.next.builds } }, tx)
    await tellWishes(c.id, plan.told, tx)
    return { contact: row, brief, plan, newTrade }
  })
  // The sketch's photos were searched for the old trade (a claimed site's new version drops them instead).
  if (r.newTrade && !owned && !r.plan.next.builtAt && r.contact.showcase_site_id) await dropSketchPhotos(r.contact.showcase_site_id).catch(err => console.warn(`[outreach-build] old photos not dropped for ${contactId}: ${errText(err)}`))
  if (opts?.sketch !== false && !owned) await updateSketch(r.contact, r.brief, r.plan.next, seed).catch(err => console.warn(`[outreach-build] sketch not updated for ${contactId}: ${errText(err)}`))
  // A look they describe goes onto the design they have: its colours, or another design of that look.
  const siteId = r.contact.showcase_site_id
  if (person && said.style && !owned && siteId) {
    const site = await getShowcaseById(siteId).catch(() => null)
    if (site) await styleSite(site, said.style).catch(err => console.warn(`[outreach-build] look not changed for ${contactId}: ${errText(err)}`))
  }
  if (r.plan.action === 'start') startRun(contactId, r.plan.next.runId!)
  const asked = owned && !opts?.hold && (opts?.source === 'call' || opts?.source === 'chat')
  const revision = asked
    ? await requestRevision(contactId, opts?.source).catch(err => {
        console.warn(`[outreach-build] new version not started for ${contactId}: ${errText(err)}`)
        return null
      })
    : null
  return { building: isRunning(r.plan.next), missing: missingOf({ ...heldBrief(r.contact), ...(person ? {} : r.brief) }), design: designOf(r.plan.next), aiDown: !!r.plan.next.waitingOnAi || siteAiKnownDown(), owned, ...(hasSite || owned ? {} : { needsName: true }), ...(owned ? { revision } : {}) }
}

const detailNames = (keys: LeftOut[]) => keys.map(k => (k === 'hours' ? 'opening hours' : k)).join(' and ')

/** Details they want off the site: the brief remembers it, and the page stops showing them. */
async function takeOff(contactId: string, leaveOut: LeftOut[]): Promise<ChangeResult> {
  const c = await withContact(contactId, async (c0, tx) => {
    const before = readBrief(c0.extra)
    // Beside the brief for when they want it again (putBack).
    const kept = Object.fromEntries(leaveOut.filter(k => before[k]).map(k => [k, before[k]]))
    const extra = { brief: mergeBriefs(before, { leaveOut }), leftOut: { ...rec(rec(c0.extra).leftOut), ...kept } }
    await writeExtra(tx, c0.id, extra)
    await recordEvent(c0.id, 'details_left_out', { actor: 'build', data: { leftOut: leaveOut } }, tx)
    return { ...c0, extra: { ...rec(c0.extra), ...extra } }
  })
  await updateSketch(c, readBrief(c.extra), readBuild(c.extra))
  return { ok: true, summary: `Done. The ${detailNames(leaveOut)} won't show on your website.` }
}

/** Details they had taken off, wanted again: shown as we last had them. */
async function putBack(contactId: string, keys: LeftOut[]): Promise<ChangeResult> {
  const { c, lost } = await withContact(contactId, async (c0, tx) => {
    const stored = readBrief(c0.extra)
    const shown = { ...stored, leaveOut: (stored.leaveOut ?? []).filter(k => !keys.includes(k)) }
    const held = heldBrief({ ...c0, extra: { ...rec(c0.extra), brief: shown } })
    const kept = rec(rec(c0.extra).leftOut)
    const { name, place } = corrections(c0)
    const back: Pick<StoredBrief, LeftOut> = {}
    for (const k of keys) {
      // What came with the lead was for the business or place it named, not for one they gave since.
      const v = (personSaid(c0, k) || !(name || place) ? seedText(kept[k]) : '') || held[k]
      if (v) back[k] = v
    }
    const brief = mergeBriefs(shown, back)
    await writeExtra(tx, c0.id, { brief })
    if (Object.keys(back).length) await recordEvent(c0.id, 'details_shown_again', { actor: 'build', data: { shownAgain: Object.keys(back) } }, tx)
    return { c: { ...c0, extra: { ...rec(c0.extra), brief } }, lost: keys.filter(k => !back[k]) }
  })
  await updateSketch(c, readBrief(c.extra), readBuild(c.extra))
  if (lost.length) return { ok: false, tell: true, summary: `We no longer have their ${detailNames(lost)}: ask, then save the answer with addDetails.` }
  return { ok: true, summary: `Done. The ${detailNames(keys)} will show on your website again.` }
}

/** One change asked for, told as a wish (build/wishes.ts): its id comes back with the answer. */
export async function requestChange(contactId: string, instruction: string, opts?: { unlimited?: boolean }): Promise<ChangeResult> {
  const text = (typeof instruction === 'string' ? instruction : '').replace(/\s+/g, ' ').trim().slice(0, 300)
  if (text.length < 3) return { ok: false, summary: 'What would you like me to change on the site?' }
  const wish = newWish(text)
  await tellWish(contactId, 'change_requested', wish).catch(() => {})
  return { ...(await changeFor(contactId, wish, opts)), changeId: wish.id }
}

async function changeFor(contactId: string, wish: Wish, opts?: { unlimited?: boolean }): Promise<ChangeResult> {
  let text = wish.asked
  let done: ChangeResult | null = null
  const no = async (r: ChangeResult, why: string) => (await tellWish(contactId, 'change_failed', wish, { reason: why }).catch(() => {}), r)
  try {
    const contact = await getContact(contactId)
    if (contact && (contact.opted_out_at || STOPPED.includes(contact.status))) return no({ ok: false, summary: 'Nothing more can be changed for this business.', ...(contact.opted_out_at || contact.status !== 'dnd' ? { error: 'opted_out' } : {}) }, 'stopped')
    const site = contact?.showcase_site_id ? await getShowcaseById(contact.showcase_site_id) : null
    if (!contact || !site) return no({ ok: false, summary: "I haven't started your site yet. Let me do that first." }, 'no site yet')
    if (contact.status === 'claimed' || site.ownerId !== (await siteHolderId(contact))) return no({ ok: false, summary: 'The site is yours now, so you can change it from your dashboard.' }, 'claimed')
    const off = takenOff(text)
    if (off.length) {
      done = await takeOff(contactId, off)
      text = besides(text, 'off')
    }
    const back = askedBack(text).filter(k => readBrief(contact.extra).leaveOut?.includes(k))
    if (back.length) {
      done = together(done, await putBack(contactId, back))
      text = besides(text, 'back')
    }
    if (done && !text) return (await tellWishes(contactId, [{ kind: 'change_started', wish: asWish(wish, 'detail', 'the details') }, { kind: done.ok ? 'change_applied' : 'change_failed', wish: asWish(wish, 'detail', 'the details'), ...(done.ok ? {} : { reason: 'that detail is not known yet' }) }]).catch(() => {}), done)
    const rest = done?.ok ? { ...wish, partly: true } : wish
    // Onto the page at once, while its words are written too: the engine changes only what the wish names.
    return together(done, await changePage(contactId, site.id, rest, text, (field, value) => saveCallDetail(contactId, field, value, opts)))
  } catch (err) {
    console.warn(`[outreach-build] change failed for ${contactId}: ${errText(err)}`)
    await tellWish(contactId, 'change_failed', wish, { reason: errText(err) }).catch(() => {})
    return together(done, SORRY)
  }
}

/** A detail asked for as a change goes into the brief, which the site's details follow (updateSketch); the others onto the site. */
async function saveCallDetail(contactId: string, field: DetailField, value: string, opts?: { unlimited?: boolean }): Promise<boolean | null> {
  if (field !== 'hours' && field !== 'address' && field !== 'city') return null
  await mergeBrief(contactId, { [field]: value }, undefined, { source: 'call', unlimited: opts?.unlimited })
  return true
}

/** The words are not coming soon: their run failed, the site AI is down, the runs are spent, or they wait for a person to speak. The page can go live as it is. */
export const sketchWillDo = (b: BuildState, maxBuilds = MAX_BUILDS) => b.state === 'failed' || !!b.waitingOnAi || b.builds >= maxBuilds || !!b.wordsWait || siteAiKnownDown()

/** Pictures on the site that are not sketch placeholders; null when there is no such site. */
export async function sitePictures(siteId: string, withSketch = false): Promise<number | null> {
  const site = await getShowcaseById(siteId)
  return site ? (site.content?.pictures ?? []).filter(p => withSketch || !p.sketch).length : null
}

/** claimUrl is null when the site already sits in the owner's own account (an email given on the call). design is what went live. */
export async function publish(contactId: string, opts?: { unlimited?: boolean }): Promise<{ liveUrl: string; claimUrl: string | null; design: 'design' | 'sketch' }> {
  const contact = await contactOrThrow(contactId)
  const site = contact.showcase_site_id ? await getShowcaseById(contact.showcase_site_id) : null
  if (!site) throw new OutreachBuildError('no_site', "There's no site to publish yet.")
  if (contact.status === 'claimed') throw new OutreachBuildError('claimed', 'The site has already been claimed by its owner.')
  const build = readBuild(contact.extra)
  let design: 'design' | 'sketch' = 'design'
  if (!build.builtAt) {
    if (isRunning(build)) throw new OutreachBuildError('building', "Your site is still being designed. It'll be ready in a minute or two.")
    if (!readyToBuild(readBrief(contact.extra))) throw new OutreachBuildError('not_built', 'Tell me a little about what your business does first.')
    // The full design failed or can't run: the sketch is a complete, themed site with their details, and it goes live now.
    if (!sketchWillDo(build, opts?.unlimited ? Infinity : MAX_BUILDS)) throw new OutreachBuildError('not_built', "Your site isn't designed yet. I'm starting its design now.")
    design = 'sketch'
  }
  if (site.ownerId !== (await siteHolderId(contact))) throw new OutreachBuildError('claimed', 'The site has already been claimed by its owner.')
  const r = await publishOwnerShowcase(site.ownerId, site.id)
  if (!r.ok) {
    if (r.code === 'details') throw new OutreachBuildError('details', 'Before it goes live I need a phone number, WhatsApp number or email for the site.')
    if (r.code === 'running') throw new OutreachBuildError('building', "I'm just finishing an update to your site. Give me a minute and I'll publish it.")
    if (r.status === 404) throw new OutreachBuildError('claimed', 'The site has already been claimed by its owner.')
    throw new OutreachBuildError('publish_failed', "The site couldn't go live just now. Let me try again in a moment.")
  }
  // A site already in the owner's account needs no claim link.
  const claim = contact.owner_id ? null : await createClaimToken(contactId)
  if (!contact.owner_id && !claim) throw new OutreachBuildError('claimed', 'The site has already been claimed by its owner.')
  await recordEvent(contactId, 'published', {
    actor: 'build',
    data: { site_id: site.id, slug: r.site.slug, first: r.first, trial_ends_at: r.site.trialEndsAt, liveUrl: r.url, design, claimLinkCreated: !!claim, ...(claim ? { claimExpiresAt: claim.expiresAt } : { owner_id: contact.owner_id }) },
  })
  await advance(contact, 'published', { site_id: site.id })
  return { liveUrl: r.url, claimUrl: claim?.url ?? null, design }
}

export type PublishOutcome = { queued: false; liveUrl: string; claimUrl: string | null; design: 'design' | 'sketch' } | { queued: true; started: boolean }

/**
 * A yes to going live. Published when the design is done, or as the sketch when the full design failed or the site AI
 * is down; while a design runs it is remembered (extra.build.publishWhenReady) and published, with its links sent, when
 * the build ends. Nothing built yet starts the build now. Refuses (not_built) only when the brief lacks what they do.
 */
export async function publishOrQueue(contactId: string, opts?: { unlimited?: boolean }): Promise<PublishOutcome> {
  try {
    return { queued: false, ...(await publish(contactId, opts)) }
  } catch (e) {
    if (!(e instanceof OutreachBuildError) || (e.code !== 'building' && e.code !== 'not_built')) throw e
    const started = await queuePublish(contactId, opts)
    if (started === null) throw e
    return { queued: true, started }
  }
}

/** Sets publishWhenReady and starts the build when none runs. Null when nothing will ever finish to publish it. */
async function queuePublish(contactId: string, opts?: { unlimited?: boolean }): Promise<boolean | null> {
  const r = await withContact(contactId, async (c, tx) => {
    const brief = readBrief(c.extra)
    const build = readBuild(c.extra)
    const plan = isRunning(build) ? { action: 'none' as const, next: build } : readyToBuild(brief) ? planRun(build, wordsHash(brief), Date.now(), siteAiKnownDown(), opts?.unlimited ? Infinity : MAX_BUILDS) : null
    if (!plan || (plan.action === 'none' && !isRunning(plan.next))) return null
    await writeExtra(tx, c.id, { build: { ...plan.next, publishWhenReady: true } })
    await recordEvent(c.id, 'publish_queued', { actor: 'build', data: { build_running: plan.action === 'none' } }, tx)
    if (plan.action !== 'none') await recordEvent(c.id, plan.action === 'start' ? 'build_started' : 'build_queued', { actor: 'build', data: { build: plan.next.builds, publish: true } }, tx)
    await tellWishes(c.id, plan.told, tx)
    return plan
  })
  if (!r) return null
  if (r.action === 'start') startRun(contactId, r.next.runId!)
  return r.action === 'start'
}

/**
 * An email given on the call: the ecom owner it names (found by email, then by the contact's verified phone, else made
 * with the email unverified) takes the site and its studio at once, so it shows in their Showcase list. Null when
 * there is nothing to attach it to; no KYB anywhere.
 */
export async function linkOwner(contactId: string, email: string): Promise<{ ok: true; created: boolean; siteId: string | null } | { ok: false; code: 'invalid_email' | 'other_account' | 'failed' }> {
  const addr = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr) || addr.length > 120 || isSystemOwnerEmail(addr)) return { ok: false, code: 'invalid_email' }
  const contact = await contactOrThrow(contactId)
  const found = await findOrCreateOwnerByContact({ email: addr, phone: contact.phone, name: contact.owner_name })
  if (!found) return { ok: false, code: 'failed' }
  if (contact.owner_id && contact.owner_id !== found.owner.id) return { ok: false, code: 'other_account' }
  if (contact.showcase_site_id) {
    const t = await transferOutreachSite(contactId, found.owner.id)
    if (!t.ok) return { ok: false, code: t.code === 'used' ? 'other_account' : 'failed' }
    await recordEvent(contactId, 'owner_linked', { actor: 'build', data: { owner_id: found.owner.id, created: found.created, site_id: t.siteId, moved: t.moved } })
    return { ok: true, created: found.created, siteId: t.siteId }
  }
  // No draft yet: the owner is kept on the contact and the draft is made in their name.
  await withContact(contactId, async (c, tx) => {
    await tx.query(`UPDATE outreach_contacts SET owner_id = $2, updated_at = now() WHERE id = $1`, [c.id, found.owner.id])
  })
  await recordEvent(contactId, 'owner_linked', { actor: 'build', data: { owner_id: found.owner.id, created: found.created, site_id: null } })
  return { ok: true, created: found.created, siteId: null }
}
