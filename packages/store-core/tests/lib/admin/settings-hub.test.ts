import { describe, it, expect } from 'vitest'
import { resolveSettingsHubTab, settingsHubMovedTo, siteControlsMovedTo, visibleSettingsHubTabs } from '@/lib/admin/settings-hub'

const ids = (role: string, scopes: string[]) => visibleSettingsHubTabs(role, scopes).map(t => t.id)

describe('settings hub: Providers tab', () => {
  it('shows to a controller session', () => {
    expect(ids('administrator', [])).toContain('providers')
  })

  it('shows to a store admin holding settings:read', () => {
    expect(ids('super_admin', ['settings:read'])).toContain('providers')
    expect(ids('manager', ['settings:write'])).toContain('providers')
  })

  it('hides from an admin without settings:read', () => {
    expect(ids('manager', ['dashboard:read'])).not.toContain('providers')
  })
})

describe('settings hub: tab line', () => {
  it('lists the tabs in order for the platform owner', () => {
    expect(ids('super_admin', ['settings:read', 'settings:write', 'service_accounts:read', 'audit:read'])).toEqual([
      'account', 'security', 'team', 'numbers', 'providers', 'assistant', 'daily-email', 'service-accounts', 'cli', 'audit',
    ])
  })

  it('keeps Admin assistant and Daily email behind settings:write, as in Site Controls', () => {
    expect(ids('manager', ['settings:read'])).not.toContain('assistant')
    expect(ids('manager', ['settings:read'])).not.toContain('daily-email')
    expect(ids('manager', ['settings:write'])).toEqual(expect.arrayContaining(['assistant', 'daily-email']))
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
