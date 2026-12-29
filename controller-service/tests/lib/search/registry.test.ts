import { describe, it, expect } from 'vitest'
import { buildControllerSearchIndex, searchableHrefs } from '@controller/lib/search/registry'
import { CONTROLLER_PAGE_TABS, CONTROLLER_ENTITY_PAGES, SETTINGS_TABS, TENANT_DETAIL_TABS } from '@controller/lib/search/page-tabs'
import { TENANT_TABS } from '@controller/components/admin/ecom/EcomUI'
import { CONTROLLER_NAV } from '@controller/lib/controller-nav'
import { pageArea } from '@/lib/controller-auth/roles'

const ids = (who: Parameters<typeof buildControllerSearchIndex>[0]) => buildControllerSearchIndex(who).map(e => e.id)

describe('buildControllerSearchIndex', () => {
  it('gives an administrator every page, tab, Settings and action', () => {
    const all = ids('administrator')
    for (const l of CONTROLLER_NAV.filter(l => !l.requiresManagedAds)) expect(all).toContain(`page:${l.href}`)
    expect(all).toEqual(expect.arrayContaining(['tab:/pricing:ai', 'tab:/infrastructure:provisioning', 'tab:/team:grants', 'tab:/support:canned', 'tab:/settings:security', 'page:/settings', 'action:invite-member', 'action:edit-pricing']))
  })

  it('leaves out the default tab, which is the page itself', () => {
    expect(ids('administrator')).not.toContain('tab:/pricing:server')
  })

  it('hides pages, their tabs and actions outside the member’s scopes', () => {
    const all = ids('support')
    expect(all).toContain('page:/support')
    expect(all).toContain('action:new-canned')
    expect(all).not.toEqual(expect.arrayContaining(['page:/pricing']))
    expect(all.some(i => i.startsWith('tab:/pricing') || i.startsWith('tab:/team'))).toBe(false)
    expect(all).not.toContain('action:invite-member')
    expect(all).not.toContain('action:edit-pricing')
  })

  it('follows a member’s own scopes, not their role', () => {
    const all = ids({ role: 'viewer', scopes: ['pricing:write'] })
    expect(all).toContain('page:/pricing')
    expect(all).toContain('action:edit-pricing')
    expect(all).not.toContain('page:/support')
  })

  it('always offers Settings and the self-service actions', () => {
    const all = ids('viewer')
    expect(all).toEqual(expect.arrayContaining(['page:/settings', 'tab:/settings:profile', 'tab:/settings:sessions', 'action:add-passkey', 'action:sign-out-others']))
  })

  it('links tabs with ?tab= and gives each a parent page', () => {
    const tab = buildControllerSearchIndex('administrator').find(e => e.id === 'tab:/workflows:skills')!
    expect(tab).toMatchObject({ href: '/workflows?tab=skills', parent: 'Workflows', label: 'Agents' })
  })

  it('finds the customers found twice, under Customers', () => {
    const tab = buildControllerSearchIndex('administrator').find(e => e.id === 'tab:/tenants:same')!
    expect(tab).toMatchObject({ href: '/tenants?tab=same', label: 'Same customer?' })
  })
})

describe('page-tabs', () => {
  it('keeps the store detail tabs equal to the page’s own', () => {
    expect(TENANT_DETAIL_TABS).toEqual(TENANT_TABS.map(t => ({ key: t.key, label: t.label })))
  })

  it('every searchable href is a page some area opens', () => {
    for (const h of searchableHrefs()) expect(pageArea(h)).not.toBe('platform')
  })

  it('has a unique id per page and a default tab where tabs exist', () => {
    for (const tabs of Object.values(CONTROLLER_PAGE_TABS)) {
      expect(new Set(tabs.map(t => t.id)).size).toBe(tabs.length)
      expect(tabs.some(t => t.href === '')).toBe(true)
    }
    expect(SETTINGS_TABS.map(t => t.id)).toEqual(['profile', 'security', 'sessions', 'preferences'])
  })

  it('maps each record type to a page', () => {
    expect(Object.keys(CONTROLLER_ENTITY_PAGES).sort()).toEqual(['owners', 'provisioning', 'support', 'team', 'tenant_tabs', 'tenants'])
  })
})
