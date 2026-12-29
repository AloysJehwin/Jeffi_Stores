import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }) }))

import { mergeAttribution, parseAttribution } from '@controller/lib/attribution/capture'
import { ensureOwnerCode, newReferralCode } from '@controller/lib/referrals/code'
import { MAX_REWARDED_PER_MONTH, referralRewards } from '@controller/lib/referrals/config'
import { maskEmail, maskName } from '@controller/lib/referrals/queries'
import { recordReferral, resolveReferrer } from '@controller/lib/referrals/resolve'
import { monthStartIST, referralRef, rewardPendingForReferrer, rewardReferral, rewardReferralsForTenant, type CreditWallet } from '@controller/lib/referrals/reward'

const NOW = new Date('2026-12-17T10:00:00Z')

describe('ref in the attribution cookie', () => {
  it('parses a valid ref and drops one with other characters or over 64', () => {
    expect(parseAttribution({ ref: 'acme-shop_1' })?.ref).toBe('acme-shop_1')
    expect(parseAttribution({ ref: 'a b' })).toBeNull()
    expect(parseAttribution({ ref: 'x'.repeat(65) })).toBeNull()
    expect(parseAttribution({ ref: 'acme', utm_source: 'jeffi_store' })?.utm.utm_source).toBe('jeffi_store')
  })

  it('keeps an earlier ref when a later landing has none, and takes a new one', () => {
    const first = parseAttribution({ ref: 'acme' })!
    const later = parseAttribution({ utm_source: 'google' })!
    expect(mergeAttribution(first, later).ref).toBe('acme')
    expect(mergeAttribution(first, parseAttribution({ ref: 'beta' })!).ref).toBe('beta')
    const click = parseAttribution({ gclid: 'g1' })!
    const merged = mergeAttribution(click, parseAttribution({ ref: 'acme' })!)
    expect(merged.gclid).toBe('g1')
    expect(merged.ref).toBe('acme')
  })
})

describe('referralRewards', () => {
  it('defaults to 200 each and reads the env', () => {
    expect(referralRewards({})).toEqual({ referrerInr: 200, refereeInr: 200 })
    expect(referralRewards({ REFERRAL_REWARD_REFERRER_INR: '350', REFERRAL_REWARD_REFEREE_INR: '0' })).toEqual({ referrerInr: 350, refereeInr: 0 })
    expect(referralRewards({ REFERRAL_REWARD_REFERRER_INR: 'abc', REFERRAL_REWARD_REFEREE_INR: '-5' })).toEqual({ referrerInr: 200, refereeInr: 200 })
  })
})

describe('masking', () => {
  it('shows a first name and initial, or a masked email, never the whole address', () => {
    expect(maskName('Asha Verma')).toBe('Asha V.')
    expect(maskName('Asha')).toBe('A***')
    expect(maskName(null, 'asha.verma@acme.in')).toBe('a***@a***.in')
    expect(maskEmail('asha.verma@acme.in')).not.toContain('verma')
    expect(maskEmail(null)).toBe('***')
  })
})

describe('owner codes', () => {
  it('are short and readable', () => {
    expect(newReferralCode()).toMatch(/^r[a-hjkmnp-z2-9]{7}$/)
  })

  it('are created once and retried when the code is taken', async () => {
    const taken = Object.assign(new Error('dup'), { code: '23505' })
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // none yet
      .mockRejectedValueOnce(taken)
      .mockResolvedValueOnce({ rows: [{ code: 'rabc2345' }] })
    expect(await ensureOwnerCode('o-1', { query })).toBe('rabc2345')
    const has = vi.fn().mockResolvedValue({ rows: [{ code: 'rold' }] })
    expect(await ensureOwnerCode('o-1', { query: has })).toBe('rold')
    expect(has).toHaveBeenCalledTimes(1)
  })
})

