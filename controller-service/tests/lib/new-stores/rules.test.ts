import { describe, expect, it } from 'vitest'
import { addNumbers, emptyNumbers, emptyWay, goalState, isCounted, isSpan, spanRange, totalOf, WAYS, type Goal } from '@controller/lib/marketing/new-stores/model'
import { wayOf, type SignUpFacts } from '@controller/lib/marketing/new-stores/way'
import { costWords, dayWords, goalWords, wayWords, type T } from '@controller/lib/marketing/new-stores/words'
import { FROM_CONTACT, FROM_SHOP_LIST } from '@controller/lib/store-preview/model'

const nothing: SignUpFacts = { partner: false, preview: null, called: false, whatsapp: false, mailed: false, googleClick: false, utm: null, campaign: false }
const way = (f: Partial<SignUpFacts>) => wayOf({ ...nothing, ...f })
const t: T = (key, values) => `${key}${values ? JSON.stringify(values) : ''}`

describe('the way a sign-up came', () => {
  it('is their own when we know of nothing else', () => {
    expect(way({})).toBe('own')
    expect(way({ utm: { source: 'newsletter', medium: 'social' } })).toBe('own')
  })

  it('follows what we did before the account existed', () => {
    expect(way({ called: true })).toBe('calls')
    expect(way({ mailed: true })).toBe('emails')
    expect(way({ whatsapp: true })).toBe('whatsapp')
    expect(way({ campaign: true })).toBe('known')
    expect(way({ utm: { source: 'Jeffi_Campaign', medium: 'email' } })).toBe('known')
    expect(way({ partner: true })).toBe('partners')
  })

  it('is an ad only for a paid click', () => {
    expect(way({ googleClick: true })).toBe('ads')
    expect(way({ utm: { source: 'google', medium: 'cpc', campaign: 'stores' } })).toBe('ads')
    expect(way({ utm: { source: 'google', medium: 'organic' } })).toBe('own')
  })

  it('follows the preview somebody took over', () => {
    expect(way({ preview: { source: FROM_SHOP_LIST, mailed: true } })).toBe('emails')
    expect(way({ preview: { source: FROM_CONTACT, mailed: false } })).toBe('calls')
    expect(way({ preview: { source: FROM_CONTACT, mailed: true } })).toBe('emails')
    // Made by hand: somebody of us sent it.
    expect(way({ preview: { source: null, mailed: false } })).toBe('known')
  })

  it('takes the first rule that fits: partner, preview, call, email, WhatsApp, ad, own list', () => {
    const all: Partial<SignUpFacts> = { partner: true, preview: { source: null, mailed: true }, called: true, mailed: true, whatsapp: true, googleClick: true, campaign: true }
    expect(way(all)).toBe('partners')
    expect(way({ ...all, partner: false })).toBe('emails')
    expect(way({ ...all, partner: false, preview: null })).toBe('calls')
    expect(way({ ...all, partner: false, preview: null, called: false })).toBe('emails')
    expect(way({ whatsapp: true, googleClick: true, campaign: true })).toBe('whatsapp')
    expect(way({ googleClick: true, campaign: true })).toBe('ads')
  })
})

const goal: Goal = { from: '2033-03-01', until: '2033-03-31', least: 2, planned: 6, best: 9, marks: [{ day: '2033-03-20', stores: 4 }, { day: '2033-03-10', stores: 1 }] }

describe('the periods', () => {
  it('starts a week on Monday', () => {
    // 2033-03-10 is a Thursday, the 13th a Sunday, the 14th a Monday.
    expect(spanRange('week', '2033-03-10', goal)).toEqual({ from: '2033-03-07', to: '2033-03-10' })
    expect(spanRange('week', '2033-03-13', goal)).toEqual({ from: '2033-03-07', to: '2033-03-13' })
    expect(spanRange('week', '2033-03-14', goal)).toEqual({ from: '2033-03-14', to: '2033-03-14' })
  })

  it('starts with the goal, or 30 days back without one', () => {
    expect(spanRange('today', '2033-03-10', goal)).toEqual({ from: '2033-03-10', to: '2033-03-10' })
    expect(spanRange('all', '2033-03-10', goal)).toEqual({ from: '2033-03-01', to: '2033-03-10' })
    expect(spanRange('all', '2033-03-10', null)).toEqual({ from: '2033-02-09', to: '2033-03-10' })
    expect(spanRange('all', '2033-02-20', goal)).toEqual({ from: '2033-02-20', to: '2033-02-20' })
    expect([isSpan('week'), isSpan('month'), isSpan(null)]).toEqual([true, false, false])
  })
})

