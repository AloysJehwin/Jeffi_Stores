import { describe, it, expect, vi, beforeEach } from 'vitest'

const getAdminSession = vi.fn()
const setStoreLocales = vi.fn()
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: () => getAdminSession() }))
vi.mock('@/lib/i18n/store-locales', () => ({ setStoreLocales: (input: unknown) => setStoreLocales(input) }))

import { saveStoreLanguages } from '@admin/app/(admin)/admin/settings/_components/languages-actions'

const input = { defaultLocale: 'ta', enabled: ['en', 'ta'] }

describe('saveStoreLanguages', () => {
  beforeEach(() => {
    getAdminSession.mockReset()
    setStoreLocales.mockReset().mockResolvedValue({ defaultLocale: 'ta', enabled: ['en', 'ta'] })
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
  })

  it('rejects a language it does not support', async () => {
    getAdminSession.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    await expect(saveStoreLanguages({ defaultLocale: 'fr', enabled: ['en'] })).resolves.toEqual({ ok: false })
    await expect(saveStoreLanguages({ defaultLocale: 'en', enabled: ['en', 'fr'] })).resolves.toEqual({ ok: false })
    expect(setStoreLocales).not.toHaveBeenCalled()
  })
})
