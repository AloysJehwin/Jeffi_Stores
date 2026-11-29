import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildWhere, countQuery, exportQuery, normalizeQuery, valuesQuery } from '@jeffi/list-filters'

const access = vi.hoisted(() => ({ assertAuditAccess: vi.fn(async () => {}) }))
vi.mock('@/lib/platform-audit/access', () => access)

import { MASKED_IP_SQL, PLATFORM_AUDIT_ENTITY, PLATFORM_AUDIT_ROOT } from '@/lib/filters/entities/platform-audit'
import { PLATFORM_AUDIT_FIELDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES } from '@/lib/filters/fields/platform-audit'
import { CONTROLLER_AUDIT_ADAPTER, enabledAuditAdapters } from '@/lib/platform-audit/sources'
import { getEntity } from '@/lib/filters/registry'
import { getExport } from '@/lib/export/registry'

const E = PLATFORM_AUDIT_ENTITY
const q = (qs: string) => normalizeQuery(E, new URLSearchParams(qs))

beforeEach(() => access.assertAuditAccess.mockReset().mockResolvedValue(undefined))

describe('platform audit entity', () => {
  it('is the UNION ALL of the enabled adapters on the control-plane DB, keyed by e.id', () => {
    const adapters = enabledAuditAdapters()
    for (const a of adapters) expect(PLATFORM_AUDIT_ROOT).toContain(a.list)
    expect(PLATFORM_AUDIT_ROOT).not.toContain('controller_audit_log')
    expect(PLATFORM_AUDIT_ROOT).not.toContain(CONTROLLER_AUDIT_ADAPTER.list)
    expect(PLATFORM_AUDIT_ROOT.match(/UNION ALL/g)).toHaveLength(adapters.length - 1)
    expect(E).toMatchObject({ key: PLATFORM_AUDIT_KEY, db: 'control', alias: 'e', pk: 'id', period: 'created', defaultWindowDays: 7 })
  })

  it('filters by source, actor type, store, actor, action, record and dates on the merged columns', () => {
    const w = buildWhere(E, q('source=wallet|kyc&actor_kind=controller&tenant=acme&actor=Asha&action=approve&entity_type=kyc&entity_id=ab&from=2026-11-01&to=2026-11-29'))
    const sql = w.conditions.join(' AND ')
    for (const col of ['e.source IN (', 'e.actor_kind IN (', 'e.tenant', 'e.actor', 'e.action', 'e.entity_type', 'e.entity_id', 'e.at']) expect(sql).toContain(col)
    expect(w.params).toEqual(expect.arrayContaining(['wallet', 'kyc', 'controller', 'acme', 'Asha', '2026-11-01', '2026-11-29']))
  })

  it('searches the summary, metadata and record id with one escaped pattern', () => {
    const w = buildWhere(E, q('search=50%_off'))
    expect(w.conditions[0]).toBe('(e.summary ILIKE $1 OR e.meta ILIKE $1 OR e.entity_id ILIKE $1)')
    expect(w.params).toEqual(['%50\\%\\_off%'])
  })

  it('offers value help on actor, action, record type and store', () => {
    for (const f of ['actor', 'action', 'entity_type', 'tenant']) expect(valuesQuery(E, f, {})).not.toBeNull()
    expect(valuesQuery(E, 'source', {})).toBeNull()
  })

  it('counts and exports over the same root, with actor type and both IP columns', () => {
    expect(countQuery(E, q(''), 100).sql).toContain(PLATFORM_AUDIT_ROOT)
    const ex = exportQuery(E, q('source=security'), { limit: 10, ids: ['security:1'] })!
    expect(ex.sql).toContain('ORDER BY e.at, e.id')
    expect(ex.sql).toContain('(e.id)::text = ANY(')
    expect(ex.sql).toContain("WHEN 'store_admin' THEN 'Store admin'")
    expect(ex.sql).toContain('e.ip AS "ip"')
  })

  it('masks IPs on the text column: two IPv4 octets or three IPv6 groups', () => {
    const sql = MASKED_IP_SQL('x.ip')
    expect(sql).toContain('x.ip IS NULL')
    expect(sql).not.toContain('host(')
    expect(sql).toContain("'\\2.x.x'")
    expect(sql).toContain("'\\1x'")
  })

  it('checks controller access before any runner reads rows', async () => {
    await expect(E.context!({})).resolves.toEqual({})
    expect(access.assertAuditAccess).toHaveBeenCalledTimes(1)
    access.assertAuditAccess.mockRejectedValueOnce(new Error('nope'))
    await expect(E.context!({})).rejects.toThrow('nope')
  })

  it('keeps the source filter quick and offers each actor type', () => {
    const source = PLATFORM_AUDIT_FIELDS.find(f => f.key === 'source')!
    expect(source.quick).toBe(true)
    expect(source.options?.map(o => o.value)).toEqual(Object.keys(PLATFORM_AUDIT_SOURCES))
    expect(PLATFORM_AUDIT_FIELDS.find(f => f.key === 'actor_kind')?.options?.map(o => o.label)).toEqual(['Controller', 'Store admin', 'Store owner', 'System'])
  })
})

describe('registries', () => {
  it('registers the list for value help and saved views, without the generic export', () => {
    const e = getEntity(PLATFORM_AUDIT_KEY)!
    expect(e.root).toBe(PLATFORM_AUDIT_ROOT)
    expect(e.export).toBeUndefined()
    expect(e.context).toBeTypeOf('function')
  })

  it('exports through its own report definition', () => {
    const def = getExport(PLATFORM_AUDIT_KEY)!
    expect(def.title).toBe('Platform audit trail')
    expect(def.scopes).toEqual(['filtered', 'page', 'selected', 'all'])
    expect(def.columns.find(c => c.key === 'ip')?.optional).toBe(true)
    expect(def.columns.find(c => c.key === 'ip_masked')?.optional).toBeFalsy()
    expect(def.columns.find(c => c.key === 'actor_kind')?.label).toBe('Actor type')
  })
})
