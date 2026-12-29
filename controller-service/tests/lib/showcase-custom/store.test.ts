import { describe, it, expect, vi, beforeEach } from 'vitest'

// The SQL of a custom design's row: each change of stage a compare-and-set on the stages it may leave and on who holds
// the lease, so two clicks or two workers never both get through.

const rec = vi.hoisted(() => {
  const calls: { text: string; params: any[] }[] = []
  const answer = { fail: null as null | { code: string }, rows: [] as any[] }
  const query = vi.fn(async (text: string, params: any[] = []) => {
    calls.push({ text: text.replace(/\s+/g, ' ').trim(), params })
    if (answer.fail && text.startsWith('INSERT')) throw answer.fail
    return { rows: answer.rows, rowCount: answer.rows.length }
  })
  return { calls, answer, pool: { query, connect: async () => ({ query, release: () => {} }) } }
})

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => rec.pool }))

import { insertCustom, markRefunded, move, stalledCustoms, statusOf, takenCustoms, unrefundedCustoms } from '@controller/lib/showcase-custom/store'
import { emptyWishes } from '@controller/lib/showcase-custom/wishes'

const ID = 'c0000000-0000-4000-8000-000000000001'
const WORKER = 'f0000000-0000-4000-8000-000000000009'
const last = () => rec.calls.at(-1)!

beforeEach(() => {
  rec.calls.length = 0
  rec.answer.fail = null
  rec.answer.rows = []
})

describe('custom design rows', () => {
  it('moves only from the stages named, by the worker holding the lease', async () => {
    expect(await move(ID, { from: ['building'], to: 'checking', by: WORKER, attempts: 'first' })).toBeNull()
    const { text, params } = last()
    expect(text).toMatch(/^UPDATE showcase_site_revisions SET .*stage = \$2.*status = \$3.*attempts = 1 WHERE id = \$1 AND kind = 'custom' AND stage = ANY\(\$4::text\[\]\) AND worker_id = \$5::uuid RETURNING/)
    expect(params).toEqual([ID, 'checking', 'building', ['building'], WORKER])
  })

  it('lets an owner\'s click or a resume through only when no live worker holds it', async () => {
    await move(ID, { from: ['wishes'], to: 'openings', by: 'free', worker: WORKER, attempts: 'next', set: { chargeRef: 'showcase-custom:x:1', custom: { tries: 1 } } })
    const { text, params } = last()
    expect(text).toContain('NOT (worker_at IS NOT NULL AND worker_at > now() - make_interval(secs => 600))')
    expect(text).toContain('worker_id = $4::uuid, worker_at = now()')
    expect(text).toContain("custom = coalesce(custom, '{}'::jsonb) ||")
    expect(params).toContain('showcase-custom:x:1')
  })

  it('keeps the status when told to, as a taken design does while it changes', async () => {
    await move(ID, { from: ['taken'], to: 'changing', by: 'free', status: null })
    expect(last().text).not.toMatch(/status = \$/)
    await move(ID, { from: ['changing'], to: 'taken', by: WORKER, worker: null })
    expect(last().params).toContain('published')
    expect(last().text).toContain('decided_at = now()')
    expect(last().text).toContain('worker_id = NULL, worker_at = NULL')
  })

  it('starts a design asking for wishes, setting aside only an open redesign, and none while one is open', async () => {
    rec.answer.rows = [{ id: ID }]
    expect(await insertCustom({ siteId: 'site-1', ownerId: 'owner-1', tenantId: null, wishes: emptyWishes() })).toBe(ID)
    const texts = rec.calls.map(c => c.text)
    expect(texts[0]).toBe('BEGIN')
    expect(texts[1]).toMatch(/SET status = 'discarded'.* AND kind = 'redesign'$/)
    expect(texts[2]).toContain("VALUES ($1, 'custom', 'wishes', 'building'")
    expect(texts[3]).toBe('COMMIT')

    rec.answer.fail = { code: '23505' }
    expect(await insertCustom({ siteId: 'site-1', ownerId: 'owner-1', tenantId: null, wishes: emptyWishes() })).toBeNull()
    expect(last().text).toBe('ROLLBACK')
  })

  it('marks a payment given back once, and the stages\' revision status', async () => {
    expect(await markRefunded(ID)).toBe(false)
    expect(last().text).toContain('refunded_at IS NULL AND charged_amount > 0')
    expect(['wishes', 'openings', 'choose', 'building', 'checking', 'changing', 'ready', 'taken', 'failed', 'dropped'].map(s => statusOf(s as never))).toEqual([
      'building', 'building', 'building', 'building', 'building', 'building', 'ready', 'published', 'discarded', 'discarded',
    ])
  })

  it('keeps what was paid with its currency, and finds the designs taken over for good', async () => {
    await move(ID, { from: ['openings'], to: 'choose', by: WORKER, set: { charged: { amount: 380, currency: 'JPY' } } })
    expect(last().text).toMatch(/charged_amount = \$\d+, charged_currency = \$\d+/)
    expect(last().params).toEqual(expect.arrayContaining([380, 'JPY']))
    rec.answer.rows = [{ id: ID, site_id: 'site-1', stage: 'taken', charged_amount: '2.49', charged_currency: 'USD', created_at: '2026-12-29T10:00:00Z', updated_at: '2026-12-29T10:00:00Z' }]
    const [d] = await takenCustoms('site-1')
    expect(d.charged).toEqual({ amount: 2.49, currency: 'USD' })
    expect(last().text).toContain("stage = 'taken' OR (stage = 'changing' AND custom->'changes'->>'from' = 'taken')")
    rec.answer.rows = [{ ...rec.answer.rows[0], charged_amount: '0', charged_currency: null }]
    expect((await takenCustoms('site-1'))[0].charged).toBeNull()
  })

  it('finds for the sweep the background stages no live worker holds and the failed designs not yet paid back', async () => {
    await stalledCustoms()
    expect(last().text).toMatch(/kind = 'custom' AND stage IN \('openings', 'building', 'checking', 'changing'\) AND NOT \(worker_at IS NOT NULL AND worker_at > now\(\) - make_interval\(secs => 600\)\) ORDER BY updated_at LIMIT \$1$/)
    expect(last().params).toEqual([10])
    await unrefundedCustoms()
    expect(last().text).toMatch(/kind = 'custom' AND stage = 'failed' AND charged_amount > 0 AND refunded_at IS NULL ORDER BY updated_at LIMIT \$1$/)
    expect(last().params).toEqual([20])
  })
})
