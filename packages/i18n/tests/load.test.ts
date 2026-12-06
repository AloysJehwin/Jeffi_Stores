import { describe, it, expect, vi } from 'vitest'
import { mergeTrees, mergeWithFallback, nestNamespace, pickNamespaces, translatorFor, warnOnce } from '../src'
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
    const { LOCALES } = await import('../src')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const locale of LOCALES) await loadMessages(locale, ['common', 'storefront.chrome'])
    expect(warn.mock.calls.filter(([m]) => String(m).includes('translation for'))).toEqual([])
  })
})
