import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildWhere, countQuery, exportQuery, normalizeQuery, valuesQuery } from '@jeffi/list-filters'

const access = vi.hoisted(() => ({ assertAuditAccess: vi.fn(async () => {}) }))
vi.mock('@/lib/platform-audit/access', () => access)

import { MASKED_IP_SQL, PLATFORM_AUDIT_BRANCHES, PLATFORM_AUDIT_ENTITY, PLATFORM_AUDIT_ROOT } from '@/lib/filters/entities/platform-audit'
import { PLATFORM_AUDIT_FIELDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES } from '@/lib/filters/fields/platform-audit'
import { getEntity } from '@/lib/filters/registry'
import { getExport } from '@/lib/export/registry'

const E = PLATFORM_AUDIT_ENTITY
const q = (qs: string) => normalizeQuery(E, new URLSearchParams(qs))

beforeEach(() => access.assertAuditAccess.mockReset().mockResolvedValue(undefined))

describe('platform audit entity', () => {
  it('has one branch per source, each tagging its rows with that source', () => {
    expect(Object.keys(PLATFORM_AUDIT_BRANCHES)).toEqual(Object.keys(PLATFORM_AUDIT_SOURCES))
    expect(PLATFORM_AUDIT_BRANCHES.admin).toContain("'admin'::text AS source")
    expect(PLATFORM_AUDIT_BRANCHES.security).toContain("'security'::text AS source")
    for (const s of ['provisioning', 'wallet', 'kyc', 'service'] as const) expect(PLATFORM_AUDIT_BRANCHES[s]).toContain(`'${s}'::text`)
  })

  it('splits admin_audit_log on the sign-in security marker', () => {
    expect(PLATFORM_AUDIT_BRANCHES.security).toContain("(l.metadata->>'kind') = 'sign_in_security'")
    expect(PLATFORM_AUDIT_BRANCHES.admin).toContain("(l.metadata->>'kind') IS DISTINCT FROM 'sign_in_security'")
  })

  it('reads decisions only once they are reviewed', () => {
    expect(PLATFORM_AUDIT_BRANCHES.kyc).toContain('WHERE k.reviewed_at IS NOT NULL')
    expect(PLATFORM_AUDIT_BRANCHES.service).toContain('WHERE s.reviewed_at IS NOT NULL')
  })

  it('is a UNION ALL root on the control-plane DB, keyed by e.id', () => {
    expect(PLATFORM_AUDIT_ROOT.startsWith('((SELECT')).toBe(true)
    expect(PLATFORM_AUDIT_ROOT.match(/UNION ALL/g)).toHaveLength(Object.keys(PLATFORM_AUDIT_SOURCES).length - 1)
    expect(E).toMatchObject({ key: PLATFORM_AUDIT_KEY, db: 'control', alias: 'e', pk: 'id', period: 'created', defaultWindowDays: 7 })
  })

  it('filters by source, store, actor, action, record and dates on the merged columns', () => {
    const w = buildWhere(E, q('source=wallet|kyc&tenant=acme&actor=Asha&action=approve&entity_type=kyc&entity_id=ab&from=2026-11-01&to=2026-11-29'))
    const sql = w.conditions.join(' AND ')
    expect(sql).toContain('e.source')
    expect(sql).toContain('e.tenant')
    expect(sql).toContain('e.actor')
    expect(sql).toContain('e.action')
    expect(sql).toContain('e.entity_type')
    expect(sql).toContain('e.entity_id')
    expect(sql).toContain('e.at')
    expect(sql).toContain('e.source IN (')
    expect(w.params).toEqual(expect.arrayContaining(['wallet', 'kyc', 'acme', 'Asha', '2026-11-01', '2026-11-29']))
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

  it('counts and exports over the same root', () => {
    expect(countQuery(E, q(''), 100).sql).toContain(PLATFORM_AUDIT_ROOT)
    const ex = exportQuery(E, q('source=security'), { limit: 10, ids: ['security:1'] })!
    expect(ex.sql).toContain('ORDER BY e.at, e.id')
    expect(ex.sql).toContain('(e.id)::text = ANY(')
    expect(ex.sql).toContain('host(e.ip)')
  })

  it('masks IPs in SQL: two IPv4 octets or three IPv6 groups', () => {
    const sql = MASKED_IP_SQL('x.ip')
    expect(sql).toContain('x.ip IS NULL')
    expect(sql).toContain("'\\2.x.x'")
    expect(sql).toContain("'\\1x'")
  })

  it('checks controller access before any runner reads rows', async () => {
    await expect(E.context!({})).resolves.toEqual({})
    expect(access.assertAuditAccess).toHaveBeenCalledTimes(1)
    access.assertAuditAccess.mockRejectedValueOnce(new Error('nope'))
    await expect(E.context!({})).rejects.toThrow('nope')
  })

  it('keeps the source filter quick and the rest in the panel', () => {
    const source = PLATFORM_AUDIT_FIELDS.find(f => f.key === 'source')!
    expect(source.quick).toBe(true)
    expect(source.options?.map(o => o.value)).toEqual(Object.keys(PLATFORM_AUDIT_SOURCES))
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
  })
})
