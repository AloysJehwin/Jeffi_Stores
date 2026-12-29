// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/site/studio/ai', () => ({ askJson: vi.fn() }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: vi.fn() }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))

import { checkInput, correctionPlan, namesYears, ownQuote, readCheck, yearsToKeep } from '@controller/lib/outreach/build/reconcile'
import type { FactsRow } from '@controller/lib/outreach/lead-facts'

// The check before a design: only the owner's own words correct the records, and what is inferred states no fact.

const OWNER = `Yes, this is Apple Store.
We basically sell refurbished phones, mostly iPhones.
Anyone, general public.
We are in Whitefield, Bangalore.`

// The live case: a workflow's example inputs (a sweet shop in Madurai) on a lead that sells phones in Bangalore.
const lead: FactsRow = { phone: '+919900000000', business_name: 'Apple Store', category: 'Sweet shop', city: 'Madurai', extra: { brief: { whatTheyDo: 'Sells refurbished phones, mostly iPhones' } } }

const ANSWER = {
  business_type: 'Refurbished phone shop',
  business_type_quote: 'we basically sell refurbished phones',
  city: 'Bangalore',
  city_quote: 'We are in Whitefield, Bangalore',
  contradictions: [{ field: 'category', recorded: 'Sweet shop', said: 'refurbished phones', quote: 'sell refurbished phones' }, { field: 'name', recorded: 'Apple Store', said: 'Apple Mart', quote: 'Apple Mart' }],
  audience: 'People looking for an affordable iPhone',
  mood: 'Clean and simple',
  tagline: 'Rated 4.9 by 300 buyers',
  about: 'Apple Store sells refurbished phones in Whitefield. The best prices in Bangalore since 2010.',
  offerings: [{ title: 'Refurbished iPhones', description: 'Checked and cleaned before sale.' }, { title: 'Phone accessories', description: 'Starting at ₹199.' }],
  standout: ['Every phone is checked before sale', '6 months warranty'],
}

describe('the owner’s words', () => {
  it('finds a quote in what the owner said, ignoring case and punctuation, never part of a word', () => {
    expect(ownQuote('we basically sell refurbished phones', OWNER)).toBeTruthy()
    expect(ownQuote('Whitefield Bangalore', OWNER)).toBeTruthy()
    expect(ownQuote('Apple Mart', OWNER)).toBe('')
    expect(ownQuote('phone', OWNER)).toBe('')
  })
})

describe('the check', () => {
  it('keeps what the quotes prove and what is inferred without facts', () => {
    const c = readCheck(ANSWER, OWNER)
    expect([c.kind, c.city]).toEqual(['Refurbished phone shop', 'Bangalore'])
    expect(c.issues.map(i => [i.field, i.proven])).toEqual([['category', true], ['name', false]])
    expect(c.inferred).toEqual({
      profession: 'Refurbished phone shop',
      audience: 'People looking for an affordable iPhone',
      mood: 'Clean and simple',
      about: 'Apple Store sells refurbished phones in Whitefield.',
      offerings: [{ title: 'Refurbished iPhones', description: 'Checked and cleaned before sale.' }, { title: 'Phone accessories' }],
      standout: ['Every phone is checked before sale'],
    })
  })

  it('takes the kind of business in the site’s language, and no fact in it', () => {
    const c = readCheck({ ...ANSWER, kind_label: 'போன் கடை', about: 'பழைய போன்களை சரிபார்த்து விற்கிறோம். 2010 முதல் இயங்குகிறோம்.' }, OWNER)
    expect(c.inferred).toMatchObject({ profession: 'Refurbished phone shop', kind: 'போன் கடை', about: 'பழைய போன்களை சரிபார்த்து விற்கிறோம்.' })
  })
  it('proves nothing from words the owner did not say', () => {
    const c = readCheck({ ...ANSWER, business_type: 'Sweet shop', business_type_quote: 'fresh sweets daily', city_quote: 'Madurai' }, OWNER)
    expect([c.kind, c.city, c.inferred.profession]).toEqual(['', '', undefined])
    expect(readCheck(null, OWNER)).toEqual({ kind: '', city: '', issues: [], inferred: {} })
  })

  it('corrects the kind of business and the city as said on the call, never over staff', () => {
    const check = readCheck(ANSWER, OWNER)
    const plan = correctionPlan(lead, { whatTheyDo: 'Sells refurbished phones, mostly iPhones' }, check)!
    expect(plan.columns).toEqual({ category: 'Refurbished phone shop', city: 'Bangalore' })
    expect(plan.stamps).toMatchObject({ whatTheyDo: { source: 'call', was: 'Sweet shop' }, city: { source: 'call', was: 'Madurai' } })
    expect(plan.brief).toMatchObject({ whatTheyDo: 'Sells refurbished phones, mostly iPhones', said: { city: 'Bangalore' } })
    const staff = { ...lead, extra: { ...(lead.extra as object), provenance: { whatTheyDo: { source: 'staff', at: 'x' }, city: { source: 'staff', at: 'x' } } } }
    expect(correctionPlan(staff, {}, check)).toBeNull()
    expect(correctionPlan({ ...lead, category: 'Refurbished phone seller', city: 'Whitefield, Bangalore' }, {}, check)).toBeNull()
  })

  it('hands the model the records and the conversation', () => {
    const input = checkInput(lead, { whatTheyDo: 'Sells refurbished phones' }, { lines: 'Owner: We basically sell refurbished phones', owner: '' })
    expect(input).toContain('Category: Sweet shop')
    expect(input).toContain('City: Madurai')
    expect(input).toContain('Owner: We basically sell refurbished phones')
    const noted = { ...lead, extra: { facts: { notes: 'Family-run since the 90s' } } }
    expect(checkInput(noted, {}, { lines: '', owner: '' })).toContain('Notes from their listing: Family-run since the 90s')
  })
})

describe('the years they said', () => {
  const SAID = `${OWNER}\nWe have been here fourteen years.`

  it('takes the years their own words prove: digits of any script, English words or the year they began', () => {
    expect(readCheck({ years_running: 14, years_quote: 'We have been here fourteen years' }, SAID)).toMatchObject({ years: 14 })
    const now = new Date('2026-12-29T10:00:00Z')
    expect([namesYears('running for 14 years', 14, now), namesYears('since 2012', 14, now), namesYears('since २०१२', 14, now), namesYears('twenty one years now', 21, now)]).toEqual([true, true, true, true])
    expect(namesYears('many years', 14, now)).toBe(false)
    // Heard but not proven by their words: only logged.
    expect(readCheck({ years_running: 15, years_quote: 'We have been here fourteen years' }, SAID)).toMatchObject({ heard: 15 })
    expect(readCheck({ years_running: 14, years_quote: 'fourteen years' }, OWNER).years).toBeUndefined()
  })

  it('keeps them over the start form, never over years the call stored', () => {
    const check = { kind: '', city: '', issues: [], inferred: {}, years: 14 }
    const withExtra = (extra: Record<string, unknown>) => ({ ...lead, extra: { ...(lead.extra as object), ...extra } })
    expect(yearsToKeep(withExtra({ facts: { yearsRunning: 15 } }), check)).toBe(14)
    expect(yearsToKeep(withExtra({ facts: { yearsRunning: 14 } }), check)).toBeUndefined()
    expect(yearsToKeep(withExtra({ saidFacts: { yearsRunning: 13 } }), check)).toBeUndefined()
    expect(yearsToKeep(lead, { ...check, years: undefined })).toBeUndefined()
  })
})
