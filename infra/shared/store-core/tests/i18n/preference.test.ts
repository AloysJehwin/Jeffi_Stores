// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), control: vi.fn(), principal: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: m.control }) }))
vi.mock('@/lib/i18n/principal', () => ({ currentPrincipal: m.principal }))

import { getPreferredLocale, setPreferredLocale } from '@/lib/i18n/preference'
import { ownLocaleAction, saveLocaleAction } from '@/lib/i18n/set-locale-action'

beforeEach(() => {
  m.query.mockResolvedValue({ rows: [] })
  m.queryOne.mockResolvedValue({ preferred_locale: 'ta' })
  m.control.mockResolvedValue({ rows: [{ preferred_locale: 'hi' }] })
  m.principal.mockResolvedValue(null)
})

describe('saved language', () => {
  it('reads each kind of account from its own table', async () => {
    expect(await getPreferredLocale({ type: 'customer', id: 'u1' })).toBe('ta')
    expect(m.queryOne.mock.calls[0][0]).toContain('FROM users')
    expect(await getPreferredLocale({ type: 'owner', id: 'o1' })).toBe('hi')
    expect(m.control.mock.calls[0][0]).toContain('FROM owners')
  })

  it('is null for no choice, an unknown code or a failed read', async () => {
    m.queryOne.mockResolvedValue({ preferred_locale: 'xx' })
    expect(await getPreferredLocale({ type: 'admin', id: 'a1' })).toBeNull()
    m.queryOne.mockRejectedValue(new Error('no column'))
    expect(await getPreferredLocale({ type: 'controller', id: 'c1' })).toBeNull()
  })

  it('writes the caller’s row and reports a failure', async () => {
    expect(await setPreferredLocale({ type: 'admin', id: 'a1' }, 'kn')).toBe(true)
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE admins'), ['a1', 'kn'])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.control.mockRejectedValue(new Error('down'))
    expect(await setPreferredLocale({ type: 'owner', id: 'o1' }, 'kn')).toBe(false)
  })

  it('saves only for a signed-in caller and a known language', async () => {
    expect(await saveLocaleAction('ta')).toEqual({ saved: false })
    expect(m.query).not.toHaveBeenCalled()
    m.principal.mockResolvedValue({ type: 'customer', id: 'u1' })
    expect(await saveLocaleAction('xx')).toEqual({ saved: false })
    expect(await saveLocaleAction('ta')).toEqual({ saved: true })
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE users'), ['u1', 'ta'])
  })

  it('reads back only the caller’s own language', async () => {
    expect(await ownLocaleAction()).toBeNull()
    expect(m.queryOne).not.toHaveBeenCalled()
    m.principal.mockResolvedValue({ type: 'admin', id: 'a1' })
    expect(await ownLocaleAction()).toBe('ta')
    expect(m.queryOne).toHaveBeenCalledWith(expect.stringContaining('FROM admins'), ['a1'])
  })
})