describe('where the goal stands', () => {
  it('looks at the next mark until one is due', () => {
    expect(goalState(goal, 0, 0, '2033-03-09')).toEqual({ stores: 0, left: 0, due: null, behind: 0, next: { day: '2033-03-10', stores: 1 }, daysLeft: 22 })
  })

  it('is behind on the day of a mark, not the day after', () => {
    expect(goalState(goal, 0, 1, '2033-03-10')).toMatchObject({ due: { stores: 1 }, behind: 1, next: { day: '2033-03-20', stores: 4 }, left: 1 })
    expect(goalState(goal, 3, 0, '2033-03-20')).toMatchObject({ behind: 1, next: { day: '2033-03-31', stores: 6 } })
    expect(goalState(goal, 5, 0, '2033-03-20').behind).toBe(0)
  })

  it('asks for the planned number once the time is over', () => {
    expect(goalState(goal, 5, 0, '2033-04-02')).toEqual({ stores: 5, left: 0, due: { day: '2033-03-31', stores: 6 }, behind: 1, next: null, daysLeft: 0 })
    expect(goalState({ ...goal, marks: [] }, 0, 0, '2033-03-05')).toMatchObject({ due: null, behind: 0, next: { day: '2033-03-31', stores: 6 } })
  })

  it('says it in one sentence', () => {
    const day = (d: string) => d
    expect(goalWords(t, goalState(goal, 0, 0, '2033-03-10'), 'en')).toBe('goal.behind{"count":1,"due":1,"day":"10 March"}')
    expect(goalWords(t, goalState(goal, 1, 0, '2033-03-10'), 'en')).toBe('goal.next{"count":4,"day":"20 March"}')
    expect(goalWords(t, goalState(goal, 6, 0, '2033-04-02'), 'en')).toBe('goal.reached')
    expect(dayWords('2033-01-01', 'hi')).toBe('1 जनवरी')
  })
})

describe('the numbers', () => {
  it('adds up, and a day kept before a way existed has none of it', () => {
    const n = addNumbers(emptyNumbers(), { calls: { ...emptyWay(), contacts: 3, cost: { paise: 500, gaps: ['call_price'] } }, ads: { cost: { paise: 100, gaps: ['google_ads'] } } })
    addNumbers(n, { calls: { contacts: 2, cost: { paise: 50, gaps: ['call_price'] } } })
    expect(n.calls).toMatchObject({ contacts: 5, answers: 0, cost: { paise: 550, gaps: ['call_price'] } })
    expect(totalOf(n)).toMatchObject({ contacts: 5, cost: { paise: 650, gaps: ['call_price', 'google_ads'] } })
    expect(emptyNumbers().calls.contacts).toBe(0)
  })

  it('never says 0 for what nobody counts or knows', () => {
    expect(WAYS.filter(w => !isCounted(w, 'contacts'))).toEqual(['partners', 'own'])
    expect(WAYS.every(w => isCounted(w, 'signups') && isCounted(w, 'live') && isCounted(w, 'paid'))).toBe(true)
    expect(costWords(t, { paise: 0, gaps: [] })).toBe('₹0')
    expect(costWords(t, { paise: 0, gaps: ['mailbox'] })).toBe('cost.unknown')
    expect(costWords(t, { paise: 123450, gaps: ['call_price'] })).toBe('cost.partly{"amount":"₹1,235"}')
  })

  it('leaves the zeros out of a sentence', () => {
    expect(wayWords(t, 'calls', { ...emptyWay(), contacts: 12, paid: 1 })).toBe('brought.contacts{"count":12}, brought.paid{"count":1}')
    expect(wayWords(t, 'own', { ...emptyWay(), contacts: 4, signups: 2 })).toBe('brought.signups{"count":2}')
    expect(wayWords(t, 'calls', { ...emptyWay(), cost: { paise: 0, gaps: ['call_price'] } })).toBe('cost.line{"cost":"cost.unknown"}')
    expect(wayWords(t, 'calls', emptyWay())).toBeNull()
  })
})
