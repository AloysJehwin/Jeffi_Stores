import { missingOf } from '../build/brief'
import { contactFacts, heldBrief, readFacts } from '../build/facts'
import { corrections, jobName, nameOf, otherBusinessThan, otherName, personSaid, type FactKey } from '../lead-facts'
import { LISTING_FACTS, PLACE_FACTS } from '../prompt'
import type { OutreachContact } from '../types'
import type { JobContext, JobRow, RenderContext } from './types'

/**
 * The prompt slots a workflow call's facts fill (else the contact's columns), and the facts left for the facts block.
 * What they said themselves beats the call's facts. A business or trade they corrected, or a call about another business
 * than the lead row's that nobody has confirmed yet, drops the listing's numbers: they may be the other business's.
 * `onFile` is what came with the lead for their site and nobody has said, `missing` what the site still lacks.
 */
export function callSlots(job: JobRow | null, contact: OutreachContact) {
  const jc = (job?.context ?? {}) as Partial<JobContext>
  const f = jc.facts ?? {}
  const left = { ...f }
  const stale = corrections(contact)
  const unsure = otherBusinessThan(contact, jobName(f))
  if (stale.name || stale.trade || unsure) for (const k of LISTING_FACTS) delete left[k]
  if (stale.name || stale.place || unsure) for (const k of PLACE_FACTS) delete left[k]
  const pick = (keys: string[], key: FactKey, own: string | null): string | null => {
    let found: string | null = null
    for (const k of keys) {
      if (f[k] !== undefined && f[k] !== null && String(f[k]) !== '') {
        delete left[k]
        found = String(f[k])
        break
      }
    }
    return personSaid(contact, key) && own ? own : (found ?? own)
  }
  const business = pick(['business_name', 'store_name', 'business'], 'businessName', nameOf(contact) || null) ?? ''
  const owner = pick(['owner_name', 'name'], 'ownerName', contact.owner_name)
  // The row's trade and place are the other business's when the call is about one nobody has confirmed, the trade also once they named another.
  const trade = pick(['category', 'business_type'], 'whatTheyDo', unsure ? null : contact.category)
  const category = stale.name && !personSaid(contact, 'whatTheyDo') ? null : trade
  const city = pick(['city'], 'city', unsure ? null : contact.city)
  const confirmed = personSaid(contact, 'whatTheyDo') && personSaid(contact, 'city')
  // The listing is theirs once they gave the business name themselves and the call is about that same business.
  const named = jobName(f)
  const listingConfirmed = personSaid(contact, 'businessName') && !stale.name && !(named && otherName(nameOf(contact), named))
  const held = heldBrief(contact, f)
  const own = (key: FactKey, v: string | null | undefined) => (v && !personSaid(contact, key) ? { [key]: v } : {})
  // The services of the list entry are its highlights, and a Maps link is where it is: given, so never asked.
  const lead = contactFacts(contact)
  const given = readFacts(f)
  const services = held.highlights?.length || unsure ? [] : (given.services ?? lead.services ?? [])
  const mapped = !unsure && !held.address && !!(given.mapsUrl ?? lead.mapsUrl)
  const onFile: NonNullable<RenderContext['onFile']> = {
    ...own('whatTheyDo', held.whatTheyDo ?? category), ...own('city', city), ...own('address', held.address), ...own('hours', held.hours),
    ...(services.length ? { highlights: services.join(', ') } : {}), ...(mapped ? { location: 'their Google Maps pin (the site shows it with directions)' } : {}),
  }
  const missing = missingOf(services.length ? { ...held, highlights: services } : held).filter(k => !(mapped && k === 'address'))
  // Where the lead came from: the workflow's source input, else the contact's (a workflow's own contacts say only "workflow"). It stays among the facts: people ask where we have their number from.
  const source = typeof f.source === 'string' && f.source ? f.source : contact.source
  return { business, owner, category, city, confirmed, listingConfirmed, facts: left, instruction: jc.instruction, onFile, missing, source }
}