describe('resolveReferrer', () => {
  const pool = (hit?: { src: string; owner_id: string }) => ({ query: vi.fn().mockResolvedValue({ rows: hit ? [hit] : [] }) })

  it('maps an owner code, a store slug and a Showcase slug to their owner', async () => {
    expect(await resolveReferrer('Racme234', 'new', pool({ src: 'code', owner_id: 'o-1' }))).toEqual({ referrerOwnerId: 'o-1', source: 'code' })
    expect(await resolveReferrer('acme', 'new', pool({ src: 'store', owner_id: 'o-2' }))).toEqual({ referrerOwnerId: 'o-2', source: 'store' })
    expect(await resolveReferrer('acme', 'new', pool({ src: 'showcase', owner_id: 'o-3' }))).toEqual({ referrerOwnerId: 'o-3', source: 'showcase' })
  })

  it('maps flagship and anything unknown to nobody, without a lookup for flagship', async () => {
    const p = pool()
    expect(await resolveReferrer('flagship', 'new', p)).toEqual({ referrerOwnerId: null, source: 'flagship' })
    expect(p.query).not.toHaveBeenCalled()
    expect(await resolveReferrer('nobody', 'new', p)).toEqual({ referrerOwnerId: null, source: 'flagship' })
    expect(p.query.mock.calls[0][1]).toEqual(['nobody'])
  })

  it('never lets an owner refer themselves', async () => {
    expect(await resolveReferrer('acme', 'o-1', pool({ src: 'store', owner_id: 'o-1' }))).toEqual({ referrerOwnerId: null, source: 'store' })
  })

  it('records a row once: pending with a referrer, void without', async () => {
    const q = vi.fn().mockResolvedValueOnce({ rows: [{ src: 'code', owner_id: 'o-1' }] }).mockResolvedValueOnce({ rowCount: 1, rows: [] })
    expect(await recordReferral('new', 'racme234', { query: q })).toBe(true)
    expect(q.mock.calls[1][0]).toMatch(/ON CONFLICT \(referred_owner_id\) DO NOTHING/)
    expect(q.mock.calls[1][1]).toEqual(['new', 'o-1', 'racme234', 'code', 'pending', null])
    const none = vi.fn().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rowCount: 0, rows: [] })
    expect(await recordReferral('new', 'flagship', { query: none })).toBe(false)
    expect(none.mock.calls.at(-1)?.[1]).toEqual(['new', null, 'flagship', 'flagship', 'void', 'no_referrer'])
  })
})

/** A fake control plane: one referral row, tenants by owner, a count of rewarded rows, and a wallet that keeps refs. */
function world(opts: { status?: string; referrer?: string | null; referrerTenant?: string | null; refereeTenant?: string | null; earned?: number; partner?: boolean } = {}) {
  const row = { referrer_owner_id: opts.referrer === undefined ? 'ref-owner' : opts.referrer, status: opts.status ?? 'pending' }
  const updates: { sql: string; params: any[] }[] = []
  const query = vi.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('SELECT referrer_owner_id, status FROM owner_referrals')) return { rows: [row] }
    if (sql.includes('FROM partners WHERE owner_id')) return { rows: opts.partner && params[0] === 'ref-owner' ? [{ '?column?': 1 }] : [] }
    if (sql.includes("status = 'rewarded' AND rewarded_at >=")) return { rows: [{ n: String(opts.earned ?? 0) }] }
    if (sql.includes('FROM owner_tenants ot JOIN tenants t')) {
      const t = params[0] === 'ref-owner' ? opts.referrerTenant : opts.refereeTenant
      return { rows: t === null ? [] : [{ id: t ?? (params[0] === 'ref-owner' ? 't-ref' : 't-new') }] }
    }
    if (sql.startsWith('UPDATE owner_referrals')) {
      updates.push({ sql, params })
      if (sql.includes("status = 'rewarded'")) row.status = 'rewarded'
      return { rows: [], rowCount: 1 }
    }
    return { rows: [] }
  })
  const wallet = new Map<string, { tenantId: string; amountInr: number }>()
  const credit = vi.fn(async (o: Parameters<CreditWallet>[0]): ReturnType<CreditWallet> => {
    if (wallet.has(o.externalRef)) return { ok: true, credited: false }
    wallet.set(o.externalRef, { tenantId: o.tenantId, amountInr: o.amountInr })
    return { ok: true, credited: true }
  })
  return { pool: { query }, query, credit, wallet, updates, row }
}
const rewards = { referrerInr: 200, refereeInr: 150 }

