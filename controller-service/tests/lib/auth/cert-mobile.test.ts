import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ row: null as any, sql: '' }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string) => {
    h.sql = sql
    return h.row
  }),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn(), lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ platformBrandName: () => 'Jeffi' }))
vi.mock('@/lib/auth/admin-mobile', () => ({ activeAdminByEmail: vi.fn() }))
vi.mock('@/lib/region', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/region')>()), getStoreRegion: vi.fn() }))
vi.mock('@/lib/email/shared', () => ({ adminMailFrom: () => '"Jeffi" <noreply@example.com>', sendAuditedMail: vi.fn(async () => ({})) }))
vi.mock('@/lib/email/recipient', () => ({
  mailFor: vi.fn(async (ns: string) => ({ locale: 'en', t: await (await import('@jeffi/i18n/load')).getTranslator('en', ns), frame: { lang: 'en', replyHintText: '' } })),
}))
vi.mock('@/lib/i18n/store-formatters', async () => {
  const { createFormatters } = await import('@jeffi/i18n')
  return { regionFormatters: (locale: string, r: { currency: string; timeZone: string }) => createFormatters(locale, r) }
})

import { controllerCertRefusal, inCertStore, mailCertDownloaded } from '@controller/lib/auth/cert-mobile'
import { lookupTenantContextById } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { activeAdminByEmail } from '@/lib/auth/admin-mobile'
import { INDIA_REGION, getStoreRegion } from '@/lib/region'
import { sendAuditedMail } from '@/lib/email/shared'
import { mailFor } from '@/lib/email/recipient'
import { formatDate } from '@jeffi/i18n'

const NOT_ACTIVE = 'Your controller access is not active. Ask an administrator.'
const member = (p: any) => ({ status: 'active', invite_open: false, ended: false, ...p })

beforeEach(() => {
  h.row = null
})

describe('controllerCertRefusal', () => {
  it('lets members who can sign in download', async () => {
    h.row = member({ status: 'active' })
    expect(await controllerCertRefusal('A@b.co')).toBeNull()
    h.row = member({ status: 'onboarding' })
    expect(await controllerCertRefusal('a@b.co')).toBeNull()
    expect(h.sql).toContain('lower(email) = lower($1)')
  })

  it('lets an invited member with an open invitation download (the controller needs the certificate to accept it)', async () => {
    h.row = member({ status: 'invited', invite_open: true })
    expect(await controllerCertRefusal('a@b.co')).toBeNull()
  })

  it('asks for a new invitation once it has expired', async () => {
    h.row = member({ status: 'invited', invite_open: false })
    expect(await controllerCertRefusal('a@b.co')).toBe('Your controller invitation has expired. Ask an administrator to resend it.')
  })

  it('refuses suspended, removed, past-end-date and unknown members', async () => {
    for (const p of [{ status: 'suspended' }, { status: 'removed' }, { ended: true }, { status: 'invited', invite_open: true, ended: true }]) {
      h.row = member(p)
      expect(await controllerCertRefusal('a@b.co')).toBe(NOT_ACTIVE)
    }
    h.row = null
    expect(await controllerCertRefusal('nobody@b.co')).toBe(NOT_ACTIVE)
  })
})

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple' as const, fyStartMonth: 1, isIndia: false }

describe('the store a certificate belongs to', () => {
  beforeEach(() => {
    vi.mocked(lookupTenantContextById).mockResolvedValue({ tenantId: 't-1' } as any)
    vi.mocked(runWithTenantContext).mockImplementation(((_ctx: unknown, fn: () => unknown) => fn()) as any)
    vi.mocked(activeAdminByEmail).mockResolvedValue({ id: 'a-1', mobile: null, mobile_verified_at: null })
    vi.mocked(getStoreRegion).mockReset()
  })

  it('reads a German store\'s region inside the store and asks for no mobile there', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY)
    const seen = await inCertStore('t-1', 'Acme GmbH', 'a@b.co', async c => c)
    expect(seen).toMatchObject({ store: 't-1', storeName: 'Acme GmbH', region: { country: 'DE' }, asksMobile: false })
  })

  it('keeps the mobile step for an Indian store', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    expect(await inCertStore('t-1', 'Acme', 'a@b.co', async c => c.asksMobile)).toBe(true)
  })

  it('keeps it for the platform\'s own certificates, without reading a store', async () => {
    const seen = await inCertStore(null, null, 'a@b.co', async c => c)
    expect(seen).toMatchObject({ store: null, storeName: 'Jeffi', region: { country: 'IN' }, asksMobile: true })
    expect(getStoreRegion).not.toHaveBeenCalled()
  })
})

describe('mailCertDownloaded', () => {
  const at = new Date('2026-12-25T09:30:00Z')
  const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }

  beforeEach(() => {
    vi.mocked(lookupTenantContextById).mockResolvedValue({ tenantId: 't-1' } as any)
    vi.mocked(runWithTenantContext).mockImplementation(((_ctx: unknown, fn: () => unknown) => fn()) as any)
    vi.mocked(activeAdminByEmail).mockResolvedValue({ id: 'a-1', mobile: null, mobile_verified_at: null })
    vi.mocked(sendAuditedMail).mockClear()
  })

  it('tells the admin of a German store, with the time on the store\'s clock and no password', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY)
    await mailCertDownloaded('t-1', 'Acme GmbH', 'anna@acme.de', at)
    expect(mailFor).toHaveBeenCalledWith('controller.console.certportal.downloadMail', { kind: 'staff', email: 'anna@acme.de' })
    expect(sendAuditedMail).toHaveBeenCalledTimes(1)
    const sent = vi.mocked(sendAuditedMail).mock.calls[0][0] as any
    expect(sent).toMatchObject({ to: 'anna@acme.de', subject: 'Your admin certificate for Acme GmbH was downloaded', templateName: 'admin_cert_downloaded' })
    const berlin = formatDate(at, 'en', WHEN, 'Europe/Berlin', 'DE')
    expect(berlin).not.toBe(formatDate(at, 'en', WHEN, 'Asia/Kolkata'))
    expect(sent.text).toContain(berlin)
    expect(sent.html).toContain('Acme GmbH')
    expect(`${sent.text}${sent.html}`).not.toMatch(/password/i)
  })

  it('sends nothing for an Indian store or the platform', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    await mailCertDownloaded('t-1', 'Acme', 'a@b.co', at)
    await mailCertDownloaded(null, null, 'a@b.co', at)
    expect(sendAuditedMail).not.toHaveBeenCalled()
  })
})
