import { describe, it, expect } from 'vitest'
import { resolveSettingsHubTab, settingsHubMovedTo, siteControlsMovedTo, visibleSettingsHubTabs } from '@/lib/admin/settings-hub'

const ids = (role: string, scopes: string[]) => visibleSettingsHubTabs(role, scopes).map(t => t.id)

describe('settings hub: Providers tab', () => {
  it('shows to a controller session', () => {
    expect(ids('administrator', [])).toContain('providers')
  })

  it('shows to an owner holding credentials:read', () => {
    expect(ids('super_admin', ['credentials:read'])).toContain('providers')
  })

  it('hides from a manager or staff, who cannot hold credentials:*', () => {
    expect(ids('admin', ['settings:read', 'credentials:read'])).not.toContain('providers')
    expect(ids('moderator', ['settings:read', 'credentials:read'])).not.toContain('providers')
  })

  it('hides from an owner without credentials:read', () => {
    expect(ids('super_admin', ['settings:read'])).not.toContain('providers')
  })
})

describe('settings hub: tab line', () => {
  it('lists the tabs in order for the platform owner', () => {
    expect(ids('super_admin', ['settings:read', 'settings:write', 'team:read', 'credentials:read', 'service_accounts:read', 'audit:read'])).toEqual([
      'account', 'security', 'team', 'numbers', 'providers', 'assistant', 'daily-email', 'service-accounts', 'cli', 'audit',
    ])
  })

  it('keeps Admin assistant and Daily email behind settings:write, as in Site Controls', () => {
    expect(ids('admin', ['settings:read'])).not.toContain('assistant')
    expect(ids('admin', ['settings:read'])).not.toContain('daily-email')
    expect(ids('admin', ['settings:write'])).toEqual(expect.arrayContaining(['assistant', 'daily-email']))
    expect(ids('moderator', ['settings:write'])).not.toContain('assistant')
    expect(ids('moderator', ['settings:write'])).not.toContain('daily-email')
  })

  it('keeps Team behind team:read, owner only', () => {
    expect(ids('super_admin', ['team:read'])).toContain('team')
    expect(ids('admin', ['team:read'])).not.toContain('team')
  })

  it('no longer has Languages or WhatsApp tabs', () => {
    expect(ids('super_admin', ['settings:read', 'settings:write'])).not.toContain('languages')
    expect(ids('super_admin', ['settings:read', 'settings:write'])).not.toContain('whatsapp')
    expect(resolveSettingsHubTab('languages')).toBe('account')
  })
})

describe('moved tabs', () => {
  it('sends old hub tabs to their new homes', () => {
    expect(settingsHubMovedTo('languages')).toBe('/admin/settings/site-controls?tab=languages')
    expect(settingsHubMovedTo('whatsapp')).toBe('/admin/whatsapp')
    expect(settingsHubMovedTo('numbers')).toBeNull()
    expect(settingsHubMovedTo(null)).toBeNull()
  })

  it('sends old Site Controls tabs to their new homes', () => {
    expect(siteControlsMovedTo('ai')).toBe('/admin/settings?tab=assistant')
    expect(siteControlsMovedTo('daily-email')).toBe('/admin/settings?tab=daily-email')
    expect(siteControlsMovedTo('sign-in')).toBe('/admin/settings/site-controls?tab=customers')
    expect(siteControlsMovedTo('store')).toBeNull()
  })
})
