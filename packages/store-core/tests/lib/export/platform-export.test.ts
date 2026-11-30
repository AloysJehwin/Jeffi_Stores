import { describe, it, expect, vi, beforeEach } from 'vitest'

const access = vi.hoisted(() => {
  class AuditAccessError extends Error {
    constructor(public reason: string) {
      super('The platform audit trail is only available on the controller')
    }
  }
  return { AuditAccessError, assertAuditAccess: vi.fn(async () => {}) }
})
vi.mock('@/lib/platform-audit/access', () => access)
const run = vi.hoisted(() => ({ cappedCount: vi.fn(async () => ({ count: 12, capped: false })), withTimeout: vi.fn(), filterContext: vi.fn(async () => ({})) }))
vi.mock('@/lib/filters/run', () => run)

import { OUTREACH_CONTACTS_EXPORT, PLATFORM_AUDIT_EXPORT, PLATFORM_EXPORTS } from '@/lib/export/definitions/platform'
import { ExportError } from '@/lib/export/pipeline'
import type { ExportRunContext } from '@/lib/export/define'
import { PLATFORM_AUDIT_SOURCES } from '@/lib/filters/fields/platform-audit'

const ctx = (over: Partial<ExportRunContext> = {}) =>
  ({ admin: { adminId: 'a1', role: 'administrator', scopes: [] }, options: {}, format: 'csv', scope: 'filtered', query: new URLSearchParams('source=wallet'), ids: null, range: {}, filters: { source: Object.keys(PLATFORM_AUDIT_SOURCES) }, cap: 100, rows: null, ...over }) as unknown as ExportRunContext

beforeEach(() => {
  access.assertAuditAccess.mockReset().mockResolvedValue(undefined)
  run.cappedCount.mockClear()
})

describe('platform audit export', () => {
  it('is a controller export and keeps the full IP optional', () => {
    expect(PLATFORM_EXPORTS).toEqual([PLATFORM_AUDIT_EXPORT, OUTREACH_CONTACTS_EXPORT])
    const cols = Object.fromEntries(PLATFORM_AUDIT_EXPORT.columns.map(c => [c.key, c]))
    expect(cols.date).toMatchObject({ type: 'datetime', id: true })
    expect(cols.ip.optional).toBe(true)
    expect(cols.actor_email.optional).toBe(true)
    expect(cols.ip_masked.optional).toBeFalsy()
    expect(PLATFORM_AUDIT_EXPORT.filters).toEqual([expect.objectContaining({ key: 'source', label: 'Sources', kind: 'multi' })])
  })

  it('counts after the access check', async () => {
    await expect(PLATFORM_AUDIT_EXPORT.count!(ctx())).resolves.toBe(12)
    expect(access.assertAuditAccess).toHaveBeenCalledTimes(1)
    expect(run.cappedCount).toHaveBeenCalledTimes(1)
  })

  it('refuses with a 403 off the controller, before reading anything', async () => {
    access.assertAuditAccess.mockRejectedValue(new access.AuditAccessError('host'))
    const err = await PLATFORM_AUDIT_EXPORT.count!(ctx()).catch(e => e)
    expect(err).toBeInstanceOf(ExportError)
    expect(err.status).toBe(403)
    await expect(PLATFORM_AUDIT_EXPORT.sections(ctx())).rejects.toBeInstanceOf(ExportError)
    expect(run.cappedCount).not.toHaveBeenCalled()
  })

  it('passes other errors through', async () => {
    access.assertAuditAccess.mockRejectedValue(new Error('db down'))
    await expect(PLATFORM_AUDIT_EXPORT.sections(ctx())).rejects.toThrow('db down')
  })

  it('returns one lazily read section once allowed', async () => {
    const sections = await PLATFORM_AUDIT_EXPORT.sections(ctx())
    expect(sections).toHaveLength(1)
    expect(sections[0].key).toBe('platform.audit')
    expect(run.withTimeout).not.toHaveBeenCalled()
  })
})