describe('rewardReferral', () => {
  it('credits both wallets once and marks the row rewarded, even when run again', async () => {
    const w = world()
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards, chargedTenantId: 't-paid' })).toBe('rewarded')
    expect(w.wallet.get(referralRef('new', 'referrer'))).toEqual({ tenantId: 't-ref', amountInr: 200 })
    expect(w.wallet.get(referralRef('new', 'referee'))).toEqual({ tenantId: 't-paid', amountInr: 150 })
    expect(w.updates.at(-1)!.params).toEqual(['new', 200, 150, NOW.toISOString()])
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards })).toBe('skipped')
    expect(w.wallet.size).toBe(2)
  })

  it('completes a half-finished reward without paying the first side twice', async () => {
    const w = world()
    await w.credit({ tenantId: 't-ref', amountInr: 200, category: 'goodwill_credit', externalRef: referralRef('new', 'referrer'), note: 'n' })
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards })).toBe('rewarded')
    expect(w.wallet.size).toBe(2)
  })

  it('voids a row with no referrer or a self-referral, and pays nothing', async () => {
    const w = world({ referrer: null })
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards })).toBe('void')
    const self = world({ referrer: 'new' })
    expect(await rewardReferral('new', { pool: self.pool, credit: self.credit, now: NOW, rewards })).toBe('void')
    expect(w.credit).not.toHaveBeenCalled()
    expect(self.credit).not.toHaveBeenCalled()
  })

  it('keeps it pending, with a note, when the referrer has no active store', async () => {
    const w = world({ referrerTenant: null })
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards })).toBe('pending')
    expect(w.updates.at(-1)!.params).toEqual(['new', 'referrer_no_tenant'])
    expect(w.credit).not.toHaveBeenCalled()
  })

  it('stops at the monthly cap and notes it', async () => {
    const w = world({ earned: MAX_REWARDED_PER_MONTH })
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards })).toBe('pending')
    expect(w.updates.at(-1)!.params).toEqual(['new', 'monthly_cap'])
    const under = world({ earned: MAX_REWARDED_PER_MONTH - 1 })
    expect(await rewardReferral('new', { pool: under.pool, credit: under.credit, now: NOW, rewards })).toBe('rewarded')
  })

  it('holds the row when the wallet refuses, and skips a side set to 0', async () => {
    const w = world()
    const refuse = vi.fn().mockResolvedValue({ ok: false, error: 'locked' })
    expect(await rewardReferral('new', { pool: w.pool, credit: refuse, now: NOW, rewards })).toBe('pending')
    expect(w.updates.at(-1)!.params).toEqual(['new', 'credit_failed'])
    const zero = world()
    await rewardReferral('new', { pool: zero.pool, credit: zero.credit, now: NOW, rewards: { referrerInr: 200, refereeInr: 0 } })
    expect([...zero.wallet.keys()]).toEqual([referralRef('new', 'referrer')])
  })
})

describe('a referrer who is an active partner', () => {
  it('gets no wallet credit (the commission replaces it), the new merchant still does, and the cap and a missing store do not hold it', async () => {
    const w = world({ partner: true, earned: MAX_REWARDED_PER_MONTH, referrerTenant: null })
    expect(await rewardReferral('new', { pool: w.pool, credit: w.credit, now: NOW, rewards, chargedTenantId: 't-paid' })).toBe('rewarded')
    expect([...w.wallet.keys()]).toEqual([referralRef('new', 'referee')])
    expect(w.wallet.get(referralRef('new', 'referee'))).toEqual({ tenantId: 't-paid', amountInr: 150 })
    expect(w.updates.at(-1)!.params).toEqual(['new', 0, 150, NOW.toISOString()])
  })

  it('is treated as a normal referrer when the partner tables are not there yet', async () => {
    const w = world()
    const query = vi.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM partners')) throw new Error('relation "partners" does not exist')
      return w.query(sql, params)
    })
    expect(await rewardReferral('new', { pool: { query }, credit: w.credit, now: NOW, rewards })).toBe('rewarded')
    expect(w.wallet.has(referralRef('new', 'referrer'))).toBe(true)
  })
})

