import { describe, expect, it } from 'vitest'
import type { Messages } from '@jeffi/i18n'
import { messagesFor } from '../../client/src/i18n/catalogs'

// The app's loader: a store abroad reads the neutral overlay (messages/en/intl), also in an Indian language.
const at = (tree: Messages, key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Messages | undefined)?.[part], tree)
const review = 'mobile.businessPending.steps.review'

describe('the app catalogs for a store abroad', () => {
  it('reads tax wording abroad and India its GST wording', () => {
    expect(at(messagesFor('en', true), 'mobile.auth.business.signInSubtitle')).toBe('Sign in to your business account for trade prices, quotes and invoices.')
    expect(at(messagesFor('en', true), review)).toBe('Our team reviews your business details and tax ID.')
    expect(at(messagesFor('en'), review)).toBe('Our team reviews your business details and GST number.')
  })

  it('promises help abroad without the hours no store has set', () => {
    expect(at(messagesFor('en', true), 'mobile.info.about.features.support')).toEqual({ title: 'Support', body: 'We are happy to help.' })
    expect(JSON.stringify(messagesFor('en', true))).not.toMatch(/24\s?[×/]\s?7|round-the-clock/)
    expect(at(messagesFor('en'), 'mobile.info.about.features.support.title')).toBe('24/7 Support')
  })

  it('gives an Indian language the overlay English abroad and its own text in India', () => {
    expect(at(messagesFor('ta', true), review)).toBe('Our team reviews your business details and tax ID.')
    expect(at(messagesFor('ta'), review)).not.toContain('tax ID')
  })

  it('keeps every text the overlay does not name', () => {
    expect(at(messagesFor('en', true), 'common.actions.save')).toBe(at(messagesFor('en'), 'common.actions.save'))
    expect(at(messagesFor('hi', true), 'mobile.auth.business.gstNumber')).toBe(at(messagesFor('hi'), 'mobile.auth.business.gstNumber'))
  })
})
