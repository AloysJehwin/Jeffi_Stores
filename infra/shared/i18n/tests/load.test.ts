import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import {
  mergeCatalog,
  mergeTrees,
  mergeWithFallback,
  nestNamespace,
  pickNamespaces,
  readsOverlay,
  translatedFromIndia,
  translatorFor,
  warnOnce,
  withOverlay,
  type Messages,
} from '../src'
import { getTranslator, loadMessages } from '../src/load'

describe('message trees', () => {
  it('puts English under a gap and says which keys are missing', () => {
    const { messages, missing } = mergeWithFallback({ a: { b: 'B', c: 'C' }, d: 'D' }, { a: { b: 'बी', c: '' } })
    expect(messages).toEqual({ a: { b: 'बी', c: 'C' }, d: 'D' })
    expect(missing).toEqual(['a.c', 'd'])
  })

  it('nests, merges and picks namespaces', () => {
    const tree = mergeTrees(nestNamespace('admin.orders', { title: 'Orders' }), nestNamespace('admin', { name: 'Admin' }))
    expect(tree).toEqual({ admin: { orders: { title: 'Orders' }, name: 'Admin' } })
    expect(pickNamespaces(tree, ['admin.orders', 'nope'])).toEqual({ admin: { orders: { title: 'Orders' } } })
    expect(pickNamespaces(tree, ['admin.orders.title', 'admin.orders.nope'])).toEqual({ admin: { orders: { title: 'Orders' } } })
  })

  it('warns once per message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnOnce('only once')
    warnOnce('only once')
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('translating', () => {
  it('formats ICU arguments and plurals', () => {
    const t = translatorFor('en', { n: { count: '{count, plural, one {{count} item} other {{count} items}}' } }, 'n')
    expect(t('count', { count: 1 })).toBe('1 item')
    expect(t('count', { count: 12 })).toBe('12 items')
    expect(t.has('count')).toBe(true)
    expect(t.has('nope')).toBe(false)
  })

  it('loads the named catalogs as one tree', async () => {
    const messages = await loadMessages('en', ['common', 'storefront.chrome'])
    expect(messages).toMatchObject({ common: { language: 'Language' }, storefront: { chrome: { cart: { label: 'Cart' } } } })
  })

  it('translates from a catalog file or a path inside one', async () => {
    const hi = await getTranslator('hi', 'storefront.chrome.cart')
    expect(hi('label')).toBe('कार्ट')
    const english = await getTranslator(undefined, 'common')
    expect(english('actions.save')).toBe('Save')
  })

  it('answers in English for an unknown language and does not throw for an unknown namespace', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await getTranslator('xx', 'common'))('actions.save')).toBe('Save')
    const nothing = await getTranslator('en', 'no-such-namespace')
    expect(() => nothing('key')).not.toThrow()
    expect(await loadMessages('en', ['../../package'])).toEqual({})
    expect(warn).toHaveBeenCalled()
  })

  it('has every English key in every shipped language', async () => {
    const { offeredLocales } = await import('../src')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const locale of offeredLocales()) await loadMessages(locale, ['common', 'storefront.chrome'])
    expect(warn.mock.calls.filter(([m]) => String(m).includes('translation for'))).toEqual([])
  })
})

describe('a store outside India', () => {
  const germany = { isIndia: false }
  const india = { isIndia: true }
  const leaves = (tree: Messages, prefix = ''): [string, string][] =>
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === 'string' ? [[prefix + key, value] as [string, string]] : leaves(value, `${prefix}${key}.`))

  it('lays the overlay over English only where the base has the key', () => {
    const base: Messages = { a: { b: 'GST invoice', c: 'Cart' }, d: 'PIN code' }
    expect(withOverlay(base, { a: { b: 'Tax invoice', stray: 'x' }, d: '' })).toEqual({ a: { b: 'Tax invoice', c: 'Cart' }, d: 'PIN code' })
    expect(withOverlay(base, null)).toBe(base)
  })

  it('gives an Indian language the overlay English for an overlay key and keeps its own text elsewhere', () => {
    const english: Messages = { tax: 'Incl. GST', cart: 'Cart' }
    const tamil: Messages = { tax: 'GST உட்பட', cart: 'கார்ட்' }
    expect(mergeCatalog('ta', english, tamil, { tax: 'Incl. tax' }).messages).toEqual({ tax: 'Incl. tax', cart: 'கார்ட்' })
    expect(mergeCatalog('ta', english, tamil, null).messages).toEqual(tamil)
    expect(mergeCatalog('en', english, null, { tax: 'Incl. tax' }).messages).toEqual({ tax: 'Incl. tax', cart: 'Cart' })
    expect([translatedFromIndia('ta'), translatedFromIndia('en'), translatedFromIndia('xx')]).toEqual([true, false, false])
  })

  it('reads the overlay only for a region outside India', () => {
    expect([readsOverlay(germany), readsOverlay(india), readsOverlay(null), readsOverlay(undefined)]).toEqual([true, false, false, false])
  })

  it('words a store abroad neutrally and leaves India as it is', async () => {
    const abroad = await getTranslator('en', 'mobile.auth.business', germany)
    expect(abroad('signInSubtitle')).toBe('Sign in to your business account for trade prices, quotes and invoices.')
    expect((await getTranslator('hi', 'mobile.auth.business', germany))('signInSubtitle')).toBe(abroad('signInSubtitle'))
    expect((await getTranslator('en', 'mobile.auth.business', india))('signInSubtitle')).toContain('GST invoices')
    expect((await getTranslator('en', 'mobile.auth.business'))('signInSubtitle')).toContain('GST invoices')
  })

  it('tells a store abroad how it takes payments without India’s methods', async () => {
    const abroad = await getTranslator('en', 'admin.core', germany)
    expect(abroad('siteControls.region.payments')).toBe('Take payments with the methods below, such as a bank transfer or PayPal.')
    expect((await getTranslator('en', 'admin.core', india))('siteControls.region.payments')).toContain('Razorpay')
  })

  it("gives a store abroad a tagline example of its own, and India keeps its silk", async () => {
    const abroad = await getTranslator('en', 'admin.core', germany)
    expect(abroad('siteControls.identity.taglinePlaceholder')).toBe('Handmade ceramics from a family studio')
    expect((await getTranslator('en', 'admin.core', india))('siteControls.identity.taglinePlaceholder')).toBe('Handwoven silk from Kanchipuram')
  })

  it('reads every overlay text in English and each Indian language abroad, and India its own catalogs', async () => {
    const { LOCALES } = await import('../src')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dir = path.resolve(__dirname, '../messages/en/intl')
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
      const namespace = file.slice(0, -5)
      const overlay = leaves(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Messages)
      // A language from outside India keeps its own translation of an overlay key; these all take the overlay.
      for (const locale of LOCALES.filter(code => code === 'en' || translatedFromIndia(code))) {
        const abroad = new Map(leaves(await loadMessages(locale, [namespace], germany)))
        for (const [key, text] of overlay) expect(abroad.get(`${namespace}.${key}`)).toBe(text)
        expect(await loadMessages(locale, [namespace], india)).toEqual(await loadMessages(locale, [namespace]))
      }
    }
    // Every catalog with an overlay in nine languages: about 5 s on a GitHub machine.
  }, 30_000)
})