describe('monthStartIST', () => {
  it('is midnight IST on the 1st', () => {
    expect(monthStartIST(NOW).toISOString()).toBe('2026-11-30T18:30:00.000Z')
    expect(monthStartIST(new Date('2026-12-31T20:00:00Z')).toISOString()).toBe('2026-12-31T18:30:00.000Z')
  })
})

describe('the triggers', () => {
  it('a charge of the workspace rewards each owner with a pending referral, and a zero charge nothing', async () => {
    const w = world()
    const query = vi.fn(async (sql: string, params: any[] = []) => (sql.includes('JOIN owner_referrals r') ? { rows: [{ referred_owner_id: 'new' }] } : w.query(sql, params)))
    expect(await rewardReferralsForTenant('t-paid', 0, { pool: { query }, credit: w.credit })).toBe(0)
    expect(query).not.toHaveBeenCalled()
    expect(await rewardReferralsForTenant('t-paid', 499, { pool: { query }, credit: w.credit, now: NOW, rewards })).toBe(1)
    expect(w.wallet.get(referralRef('new', 'referee'))?.tenantId).toBe('t-paid')
    // Each side is capped at half the charge: a ₹200 charge pays at most ₹100 a side.
    const small = world()
    const q2 = vi.fn(async (sql: string, params: any[] = []) => (sql.includes('JOIN owner_referrals r') ? { rows: [{ referred_owner_id: 'new' }] } : small.query(sql, params)))
    await rewardReferralsForTenant('t-paid', 200, { pool: { query: q2 }, credit: small.credit, now: NOW, rewards })
    expect(small.wallet.get(referralRef('new', 'referrer'))?.amountInr).toBe(100)
    expect(small.wallet.get(referralRef('new', 'referee'))?.amountInr).toBe(100)
  })

  it("a referrer's sign-in retries only the referrals whose owner has paid", async () => {
    const w = world()
    const query = vi.fn(async (sql: string, params: any[] = []) =>
      sql.includes('WHERE r.referrer_owner_id = $1') ? { rows: [{ referred_owner_id: 'paid', paid_tenant_id: 't-p', net_paise: 50000 }, { referred_owner_id: 'unpaid', paid_tenant_id: null }] } : w.query(sql, params)
    )
    expect(await rewardPendingForReferrer('ref-owner', { pool: { query }, credit: w.credit, now: NOW, rewards })).toBe(1)
    expect(w.wallet.has(referralRef('paid', 'referrer'))).toBe(true)
    expect(w.wallet.has(referralRef('unpaid', 'referrer'))).toBe(false)
  })

  it('a retry counts a charge abroad in rupees at its stored rate, not its cents as paise', async () => {
    // $46.98 at ₹84 = ₹3,946.32: neither side is capped (as paise it would have been ₹46.98, ₹23 a side).
    const w = world()
    const query = vi.fn(async (sql: string, params: any[] = []) =>
      sql.includes('WHERE r.referrer_owner_id = $1') ? { rows: [{ referred_owner_id: 'paid', paid_tenant_id: 't-p', net_paise: 4698, currency: 'USD', inr_rate: '84.000000' }] } : w.query(sql, params)
    )
    expect(await rewardPendingForReferrer('ref-owner', { pool: { query }, credit: w.credit, now: NOW, rewards })).toBe(1)
    expect(w.wallet.get(referralRef('paid', 'referrer'))?.amountInr).toBe(200)
    expect(w.wallet.get(referralRef('paid', 'referee'))?.amountInr).toBe(150)
  })
})
