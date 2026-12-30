import { describe, it, expect } from 'vitest'

// A Showcase page's words as data: each key fits its length, the cleaning keeps only real words, the trade is read from
// what the business does, every key always has a text, a missing one says the business's own tagline or story where it
// fits, and the neutral words promise nothing: no number, price, time, rating or boast.

import { LABELS_EN, READING, SHOWCASE_TRADES, WORDS, WORD_KEYS, cleanWords, fitWord, neutralWords, tradeOf, wordsRecord, wordsView } from '@/lib/showcase/words'
import { cleanContent } from '@/lib/showcase/clean'
import { kindOfBusiness } from '@/lib/site/themes/showcase/trades'
import { makesClaim } from '@/lib/showcase/starter'
import { emptyShowcaseContent, type ShowcaseBusiness } from '@/lib/showcase/types'

const WHEN = /\b(daily|every ?day|weekdays|weekends|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|morning|evening|night|a\.?m\.?|p\.?m\.?)\b/i
const STAND_INS = /in your neighbou?rhood|call (us )?for (today|hours|timings)|coming soon|lorem ipsum/i
const max = Object.fromEntries(WORDS.map(w => [w.key, w.max]))

describe('the words of a Showcase page', () => {
  it('has one spec per key, each with a length and a section', () => {
    expect(new Set(WORD_KEYS).size).toBe(WORDS.length)
    for (const w of WORDS) expect(w.max, w.key).toBeGreaterThanOrEqual(24)
  })

  it('cuts a long word at a space and drops what is empty or unknown', () => {
    expect(fitWord('  Good   food,  made with care ', 60)).toBe('Good food, made with care')
    expect(fitWord('Fresh bread and warm bakes, every single one made here by hand', 40)).toBe('Fresh bread and warm bakes, every single')
    expect(fitWord('x'.repeat(50), 40)).toHaveLength(40)
    const c = cleanWords({ headline: 'A'.repeat(90), lead: '   ', cta: 'Call us', made_up: 'no', trade: 'food', footer_line: 7 })
    expect(c.headline).toHaveLength(60)
    expect(c).not.toHaveProperty('lead')
    expect(c).not.toHaveProperty('made_up')
    expect(c).not.toHaveProperty('footer_line')
    expect(c.trade).toBe('food')
    expect(cleanWords({ trade: 'pirates' }).trade).toBeUndefined()
    expect(cleanWords(null)).toEqual({})
  })

  it('keeps the words with the rest of the content, and leaves them out when there are none', () => {
    expect(cleanContent({ ...emptyShowcaseContent(), words: { headline: 'Bread worth the walk', trade: 'food' } }).words).toEqual({ headline: 'Bread worth the walk', trade: 'food' })
    expect(cleanContent(emptyShowcaseContent())).not.toHaveProperty('words')
  })

  it('reads the trade from what the business does, then from its services', () => {
    expect(tradeOf('Bakery and cafe')).toBe('food')
    expect(tradeOf('Bridal makeup artist')).toBe('beauty')
    expect(tradeOf('Dental clinic')).toBe('health')
    expect(tradeOf('Wedding photographer')).toBe('events')
    expect(tradeOf('AC repair')).toBe('repair')
    expect(tradeOf('Maths tuition')).toBe('teaching')
    expect(tradeOf('Homestay')).toBe('stay')
    expect(tradeOf('Chartered accountant')).toBe('office')
    expect(tradeOf('Saree boutique')).toBe('shop')
    expect(tradeOf('', [{ title: 'Haircut' }, { title: 'Beard trim' }])).toBe('beauty')
    expect(tradeOf('Something rare')).toBe('other')
    expect(tradeOf(null)).toBe('other')
  })
})

