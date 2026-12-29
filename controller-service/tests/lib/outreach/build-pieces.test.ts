// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { briefHash, businessWith, mergeBriefs, missingOf, readBrief, readyToBuild, siteLanguage, studioAnswersOf } from '@controller/lib/outreach/build/brief'
import { designOf, finishRun, isRunning, MAX_BUILDS, planRun, readBuild, RUN_STALE_MS, type BuildState } from '@controller/lib/outreach/build/state'
import { pickTheme, wornTheme, directionOf } from '@controller/lib/outreach/build/sketch'
import { askedBack, besides, takenOff } from '@controller/lib/outreach/build/leave-out'
import { stylesFor } from '@controller/lib/outreach/build/sketch-copy'
import { contactFacts, factStatsOf, heldBrief, isFactStat, knownFacts, mergeFacts, mergeStats, ownStatsIn, readFacts, studioFactsOf } from '@controller/lib/outreach/build/facts'
import { templateReady } from '@/lib/site/themes/pages'
import type { BuildSeed } from '@controller/lib/outreach/build/patch'

// The build's pure parts: the progressive brief, the one-run-plus-one-queued rule, the sketch's theme pick, and
// routing a spoken change to a section when the AI can't.

describe('the progressive brief', () => {
  it('merges: values replace, highlights and changes add up, contact merges per channel', () => {
    const a = mergeBriefs({}, { whatTheyDo: '  Wedding   photography ', highlights: ['Candid shots'], contact: { phone: '98400 12345' } })
    const b = mergeBriefs(a, { audience: 'Couples in Chennai', highlights: ['candid shots', 'Drone video'], contact: { email: 'Hi@Lens.IN' }, whatTheyDo: '' })
    expect(b).toEqual({
      whatTheyDo: 'Wedding photography',
      audience: 'Couples in Chennai',
      highlights: ['Candid shots', 'Drone video'],
      contact: { phone: '98400 12345', email: 'hi@lens.in' },
    })
    expect(readBrief({ brief: b, other: 1 })).toEqual(b)
    expect(readBrief({ brief: 'junk' })).toEqual({})
  })

  it('says what is missing in the order the caller asks, and when the full design can start', () => {
    expect(missingOf({})).toEqual(['whatTheyDo', 'audience', 'highlights', 'contact', 'hours', 'address', 'style'])
    expect(missingOf({ whatTheyDo: 'x', contact: { email: 'a@b.in' }, hours: '9-6' })).toEqual(['audience', 'highlights', 'address', 'style'])
    expect(readyToBuild({ whatTheyDo: 'Bakery' })).toBe(true)
    expect(readyToBuild({ audience: 'Families' })).toBe(false)
    expect(readyToBuild({ whatTheyDo: 'Bakery', highlights: ['Eggless cakes'] })).toBe(true)
    expect(readyToBuild({ whatTheyDo: 'Bakery', audience: 'Families' })).toBe(true)
  })

  it('rebuilds only for what the design depends on, not details shown live', () => {
    const base = { whatTheyDo: 'Bakery', audience: 'Families' }
    expect(briefHash({ ...base, hours: '9-9', contact: { phone: '1' }, address: 'MG Road' })).toBe(briefHash(base))
    expect(briefHash({ ...base, highlights: ['Eggless'] })).not.toBe(briefHash(base))
    expect(briefHash({ ...base, changes: ['bigger photos'] })).not.toBe(briefHash(base))
  })

  it('fills the sketch details and the studio answers from it', () => {
    const biz = businessWith(
      { name: 'Lens & Light', profession: 'Photographer' },
      { whatTheyDo: 'Wedding and pre-wedding photography across Tamil Nadu. We also do events.', contact: { phone: '9840012345', whatsapp: '9840012345', email: 'x' }, hours: 'Mon-Sat 10-7', address: '12 Anna Salai' }
    )
    expect(biz).toMatchObject({ name: 'Lens & Light', profession: 'Photographer', tagline: 'Wedding and pre-wedding photography across Tamil Nadu', phone: '9840012345', whatsapp: '919840012345', hours: 'Mon-Sat 10-7', address: '12 Anna Salai' })
    expect(biz.email).toBeUndefined()
    const answers = studioAnswersOf({ whatTheyDo: 'Bakery', audience: 'Families', style: 'warm', highlights: ['Eggless cakes'], changes: ['more photos'], language: 'hi' })
    expect(answers).toMatchObject({ sell: 'Bakery', audience: 'Families', mood: 'warm' })
    expect(answers.notes).toContain('Eggless cakes')
    expect(answers.notes).toContain('more photos')
    expect(answers.notes).toContain('in Hindi')
    expect([siteLanguage({ language: 'en' }), siteLanguage({}), siteLanguage({ language: 'Tamil' }), siteLanguage({ language: 'ta' })]).toEqual([null, null, 'Tamil', 'Tamil'])
  })
  it('shows nothing noted in English on a site in another language, only what the check wrote in it', () => {
    const noted = { whatTheyDo: 'Sells original Tirunelveli halwa and sweets', highlights: ['Open every day'], language: 'ta' }
    const inferred = { kind: 'இனிப்பு கடை', tagline: 'நெய் மணக்கும் அல்வா', about: 'திருநெல்வேலியில் ஒரு இனிப்பு கடை.', brief: 'h' }
    const now = { name: 'Sri Annai Sweets', profession: 'Sweet shop', tagline: 'Serving Tirunelveli', city: 'Tirunelveli' }
    expect(businessWith(now, noted, 'Sweet shop', inferred)).toMatchObject({ name: 'Sri Annai Sweets', profession: 'இனிப்பு கடை', tagline: 'நெய் மணக்கும் அல்வா', about: 'திருநெல்வேலியில் ஒரு இனிப்பு கடை.', language: 'ta' })
    // No check yet: the kind stays, no English sentence takes its place.
    const early = businessWith(now, noted, 'Sweet shop')
    expect([early.profession, early.tagline || '', early.about || '']).toEqual(['Sweet shop', '', ''])
    // An English site as before, whatever language the check answered in.
    expect(businessWith(now, { ...noted, language: undefined }, 'Sweet shop')).toMatchObject({ profession: 'Sweet shop', tagline: 'Sells original Tirunelveli halwa and sweets' })
  })
  it('gives the studio what was inferred as its own labelled field, and the about as drafted, never their words', async () => {
    const { aboutText, cleanAnswers, inferredText } = await import('@/lib/site/studio/brief')
    const inferred = { profession: 'Refurbished phone seller', audience: 'Students', mood: 'clean', offerings: [{ title: 'Refurbished iPhones' }], tagline: 'Phones, checked', brief: 'h' }
    const a = studioAnswersOf({ whatTheyDo: 'We sell refurbished phones', audience: 'General public' }, { inferred })
    expect(a.notes).toBeUndefined()
    expect(a).toMatchObject({ aboutFrom: 'drafted', inferred: { kind: 'Refurbished phone seller', mood: 'clean', offerings: ['Refurbished iPhones'], tagline: 'Phones, checked' } })
    // What they said beats a guess: their audience is not repeated as inferred.
    expect((a.inferred as { audience?: string }).audience).toBeUndefined()
    const clean = cleanAnswers({ ...a, about: 'Refone sells checked phones.' })
    expect(inferredText(clean.inferred)).toMatch(/^Inferred, not the owner's words and not facts .*the business is a refurbished phone seller/)
    expect(aboutText(clean, 'business')).toBe('About the business, drafted for them (not their words): Refone sells checked phones.\n')
    expect(aboutText({ about: 'We bake.' }, 'business')).toBe('About the business, in their words: We bake.\n')
  })
})

describe('a look for the kind of business', () => {
  const brief = { whatTheyDo: 'Wedding photography studio' }
  it('sets uiStyle from the kind, fixed per lead and varied across leads', () => {
    const fits = stylesFor('Photographer Wedding photography studio')
    expect(fits.length).toBeGreaterThanOrEqual(2)
    const pick = (seed: string) => studioAnswersOf(brief, { seed, category: 'Photographer' }).uiStyle
    expect(pick('lead-1')).toBe(pick('lead-1'))
    const seen = new Set(Array.from({ length: 40 }, (_, i) => pick(`lead-${i}`)))
    expect(seen.size).toBeGreaterThan(1)
    for (const st of seen) expect(fits).toContain(st)
  })

  it('takes the look the owner names, and sets none without a seed (the old callers)', () => {
    expect(studioAnswersOf({ ...brief, style: 'something playful and colourful' }, { seed: 'lead-1' }).uiStyle).toBe('playful')
    expect(studioAnswersOf(brief).uiStyle).toBeUndefined()
  })
})

describe('real data from the lead', () => {
  it('reads either spelling and drops what is not a sensible number', () => {
    expect(readFacts({ google_rating: '4.6', review_count: '1,312', years_running: 12, address: ' 12  Anna Salai ', google_maps_url: 'https://maps.google.com/?cid=1', notes: 'Family run' })).toEqual({
      rating: 4.6, reviewCount: 1312, yearsRunning: 12, address: '12 Anna Salai', mapsUrl: 'https://maps.google.com/?cid=1', notes: 'Family run',
    })
    expect(readFacts({ rating: 9, reviewCount: 0, yearsRunning: 'many', google_maps_url: 'javascript:alert(1)' })).toEqual({})
  })

  it('merges a contact: the lead row, then what was stored, then the seed on top', () => {
    const c = { address: 'Old Rd', extra: { google_rating: 4.2, notes: 'raw note', facts: { rating: 4.7, reviewCount: 80 } } }
    expect(contactFacts(c)).toEqual({ address: 'Old Rd', rating: 4.7, reviewCount: 80, notes: 'raw note' })
    expect(mergeFacts(contactFacts(c), { rating: 4.9, address: '' })).toMatchObject({ rating: 4.9, address: 'Old Rd' })
  })

  it('drops the listing\'s numbers once a person names another trade or business', () => {
    const facts = { facts: { rating: 4.6, reviewCount: 312, yearsRunning: 12, followers: 2300, followersOn: 'Instagram', services: ['Sweet boxes'], mapsUrl: 'https://maps.google.com/?cid=1' } }
    const at = '2026-12-07T18:20:00Z'
    const trade = { business_name: 'Apple Store', category: 'Refurbished phone seller', extra: { ...facts, provenance: { whatTheyDo: { source: 'call', at, was: 'Sweet shop' } } } }
    expect(contactFacts(trade)).toEqual({ mapsUrl: 'https://maps.google.com/?cid=1' })
    const name = { business_name: 'Apple Store', extra: { ...facts, provenance: { businessName: { source: 'call', at, was: 'Sri Ganesh Sweets' } } } }
    expect(contactFacts(name)).toEqual({})
  })

  it('names the directory a rating comes from, never Google for another one', () => {
    const jd = readFacts({ google_rating: '4.7', review_count: 120, rating_source: 'Just Dial' })
    expect(jd).toEqual({ rating: 4.7, reviewCount: 120, ratingSource: 'Justdial' })
    // The call's notes come as a BuildSeed, with the seed's spelling.
    const seed: BuildSeed = { rating: 4.2, reviewCount: 30, ratingSource: 'Just Dial' }
    expect(readFacts(seed)).toEqual({ rating: 4.2, reviewCount: 30, ratingSource: 'Justdial' })
    expect(factStatsOf(jd)).toEqual([
      { value: '4.7★', label: 'on Justdial' },
      { value: '120', label: 'Justdial reviews' },
    ])
    // A place we cannot name is shown without one.
    const other = factStatsOf(readFacts({ google_rating: 4.5, review_count: 40, rating_source: 'Town guide' }))
    expect(other).toEqual([{ value: '4.5★', label: 'rating' }, { value: '40', label: 'reviews' }])
    expect(other.every(isFactStat)).toBe(true)
    expect(factStatsOf(readFacts({ google_rating: 4.5, rating_source: 'Google Maps' }))).toEqual([{ value: '4.5★', label: 'on Google' }])
  })

  it('reads the services the start form names: one per line or by commas, bullets and repeats dropped', () => {
    expect(readFacts({ services: 'Birthday cakes\n- Cookies\n2. Breads\ncookies\n24 hour delivery' }).services).toEqual(['Birthday cakes', 'Cookies', 'Breads', '24 hour delivery'])
    expect(readFacts({ services: 'Cakes, cookies; breads' }).services).toEqual(['Cakes', 'cookies', 'breads'])
    expect(readFacts({ services: ['Cakes', ' ', 'Cakes'] }).services).toEqual(['Cakes'])
    expect(readFacts({ services: '' })).toEqual({})
  })

  it('reads a follower count from the start form or the notes, and shows one worth showing', () => {
    expect(readFacts({ followers: '2.3k on Instagram' })).toEqual({ followers: 2300, followersOn: 'Instagram' })
    expect(readFacts({ notes: 'Open since 2009. Their Instagram page has 12K followers; rated 4.5.' })).toMatchObject({ followers: 12000, followersOn: 'Instagram' })
    expect(readFacts({ notes: 'Family run, 1,20,000 subscribers on YouTube' })).toMatchObject({ followers: 120000, followersOn: 'YouTube' })
    expect(readFacts({ notes: 'Rated 4.6 by 300 customers' }).followers).toBeUndefined()
    expect(readFacts({ followers: 2300, followersOn: 'X' })).toEqual({ followers: 2300, followersOn: 'X' })
    expect(factStatsOf({ yearsRunning: 14, followers: 2300, followersOn: 'Instagram' }, 'Madurai')).toEqual([
      { value: '14+', label: 'years in Madurai' },
      { value: '2.3k', label: 'followers on Instagram' },
    ])
    expect(factStatsOf({ followers: 120000, followersOn: 'YouTube' })).toEqual([{ value: '120k', label: 'subscribers on YouTube' }])
    // Too few say little; a site in another language has no words for them.
    expect(factStatsOf({ followers: 300 })).toEqual([])
    expect(factStatsOf({ followers: 3000 }, null, 'ta')).toEqual([])
    expect([isFactStat({ value: '2.3k', label: 'followers on Instagram' }), isFactStat({ value: '500', label: 'happy followers' })]).toEqual([true, false])
  })

  it('writes the numbers as stats, only the ones worth showing', () => {
    expect(factStatsOf({ rating: 4.6, reviewCount: 312, yearsRunning: 12 }, 'Madurai')).toEqual([
      { value: '4.6★', label: 'on Google' },
      { value: '312', label: 'Google reviews' },
      { value: '12+', label: 'years in Madurai' },
    ])
    expect(factStatsOf({ rating: 3.2, reviewCount: 4, yearsRunning: 1 })).toEqual([])
    expect(studioFactsOf({ rating: 4.6 }, 'Madurai')).toMatchObject({ rating: 4.6, city: 'Madurai' })
  })

  it('words the numbers in the site’s language, the years they told us too', () => {
    const own = [{ value: '50+', label: 'Years of experience' }, { value: '12', label: 'Branches' }]
    expect(ownStatsIn(own, null)).toEqual(own)
    expect(ownStatsIn(own, 'ta')).toEqual([{ value: '50+', label: 'வருட அனுபவம்' }])
    const facts = factStatsOf({ rating: 4.4, reviewCount: 500, yearsRunning: 50 }, 'Tirunelveli', 'ta')
    expect(facts.map(s => s.label)).toEqual(['Google-இல்', 'Google ரிவ்யூக்கள்', 'வருடங்களாக Tirunelveli-இல்'])
    expect(mergeStats(facts, ownStatsIn(own, 'ta'))).toEqual(facts)
  })
  it('puts the listing’s numbers first and keeps no second years line', () => {
    const facts = factStatsOf({ rating: 4.6, yearsRunning: 12 }, 'Madurai')
    const own = [{ value: '10+', label: 'years of experience' }, { value: '500', label: 'weddings shot' }]
    expect(mergeStats(facts, own)).toEqual([...facts, { value: '500', label: 'weddings shot' }])
    expect(mergeStats([], own)).toEqual(own)
  })
})

describe('what came with the lead', () => {
  const at = '2026-12-07T18:20:00Z'
  const lead = { business_name: 'Lens & Light', category: 'Photographer', city: 'Chennai', address: '12 Anna Salai', extra: { hours: '9-9' } }

  it('is known without asking: the brief with its gaps filled, what they said first', () => {
    expect(heldBrief(lead)).toEqual({ whatTheyDo: 'Photographer', address: '12 Anna Salai', hours: '9-9' })
    expect(missingOf(heldBrief(lead))).toEqual(['audience', 'highlights', 'contact', 'style'])
    const told = { business_name: 'Lens & Light', extra: { brief: { hours: '10-6' }, provenance: { hours: { source: 'call', at } } } }
    expect(heldBrief(told, { category: 'Photographer', address: '5 Mount Road', opening_hours: '9-9' })).toEqual({ whatTheyDo: 'Photographer', address: '5 Mount Road', hours: '10-6' })
    expect(knownFacts(told, { address: '5 Mount Road', hours: '9-9' })).toEqual({ known: { hours: '10-6' }, onFile: { address: '5 Mount Road' } })
  })

  it('is left out once they name another place or business, or the run is about another', () => {
    const moved = { ...lead, city: 'Madurai', extra: { hours: '9-9', provenance: { city: { source: 'call', at, was: 'Chennai' } } } }
    expect(heldBrief(moved, { address: '5 Mount Road' })).toEqual({ whatTheyDo: 'Photographer' })
    const other = { ...lead, business_name: 'Apple Store', extra: { hours: '9-9', provenance: { businessName: { source: 'call', at, was: 'Lens & Light' } } } }
    expect(heldBrief(other)).toEqual({})
    expect(heldBrief(lead, { business_name: 'Sri Ganesh Sweets', hours: '8-8' })).toEqual({})
  })

  it('is neither shown nor asked for once they want it off, until they give it again', () => {
    const off = mergeBriefs({ address: '12 Anna Salai', hours: '9-9' }, { leaveOut: ['address'] })
    expect(off).toEqual({ hours: '9-9', leaveOut: ['address'] })
    expect(missingOf(off)).not.toContain('address')
    expect(heldBrief({ ...lead, extra: { brief: off } }).address).toBeUndefined()
    expect(businessWith({ name: 'Lens & Light', address: '12 Anna Salai' }, off).address).toBeFalsy()
    expect(mergeBriefs(off, { address: '14 Lake Road' })).toEqual({ hours: '9-9', address: '14 Lake Road' })
  })

  it('knows a request to take it off from one to change or move it', () => {
    const asked: Record<string, [string[], string]> = {
      "Don't show our address": [['address'], ''],
      'The address should not be shown': [['address'], ''],
      'No address on the site please': [['address'], ''],
      'Take off the address and the timings': [['address', 'hours'], ''],
      'Remove the address and make the headline bigger': [['address'], 'make the headline bigger'],
      'Hide the hours and use a blue theme': [['hours'], 'use a blue theme'],
      'Change the address to 5 Main Street': [[], ''],
      'Remove the old address and put the new one': [[], ''],
      'Remove the photo next to the address': [[], ''],
      'Show the opening hours at the top': [[], ''],
      'Address is not correct, it is 12 Lake Road': [[], ''],
      'Take the address off the site': [['address'], ''],
      'The owner wants the address removed': [['address'], ''],
      "He doesn't want his address shown on the website": [['address'], ''],
      'Please remove the opening hours section': [['hours'], ''],
      'Remove the address because it is our home address': [['address'], ''],
      'Remove the address but keep the hours': [['address'], ''],
      'Make the headline bigger and remove the address': [['address'], 'Make the headline bigger'],
      'I want the address off the site': [['address'], ''],
      'Get rid of the address': [['address'], ''],
      "Don't show the address anywhere on the site": [['address'], ''],
      'Please remove the address as we work from home': [['address'], ''],
      'Remove the hours, they change every week': [['hours'], ''],
      'Remove the opening and closing times': [['hours'], ''],
      'Can we remove the address?': [['address'], ''],
      'Hide the address and show only the city': [['address'], 'show only the city'],
      'The address and the hours should not be shown': [['address', 'hours'], ''],
      'Remove the phone number and the address': [['address'], 'remove the phone number'],
      'Remove the address, phone number and email': [['address'], 'remove the phone number, remove the email'],
      'Remove the hours, address and phone number are fine': [['hours'], ''],
      'Remove only the address': [['address'], ''],
      "We work from home so please don't show the address": [['address'], ''],
      "Don't change anything else, just remove the address": [['address'], ''],
      "Don't change the colours. Remove the address and use a bigger logo": [['address'], 'use a bigger logo'],
      'The photo is not nice and remove the address': [['address'], ''],
      'Can you remove the address?': [['address'], ''],
      "Don't show the address, only the city": [['address'], ''],
      'Remove the hours, the address and phone number should stay': [['hours'], ''],
      'Remove the address until we find a new shop': [['address'], ''],
    }
    for (const [text, [off, rest]] of Object.entries(asked)) {
      expect(takenOff(text), text).toEqual(off)
      if (off.length) expect(besides(text, 'off'), text).toBe(rest)
    }
  })

  it('keeps it whenever the request is anything else', () => {
    for (const text of [
      "Don't hide the address", 'Do not remove the address or the hours', "I didn't ask to remove the address", 'No need to change the address', 'Change the colours without changing the opening hours',
      'Remove Sunday from the opening hours', 'Remove the pincode from the address', 'Remove the map from the address section', 'Remove the hours on Sunday', 'Hide the address on the mobile version',
      'The address is not visible, make it bigger', 'The address is not shown on the preview, please add it', "You don't show the address", 'There is no address on the site', 'Why did you remove the address?',
      'Remove email and add the address', 'Hide the map but keep the address', 'Remove the address and put it in the footer', 'Remove the address and use 12 West Masi Street',
      'Do not write the address in capital letters', 'The address should not be so small', 'Do not show old timings, we are open 9 to 9', 'the address and '.repeat(20),
      'Remove the address and write Anna Nagar', 'Delete the address and type near the bus stand', 'Remove the address, it is wrong, it is Gandhi Road', 'Remove the hours and write open all days',
      'No address on the site, please add', 'No timings on the website. Please add.', 'No address on the site, why?', 'Should we remove the address?', 'Nobody asked you to remove the address',
      'Remove the photo, address and hours are right', 'Remove the address and hours on Sunday',
      // "Don't" and "why" hold for what "and" or "or" joins to them.
      "Don't change the colours or remove the address", "Don't touch the photo or remove the address", 'Why did you change the colour and remove the address?', 'You always hide the address', 'How do I remove the address?', 'You need the address?',
      // It goes on with the new one, where it is, or that they want it after all.
      'Remove the address, we have a new one', 'Remove the address and put the new one', 'Remove the address, we shifted to Anna Nagar', 'Remove the address, it is opposite the bus stand', 'Remove the address, no, put it back', 'Remove the address, sorry, I want it there',
      'Remove the hours, we are open all days', 'Remove the hours, Sunday is a holiday',
    ])
      expect(takenOff(text), text).toEqual([])
  })

  it('takes off nothing they asked to keep, or told us is missing', () => {
    const asked: Record<string, string[]> = {
      "Don't remove the address": [], 'Never remove the address': [], 'Do not remove our location from the page': [], "Don't delete the timings": [], "Please don't leave out the address": [],
      'The address is not visible on the site': [], "Our address isn't shown on the site, please add it": [], 'Why is the address not shown?': [], 'The hours are not listed, please put them': [],
      'No need to change the address, only the phone number': [], 'Drop a pin at our location': [], 'Remove hours but keep the address': ['hours'], 'Hide the hours, address okay': ['hours'],
      'Remove the address': ['address'], "Don't show our opening hours": ['hours'], "They don't want the address on the site": ['address'], 'The address should not be shown': ['address'], 'Hide the timings': ['hours'],
    }
    for (const [text, off] of Object.entries(asked)) expect(takenOff(text), text).toEqual(off)
  })

  it('knows when they want it shown again', () => {
    expect(askedBack('Put the address back and make the headline bigger')).toEqual(['address'])
    expect(besides('Put the address back and make the headline bigger', 'back')).toBe('make the headline bigger')
    expect(askedBack('Can you show the address and the timings again?')).toEqual(['address', 'hours'])
    expect(askedBack('Show the phone number and the address again')).toEqual(['address'])
    for (const text of ["Don't put the address back", 'Put the phone number where the address was', 'Show the map near the address', 'Remove the address', 'I want the address off the site', 'Do you show the address?']) expect(askedBack(text), text).toEqual([])
  })
})

describe('one generation at a time, one follow-up queued', () => {
  const NOW = Date.parse('2026-11-24T10:00:00Z')
  const idle: BuildState = { state: 'idle', builds: 0 }

  it('starts, then queues one follow-up for a changed brief, then nothing more', () => {
    const s = planRun(idle, 'h1', NOW)
    expect(s.action).toBe('start')
    expect(s.next).toMatchObject({ state: 'running', builds: 1, hash: 'h1', queued: false })
    expect(isRunning(s.next, NOW + 1000)).toBe(true)
    expect(planRun(s.next, 'h1', NOW).action).toBe('none')
    const q = planRun(s.next, 'h2', NOW)
    expect(q).toMatchObject({ action: 'queue', next: { queued: true, builds: 1 } })
    expect(planRun(q.next, 'h3', NOW).action).toBe('none')
  })

  it('runs the queued follow-up from the latest brief when the first ends, then settles', () => {
    const run = planRun(idle, 'h1', NOW).next
    const f = finishRun({ ...run, queued: true }, run.runId!, { ok: true, ms: 90_000 }, 'h3', NOW + 90_000)!
    expect(f.again).toBe(true)
    expect(f.next).toMatchObject({ state: 'running', builds: 2, hash: 'h3', queued: false, builtAt: new Date(NOW + 90_000).toISOString() })
    const g = finishRun(f.next, run.runId!, { ok: false, ms: 1000, error: 'AI down' }, 'h3', NOW + 200_000)!
    expect(g).toMatchObject({ again: false, next: { state: 'failed', error: 'AI down', builtAt: new Date(NOW + 90_000).toISOString() } })
    expect(finishRun(g.next, 'someone-else', { ok: true, ms: 1 }, 'h3')).toBeNull()
  })

  it('tries a failed or dead run again, but never past the cap', () => {
    const failed: BuildState = { state: 'failed', builds: 1, hash: 'h1', runId: 'r' }
    expect(planRun(failed, 'h1', NOW).action).toBe('start')
    const dead: BuildState = { state: 'running', builds: 1, hash: 'h1', runId: 'r', startedAt: new Date(NOW - RUN_STALE_MS - 1).toISOString() }
    expect(planRun(dead, 'h1', NOW).action).toBe('start')
    expect(planRun({ ...failed, builds: MAX_BUILDS }, 'h2', NOW).action).toBe('none')
    expect(planRun({ ...failed, builds: MAX_BUILDS }, 'h2', NOW, false, Infinity).action).toBe('start')
    expect(readBuild({ build: { state: 'weird', builds: '2' } })).toEqual({ state: 'idle', builds: 2 })
  })
})

describe('a failed design that never ran (the site AI down)', () => {
  const NOW = Date.parse('2026-11-24T10:00:00Z')
  const idle: BuildState = { state: 'idle', builds: 0 }
  it('is refunded, parks the build on the AI, and runs no follow-up', () => {
    const run = planRun(idle, 'h1', NOW).next
    const f = finishRun({ ...run, queued: true }, run.runId!, { ok: false, ms: 6300, error: 'AI site generation isn’t available right now.', aiDown: true }, 'h2', NOW + 6300)!
    expect(f).toMatchObject({ again: false, next: { state: 'failed', builds: 0, waitingOnAi: true } })
    expect(f.next.builtAt).toBeUndefined()
    expect(designOf(f.next)).toBe('sketch')
    // a failure for another reason still counts
    expect(finishRun(run, run.runId!, { ok: false, ms: 1, error: 'x' }, 'h1', NOW)!.next).toMatchObject({ builds: 1, waitingOnAi: undefined })
  })

  it('starts no doomed run while the AI is known down; the build waits on it', () => {
    const w = planRun(idle, 'h1', NOW, true)
    expect(w).toMatchObject({ action: 'none', next: { state: 'failed', waitingOnAi: true, builds: 0 } })
    expect(isRunning(w.next, NOW)).toBe(false)
    // the AI is back: the same brief starts and clears the flag
    expect(planRun(w.next, 'h1', NOW)).toMatchObject({ action: 'start', next: { waitingOnAi: undefined, builds: 1 } })
    // a design that exists is left alone
    expect(planRun({ ...idle, state: 'done', builtAt: 'x', hash: 'h0' }, 'h1', NOW, true)).toMatchObject({ action: 'none', next: { builtAt: 'x' } })
  })

  it('names what the preview shows', () => {
    expect(designOf(idle)).toBe('sketch')
    expect(designOf(planRun(idle, 'h', NOW).next, NOW + 1)).toBe('designing')
    expect(designOf({ ...idle, state: 'done', builtAt: 'x' })).toBe('ready')
  })

  it('starts a waiting wish with the run that carries it, once, and ends it with that run', () => {
    const wish = { id: 'w1', asked: 'more photos', what: 'text' as const, label: 'the texts on the page', at: '2026-11-24T09:59:00Z' }
    const s = planRun({ ...idle, wishes: [wish] }, 'h1', NOW)
    expect(s.told).toEqual([{ kind: 'change_started', wish }])
    expect(s.next.wishes).toEqual([{ ...wish, runId: s.next.runId }])
    // A second wish while it runs waits for the follow-up; the first ends with its run.
    const late = { id: 'w2', asked: 'bigger headline', what: 'text' as const, label: 'the texts on the page', at: '2026-11-24T10:01:00Z' }
    const f = finishRun({ ...s.next, queued: true, wishes: [...s.next.wishes!, late] }, s.next.runId!, { ok: true, ms: 1 }, 'h2', NOW + 90_000)!
    expect(f.again).toBe(true)
    expect(f.told!.map(t => [t.kind, t.wish.id])).toEqual([['change_applied', 'w1'], ['change_started', 'w2']])
    const g = finishRun(f.next, s.next.runId!, { ok: false, ms: 1, error: 'no words came back' }, 'h2', NOW + 200_000)!
    expect(g.told).toEqual([{ kind: 'change_failed', wish: { ...late, runId: s.next.runId }, reason: 'no words came back' }])
    expect(g.next.wishes).toBeUndefined()
  })

  it('ends a waiting wish failed when no follow-up comes, and carries one of a run that died without telling it again', () => {
    const run = planRun(idle, 'h1', NOW).next
    const waiting = { id: 'w3', asked: 'add prices', what: 'text' as const, label: 'the texts on the page', at: '2026-11-24T10:00:30Z' }
    const f = finishRun({ ...run, builds: MAX_BUILDS, queued: true, wishes: [waiting] }, run.runId!, { ok: true, ms: 1 }, 'h2', NOW + 60_000)!
    expect(f.again).toBe(false)
    expect(f.told).toEqual([{ kind: 'change_failed', wish: waiting, reason: 'no more designs on this call' }])
    const carried = { ...waiting, runId: 'dead-run' }
    const again = planRun({ ...run, startedAt: new Date(NOW - RUN_STALE_MS - 1).toISOString(), wishes: [carried] }, 'h3', NOW)
    expect(again.told).toBeUndefined()
    expect(again.next.wishes).toEqual([{ ...waiting, runId: again.next.runId }])
  })
})

describe('the sketch theme', () => {
  it('picks a look and colour from the owner’s words, else keeps what is worn', () => {
    expect(pickTheme('bold and orange', 'c1')).toBe('brutalist.safety-orange')
    // A look whose Showcase template isn't made yet falls back to one that is.
    expect(pickTheme('modern, blue', 'c1')).toBe(templateReady('glass', 'showcase') ? 'glass.lagoon' : 'minimalist.ocean')
    expect(pickTheme('something green', 'c1', 'minimalist.ocean')).toBe('minimalist.sage')
    expect(pickTheme('', 'c1', 'brutalist.acid')).toBe('brutalist.acid')
    expect(pickTheme(undefined, 'c1')).toMatch(/^glass\./)
    expect(pickTheme(undefined, 'c1')).toBe(pickTheme(undefined, 'c1'))
    expect(wornTheme(directionOf('glass.mint'))).toBe('glass.mint')
    expect(wornTheme({ id: 'ai-direction' })).toBeNull()
  })
})

