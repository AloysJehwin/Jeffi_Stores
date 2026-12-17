import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }) }))

import { approveApplication, recordPayout, rejectApplication } from '@controller/lib/partners/admin'
import { ApplicationBody, applicationRateLimited, resetApplicationLimit, saveApplication } from '@controller/lib/partners/apply'

const APP = { id: 'a1', name: 'Asha', email: 'asha@firm.in', partner_type: 'ca', status: 'pending' }

describe('approveApplication', () => {
  it('creates the partner with the terms in force, marks the application and mails the applicant', async () => {
    const calls: { sql: string; params: any[] }[] = []
    const query = vi.fn(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params })
      if (sql.startsWith('SELECT * FROM partner_applications')) return { rows: [APP] }
      if (sql.startsWith('INSERT INTO partners')) return { rows: [{ id: 'p1' }] }
      return { rows: [] }
    })
    const mail = vi.fn().mockResolvedValue(undefined)
    const r = await approveApplication('a1', 'staff@jeffi.in', { pool: { query }, terms: { pct: 8, months: 6 }, mail })
    expect(r).toEqual({ ok: true, partnerId: 'p1', emailed: true })
    expect(calls.find(c => c.sql.startsWith('INSERT INTO partners'))!.params).toEqual(['asha@firm.in', 'a1', 'ca', 8, 6, 'staff@jeffi.in'])
    expect(calls.find(c => c.sql.startsWith('INSERT INTO partners'))!.sql).toContain('FROM owners WHERE lower(email)')
    expect(mail).toHaveBeenCalledWith({ email: 'asha@firm.in', name: 'Asha' }, { commissionPct: 8, commissionMonths: 6 })
  })

  it('still approves when the email fails, and does nothing twice', async () => {
    const make = (partners: any[], status = 'pending') => vi.fn(async (sql: string) => (sql.startsWith('SELECT * FROM partner_applications') ? { rows: [{ ...APP, status }] } : sql.startsWith('SELECT id FROM partners') ? { rows: partners } : sql.startsWith('INSERT INTO partners') ? { rows: [{ id: 'p1' }] } : { rows: [] }))
    const failing = vi.fn().mockRejectedValue(new Error('smtp'))
    expect(await approveApplication('a1', 's', { pool: { query: make([]) }, mail: failing })).toEqual({ ok: true, partnerId: 'p1', emailed: false })
    const again = vi.fn()
    expect(await approveApplication('a1', 's', { pool: { query: make([{ id: 'p1' }], 'approved') }, mail: again })).toEqual({ ok: true, partnerId: 'p1', already: true })
    expect(again).not.toHaveBeenCalled()
    expect(await approveApplication('zz', 's', { pool: { query: vi.fn(async () => ({ rows: [] })) } })).toMatchObject({ ok: false, status: 404 })
  })
})

describe('rejectApplication', () => {
  it('rejects an open application and not an approved one', async () => {
    expect(await rejectApplication('a1', 's', { query: vi.fn(async () => ({ rows: [{ id: 'a1' }] })) })).toEqual({ ok: true })
    expect(await rejectApplication('a1', 's', { query: vi.fn(async () => ({ rows: [] })) })).toMatchObject({ ok: false, status: 404 })
  })
})

describe('recordPayout', () => {
  const accrued = [{ id: 'c1', commission_paise: 3000 }, { id: 'c2', commission_paise: 2000 }, { id: 'c3', commission_paise: 4000 }]
  function pool() {
    const log: string[] = []
    const updates: any[][] = []
    const query = vi.fn(async (sql: string, params: any[] = []) => {
      log.push(sql.split(' ')[0])
      if (sql.includes('FROM partners WHERE id')) return { rows: [{ id: 'p1' }] }
      if (sql.includes("status = 'accrued' ORDER BY")) return { rows: accrued }
      if (sql.startsWith('INSERT INTO partner_payouts')) return { rows: [{ id: 'po1' }] }
      if (sql.startsWith('UPDATE partner_commissions')) updates.push(params)
      return { rows: [] }
    })
    const release = vi.fn()
    return { p: { query, connect: async () => ({ query, release }) }, log, updates, release }
  }
  const base = { partnerId: 'p1', reference: 'UTR1', note: null, paidBy: 's' }

  it('marks the oldest accrued commissions paid up to the amount, in a transaction', async () => {
    const w = pool()
    expect(await recordPayout({ ...base, amountPaise: 5500 }, w.p)).toEqual({ ok: true, payoutId: 'po1', settled: 2, coveredPaise: 5000, unallocatedPaise: 500 })
    expect(w.updates).toEqual([[['c1', 'c2'], 'po1']])
    expect(w.log[0]).toBe('BEGIN')
    expect(w.log.at(-1)).toBe('COMMIT')
    expect(w.release).toHaveBeenCalled()
  })

  it('refuses more than is outstanding and an unknown partner, writing nothing', async () => {
    const w = pool()
    expect(await recordPayout({ ...base, amountPaise: 9001 }, w.p)).toMatchObject({ ok: false, status: 400 })
    expect(w.log).toContain('ROLLBACK')
    expect(w.log).not.toContain('INSERT')
    const none = { query: vi.fn(async () => ({ rows: [] })) }
    expect(await recordPayout({ ...base, amountPaise: 100 }, none)).toMatchObject({ ok: false, status: 404 })
  })
})

describe('applications', () => {
  const ok = { name: ' Asha ', email: ' Asha@Firm.IN ', phone: '+91 98765-43210', firm: 'Firm', partnerType: 'ca', city: 'Raipur', state: 'CG', clientCount: '40', website: '', message: '' }

  it('trims and normalises, and rejects a bad email, phone or type', () => {
    const r = ApplicationBody.parse(ok)
    expect(r).toMatchObject({ name: 'Asha', email: 'asha@firm.in', phone: '+919876543210', clientCount: 40, website: null, message: null })
    expect(ApplicationBody.safeParse({ ...ok, email: 'nope' }).success).toBe(false)
    expect(ApplicationBody.safeParse({ ...ok, phone: '123' }).success).toBe(false)
    expect(ApplicationBody.safeParse({ ...ok, partnerType: 'x' }).success).toBe(false)
    expect(ApplicationBody.safeParse({ ...ok, name: '   ' }).success).toBe(false)
    expect(ApplicationBody.safeParse({ ...ok, website: 'not a url' }).success).toBe(false)
    expect(ApplicationBody.safeParse({ ...ok, website: 'instagram.com/asha' }).success).toBe(true)
  })

  it('keeps one open application per email: the insert updates on conflict', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] })
    await saveApplication(ApplicationBody.parse(ok), { query })
    expect(query.mock.calls[0][0]).toContain("ON CONFLICT (email) WHERE status = 'pending' DO UPDATE")
    expect(query.mock.calls[0][1]).toEqual(['Asha', 'asha@firm.in', '+919876543210', 'Firm', 'ca', 'Raipur', 'CG', 40, null, null])
  })

  it('limits an address to 5 an hour', () => {
    resetApplicationLimit()
    const now = Date.now()
    for (let i = 0; i < 5; i++) expect(applicationRateLimited('1.1.1.1', now)).toBe(false)
    expect(applicationRateLimited('1.1.1.1', now)).toBe(true)
    expect(applicationRateLimited('2.2.2.2', now)).toBe(false)
    expect(applicationRateLimited('1.1.1.1', now + 3_600_001)).toBe(false)
  })
})
