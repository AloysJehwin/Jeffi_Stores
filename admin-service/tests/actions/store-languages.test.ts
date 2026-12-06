import { describe, it, expect, vi, beforeEach } from 'vitest'

const getAdminSession = vi.fn()
const setStoreLocales = vi.fn()
const setContentLocale = vi.fn()
const reconcileContentLocale = vi.fn()
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: () => getAdminSession() }))
vi.mock('@/lib/i18n/store-locales', () => ({ setStoreLocales: (input: unknown) => setStoreLocales(input) }))
vi.mock('@/lib/i18n/content/settings', () => ({
  setContentLocale: (value: unknown) => setContentLocale(value),
  reconcileContentLocale: () => reconcileContentLocale(),
}))

import { saveContentLocale, saveStoreLanguages } from '@admin/app/(admin)/admin/settings/_components/languages-actions'

const input = { defaultLocale: 'ta', enabled: ['en', 'ta'] }

describe('saveStoreLanguages', () => {
  beforeEach(() => {
    getAdminSession.mockReset()
    setStoreLocales.mockReset().mockResolvedValue({ defaultLocale: 'ta', enabled: ['en', 'ta'] })
    setContentLocale.mockReset().mockResolvedValue('ta')
    reconcileContentLocale.mockReset().mockResolvedValue(undefined)
  })

  it('refuses a caller with no session', async () => {
    getAdminSession.mockResolvedValue(null)
    await expect(saveStoreLanguages(input)).rejects.toThrow('Insufficient permissions')
    expect(setStoreLocales).not.toHaveBeenCalled()
  })

  it('refuses a caller who can only read settings', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:read'] })
    await expect(saveStoreLanguages(input)).rejects.toThrow('Insufficient permissions')
    expect(setStoreLocales).not.toHaveBeenCalled()
  })

  it('saves for a caller with settings:write', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    await expect(saveStoreLanguages(input)).resolves.toEqual({ ok: true, defaultLocale: 'ta', enabled: ['en', 'ta'] })
    expect(setStoreLocales).toHaveBeenCalledWith(input)
    expect(reconcileContentLocale).toHaveBeenCalledTimes(1)
  })

  it('rejects a language it does not support', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    await expect(saveStoreLanguages({ defaultLocale: 'fr', enabled: ['en'] })).resolves.toEqual({ ok: false })
    await expect(saveStoreLanguages({ defaultLocale: 'en', enabled: ['en', 'fr'] })).resolves.toEqual({ ok: false })
    expect(setStoreLocales).not.toHaveBeenCalled()
  })
})

describe('saveContentLocale', () => {
  beforeEach(() => {
    getAdminSession.mockReset()
    setContentLocale.mockReset().mockResolvedValue('ta')
  })

  it('refuses a caller who can only read settings', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:read'] })
    await expect(saveContentLocale({ contentLocale: 'ta' })).rejects.toThrow('Insufficient permissions')
    expect(setContentLocale).not.toHaveBeenCalled()
  })

  it('saves a language, and an empty value for the store default', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    await expect(saveContentLocale({ contentLocale: 'ta' })).resolves.toEqual({ ok: true, contentLocale: 'ta' })
    setContentLocale.mockResolvedValue(null)
    await expect(saveContentLocale({ contentLocale: '' })).resolves.toEqual({ ok: true, contentLocale: null })
    expect(setContentLocale).toHaveBeenLastCalledWith('')
  })

  it('rejects a language it does not support', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    await expect(saveContentLocale({ contentLocale: 'fr' })).resolves.toEqual({ ok: false })
    expect(setContentLocale).not.toHaveBeenCalled()
  })
})
