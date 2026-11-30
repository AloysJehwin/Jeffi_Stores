import { describe, it, expect } from 'vitest'
import { AUDIT_COLUMNS, CONTROLLER_AUDIT_ADAPTER, PLATFORM_AUDIT_ADAPTERS, auditEventRef, enabledAuditAdapters } from '@/lib/platform-audit/sources'
import { PLATFORM_AUDIT_SOURCES } from '@/lib/filters/fields/platform-audit'

const UID = '0f762543-2016-4399-949d-3c01468237eb'
const TENANT = 'fb664303-17cb-4d5b-afc1-cd08b315ca06'

/** Top-level SELECT list items of an adapter's list SQL (commas inside parentheses ignored). */
function selectItems(sql: string): string[] {
  const body = sql.slice(sql.indexOf('SELECT') + 6, sql.search(/\n\s*FROM /))
  const out: string[] = []
  let depth = 0
  let cur = ''
  let quote = false
  for (const ch of body) {
    if (ch === "'") quote = !quote
    if (!quote && ch === '(') depth++
    if (!quote && ch === ')') depth--
    if (!quote && ch === ',' && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  return [...out, cur.trim()]
}

describe('platform audit sources', () => {
  it('has one adapter per enabled source, labelled as the filter labels them', () => {
    const enabled = enabledAuditAdapters()
    expect(enabled.map(a => a.key)).toEqual(Object.keys(PLATFORM_AUDIT_SOURCES))
    for (const a of enabled) expect(a.label).toBe(PLATFORM_AUDIT_SOURCES[a.key as keyof typeof PLATFORM_AUDIT_SOURCES])
  })

  it('maps every table onto the same columns', () => {
    for (const a of PLATFORM_AUDIT_ADAPTERS) expect(selectItems(a.list), a.key).toHaveLength(AUDIT_COLUMNS.length)
    expect(selectItems(PLATFORM_AUDIT_ADAPTERS[0].list).map(s => s.split(/\s+AS\s+/).pop())).toEqual([...AUDIT_COLUMNS])
  })

  it('tags each source with its constant and labels actors by identity', () => {
    const by = Object.fromEntries(PLATFORM_AUDIT_ADAPTERS.map(a => [a.key, a]))
    expect(by.admin.list).toContain("'admin'::text AS source")
    expect(by.security.list).toContain("(l.metadata->>'kind') = 'sign_in_security'")
    expect(by.admin.list).toContain("(l.metadata->>'kind') IS DISTINCT FROM 'sign_in_security'")
    expect(by.admin.list).toContain("WHEN l.admin_id IS NULL THEN 'system' ELSE 'store_admin'")
    expect(by.provisioning.list).toContain("'system'::text")
    expect(by.wallet.list).toContain("WHEN w.entry_type = 'recharge' THEN 'owner' ELSE 'system'")
    expect(by.kyc.list).toContain('WHERE k.reviewed_at IS NOT NULL')
    expect(by.service.list).toContain('WHERE s.reviewed_at IS NOT NULL')
  })

  it('enables the controller audit adapter', () => {
    expect(CONTROLLER_AUDIT_ADAPTER).toMatchObject({ key: 'controller', label: 'Controller actions', enabled: true })
    expect(CONTROLLER_AUDIT_ADAPTER.list).toContain("'controller'::text, c.actor_id::text")
    expect(CONTROLLER_AUDIT_ADAPTER.list).toContain('LEFT JOIN controller_users cu ON cu.id = c.actor_id')
    expect(enabledAuditAdapters()).toContain(CONTROLLER_AUDIT_ADAPTER)
    expect(auditEventRef(`controller:${UID}`)).toMatchObject({ adapter: { key: 'controller' }, params: [UID] })
  })

  it('resolves event ids to their adapter and detail params', () => {
    expect(auditEventRef(`admin:${UID}`)).toMatchObject({ adapter: { key: 'admin' }, params: [UID] })
    expect(auditEventRef(`wallet:${UID}`)?.adapter.detail).toContain('FROM wallet_ledger')
    expect(auditEventRef(`service:${TENANT}:messaging`)).toMatchObject({ adapter: { key: 'service' }, params: [TENANT, 'messaging'] })
  })

  it('rejects unknown sources, bad ids and injection attempts', () => {
    for (const bad of ['', UID, `nope:${UID}`, 'admin:1', `admin:${UID}'--`, `service:${TENANT}`, `service:${TENANT}:Bad-Name`, 'service:x:messaging', `constructor:${UID}`])
      expect(auditEventRef(bad)).toBeNull()
  })

  it('keeps KYC tax ids and contact details out of the detail', () => {
    const kyc = PLATFORM_AUDIT_ADAPTERS.find(a => a.key === 'kyc')!
    for (const col of ['pan', 'gst_number', 'mobile', 'business_address']) expect(kyc.detail).not.toMatch(new RegExp(`'${col}'`))
  })
})