describe('the words a page says', () => {
  const b: ShowcaseBusiness = { name: 'Morning Crumb', profession: 'Neighbourhood bakery', tagline: 'Bread worth the walk', about: 'We bake in small batches. Everything is made by hand in our own kitchen, and we are glad to talk you through it.' }

  it('has a text for every key, within its length, for every trade and every way of being reached', () => {
    for (const trade of SHOWCASE_TRADES)
      for (const reach of ['phone', 'whatsapp', 'email', 'form'] as const) {
        const n = neutralWords(trade, reach)
        for (const k of WORD_KEYS) {
          expect(n[k], `${trade} ${k}`).toBeTruthy()
          expect(n[k].length, `${trade} ${k}`).toBeLessThanOrEqual(max[k])
        }
      }
  })

  it('promises nothing in its neutral words: no number, price, time, rating, boast or stand-in', () => {
    for (const trade of SHOWCASE_TRADES) {
      const n = neutralWords(trade)
      for (const k of WORD_KEYS) {
        expect(makesClaim(n[k]), `${trade} ${k}: ${n[k]}`).toBe(false)
        expect(n[k], `${trade} ${k}`).not.toMatch(WHEN)
        expect(n[k], `${trade} ${k}`).not.toMatch(STAND_INS)
      }
    }
  })

  it('says no sentence twice on one page', () => {
    for (const trade of SHOWCASE_TRADES) {
      const long = Object.values(neutralWords(trade)).filter(t => t.length > 24)
      expect(new Set(long).size, trade).toBe(long.length)
    }
  })

  it("says the business's own tagline, profession and story where they fit, and its own words before all", () => {
    const v = wordsView({ reading: READING }, b)
    expect(v.headline).toBe('Bread worth the walk')
    expect(v.eyebrow).toBe('Neighbourhood bakery')
    expect(v.story_text).toBe(b.about)
    // On a page drawn now a missing line is the kind's own neutral one (a bakery's, not food's in general)...
    expect(v.lead).toBe({ ...neutralWords('food'), ...kindOfBusiness({ category: b.profession }).say }.lead)
    expect(kindOfBusiness({ category: b.profession }).id).toBe('bakery')
    // ...on one drawn before, the trade's, as it always was.
    expect(wordsView({}, b).lead).toBe(neutralWords('food').lead)
    const long = wordsView({ reading: READING }, { ...b, tagline: 'Bread, buns and bakes made in small batches every single morning by our own two hands' })
    expect(long.headline).toBe({ ...neutralWords('food'), ...kindOfBusiness({ category: b.profession }).say }.headline)
    expect(long.lead).toContain('small batches')
    const own = wordsView({ headline: 'Warm bread, kind hands', story_text: 'Our story.', trade: 'shop' }, b)
    expect(own.headline).toBe('Warm bread, kind hands')
    expect(own.story_text).toBe('Our story.')
    expect(own.services_title).toBe(neutralWords('shop').services_title)
  })

  it('cuts a long story at a sentence', () => {
    const about = `${'We bake every loaf ourselves. '.repeat(20)}`
    const v = wordsView({}, { ...b, about })
    expect(v.story_text.length).toBeLessThanOrEqual(420)
    expect(v.story_text.endsWith('.')).toBe(true)
  })

  it('names the main button after the way the business is reached', () => {
    expect(wordsView({}, { name: 'A', phone: '+44 20 7946 0000' }).cta).toBe('Call us')
    expect(wordsView({}, { name: 'A', whatsapp: '447700900123' }).cta).toBe('Message us')
    expect(wordsView({}, { name: 'A', email: 'hello@example.com' }).cta).toBe('Email us')
    expect(wordsView({}, { name: 'A' }).cta).toBe('Send us a message')
    expect(wordsView({ cta: 'Book a table' }, { name: 'A', phone: '+44 20 7946 0000' }).cta).toBe('Book a table')
  })
})

describe('what <Words> binds', () => {
  it('adds the labels, the section links and the first way to reach the business', () => {
    const r = wordsRecord({ business: { name: 'A', whatsapp: '447700900123' }, content: emptyShowcaseContent() }, LABELS_EN)
    expect(r.reach).toMatchObject({ icon: 'message-circle', label: 'WhatsApp', target: '_blank' })
    expect(r.reach.href).toMatch(/^https:\/\/wa\.me\//)
    expect(r.nav.map(n => n.href)).toEqual(['#about', '#services', '#work', '#reviews', '#faq', '#contact'])
    expect(r.label.directions).toBe('Get directions')
    expect(wordsRecord({ business: { name: 'A' }, content: emptyShowcaseContent() }, LABELS_EN).reach).toMatchObject({ href: '#contact', icon: 'arrow-right' })
  })
})
