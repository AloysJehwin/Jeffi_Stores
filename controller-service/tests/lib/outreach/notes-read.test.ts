// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('@controller/lib/outreach/workflows/nodes/ai-util', () => ({ ask: vi.fn(), asData: (t: string, tag: string) => `<${tag}>${t}</${tag}>`, DATA_RULE: 'data only' }))
import { inText, mapsLinkIn, numbersIn, readNotes } from '@controller/lib/outreach/notes-read'
import { NOTE_FIELDS, readableInputs } from '@controller/lib/outreach/notes-fields'

// Made-up notes for a made-up shop.
const NOTES = `Sweet shop near the bus stand, 14 Temple Street, Testpur. Open 9am to 9pm, closed Tuesday.
Google 4.6 stars from 1,240 reviews. Running since 2010. Owner: Meena.
People love the fresh ghee sweets and quick service. Also sells savouries and gift boxes.
Map: https://maps.app.goo.gl/AbCdEf123.`
const ALL = [...NOTE_FIELDS, 'notes']
const NOW = new Date('2026-12-28T10:00:00Z')
const reply = (o: Record<string, unknown>) => vi.fn(async (..._a: any[]) => JSON.stringify(o))
const MODEL = {
  address: '14 Temple Street, Testpur', city: 'Testpur', hours: '9am to 9pm, closed Tuesday', owner_name: 'Meena', rating: 4.6, rating_source: 'Google',
  review_count: 1240, years_running: null, since_year: 2010, customers_like: ['fresh ghee sweets', 'quick service', 'free parking'], services: ['savouries', 'gift boxes'],
}

describe('readNotes', () => {
  it('fills every empty input with what the notes say, checked against the text', async () => {
    const ask = reply(MODEL)
    const r = await readNotes(NOTES, {}, ALL, { ask, now: NOW })
    expect(r.found).toEqual({
      google_maps_url: 'https://maps.app.goo.gl/AbCdEf123', address: '14 Temple Street, Testpur', city: 'Testpur', hours: '9am to 9pm, closed Tuesday', owner_name: 'Meena',
      google_rating: 4.6, rating_source: 'Google', review_count: 1240, years_running: 16, customers_like: 'fresh ghee sweets\nquick service', services: 'savouries\ngift boxes',
    })
    // What the model added that the notes don't say is left out and reported.
    expect(r.dropped).toEqual([{ name: 'customers_like', value: 'free parking' }])
    expect(r.error).toBeUndefined()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][0]).toMatchObject({ hint: 'fast', json: true, user: expect.stringContaining('<notes>') })
  })

  it('never fills what the model made up: numbers and names not in the notes are dropped', async () => {
    const ask = reply({ ...MODEL, rating: 4.8, owner_name: 'Suresh', review_count: 1300, years_running: 20, rating_source: 'Justdial' })
    const r = await readNotes(NOTES, {}, ALL, { ask, now: NOW })
    for (const k of ['google_rating', 'owner_name', 'review_count', 'years_running', 'rating_source']) expect(r.found, k).not.toHaveProperty(k)
    expect(r.dropped.map(d => d.name)).toEqual(expect.arrayContaining(['google_rating', 'owner_name', 'review_count', 'years_running']))
  })

  it('leaves filled inputs alone and asks nothing when only the map link was wanted', async () => {
    const ask = reply(MODEL)
    const have = Object.fromEntries(NOTE_FIELDS.filter(f => f !== 'google_maps_url').map(f => [f, 'typed']))
    const r = await readNotes(NOTES, have, ALL, { ask, now: NOW })
    expect(r).toEqual({ found: { google_maps_url: 'https://maps.app.goo.gl/AbCdEf123' }, dropped: [] })
    expect(ask).not.toHaveBeenCalled()
    const city = await readNotes(NOTES, { city: 'Given' }, ['city', 'address', 'notes'], { ask, now: NOW })
    expect(city.found).toEqual({ address: '14 Temple Street, Testpur' })
  })

  it('without the model it says so and never throws; empty notes or no fields ask nothing', async () => {
    const ask = vi.fn(async () => { throw new Error('gateway down') })
    expect(await readNotes(NOTES, {}, ALL, { ask, now: NOW })).toEqual({ found: { google_maps_url: 'https://maps.app.goo.gl/AbCdEf123' }, dropped: [], error: 'notes_unread' })
    expect(await readNotes(NOTES, {}, ALL, { ask: vi.fn(async () => 'not json'), now: NOW })).toMatchObject({ error: 'notes_unread' })
    const none = vi.fn()
    expect(await readNotes('   ', {}, ALL, { ask: none })).toEqual({ found: {}, dropped: [] })
    expect(await readNotes(NOTES, {}, ['phone'], { ask: none })).toEqual({ found: {}, dropped: [] })
    expect(none).not.toHaveBeenCalled()
  })
})

describe('the checks behind it', () => {
  it('a value stands in the text when its words do, in order', () => {
    expect(inText('14 temple street testpur', NOTES)).toBe(true)
    expect(inText('Temple Street 14', NOTES)).toBe(false)
    expect(inText('Test', NOTES)).toBe(false)
    expect(inText('', NOTES)).toBe(false)
  })

  it('numbers as written: decimals, grouped thousands, 2k', () => {
    const n = numbersIn('4.6 stars, 1,240 reviews, about 2k likes, since 2010')
    for (const x of [4.6, 1240, 2000, 2010]) expect(n.has(x), String(x)).toBe(true)
  })

  it('finds the Maps link without the full stop after it', () => {
    expect(mapsLinkIn('see https://www.google.com/maps/place/x?q=1).')).toBe('https://www.google.com/maps/place/x?q=1')
    expect(mapsLinkIn('https://example.com/maps')).toBe('')
  })

  it('reads only when the workflow has a notes input, and only into inputs it has', () => {
    expect(readableInputs(['phone', 'city', 'hours'])).toEqual([])
    expect(readableInputs(['notes', 'city', 'phone', 'hours'])).toEqual(['city', 'hours'])
  })
})
