import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))

import { earlierFailure, failedOutput, failureBeforePark, heardFailure, isOurFailure, lastSent, seenFailures, seenPart } from '@controller/lib/outreach/workflows/nodes/undelivered'

const STARTED = '2026-12-29T05:00:00.000Z'
const failure = (o: Record<string, unknown> = {}) => ({ contactId: 'c1', messageId: 'om-1', channel: 'whatsapp', reason: 'blocked us', reasonKey: 'blocked', runId: 'r1', sentAt: '2026-12-29T05:30:00.000Z', ...o })
const ctx = (nodes: Record<string, unknown> = {}, o: { dry?: boolean; started?: string } = {}) =>
  ({ dry: o.dry, contact: { id: 'c1' }, run: { id: 'r1', started_at: o.started ?? STARTED, context: { nodes } } }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('whose failed message it is', () => {
  it('the step’s own message ids count from any run; an SMS does not end a WhatsApp wait', () => {
    expect(isOurFailure(failure({ runId: 'r9' }), { runId: 'r1', ids: ['om-1'] }, [])).toBe(true)
    expect(isOurFailure(failure({ channel: 'sms' }), { runId: 'r1', ids: ['om-1'], whatsappOnly: true }, [])).toBe(false)
    expect(isOurFailure(failure({ messageId: '' }), { runId: 'r1', ids: [''] }, [])).toBe(false)
  })

  it('a send whose id is not known: a message of the run, or of no run, written within two minutes of it', () => {
    const s = { runId: 'r1', sentAt: ['2026-12-29T05:30:00.000Z'], unattributed: true }
    expect(isOurFailure(failure({ sentAt: '2026-12-29T05:29:59.500Z' }), s, [])).toBe(true)
    expect(isOurFailure(failure({ sentAt: '2026-12-29T05:32:00.000Z' }), s, [])).toBe(true)
    expect(isOurFailure(failure({ sentAt: '2026-12-29T05:32:01.000Z' }), s, [])).toBe(false)
    expect(isOurFailure(failure({ runId: null }), s, [])).toBe(true)
    expect(isOurFailure(failure({ runId: null }), { ...s, unattributed: false }, [])).toBe(false)
    expect(isOurFailure(failure({ runId: 'r2' }), s, [])).toBe(false)
  })

  it('a run-wide wait takes any message of the run since it began, and each only once', () => {
    const s = { runId: 'r1', from: STARTED, unattributed: true }
    expect(isOurFailure(failure(), s, [])).toBe(true)
    expect(isOurFailure(failure({ sentAt: '2026-12-29T04:59:59.500Z' }), s, [])).toBe(true)
    expect(isOurFailure(failure({ sentAt: '2026-12-29T04:00:00.000Z' }), s, [])).toBe(false)
    expect(isOurFailure(failure(), { ...s, from: null }, [])).toBe(true)
    expect(isOurFailure(failure(), s, ['om-1'])).toBe(false)
    expect(isOurFailure(failure(), { runId: 'r1' }, [])).toBe(false)
  })
})

describe('what a wait keeps and passes on', () => {
  it('collects the failures any step of the run acted on', () => {
    expect(seenFailures({ a: { failedMessageId: 'om-1' }, b: { failedSeen: ['om-1', 'om-2', 3] }, c: null, d: 'text' })).toEqual(['om-1', 'om-2'])
    expect(seenFailures(undefined)).toEqual([])
    expect(seenPart([])).toEqual({})
    expect(seenPart(['om-1'])).toEqual({ failedSeen: ['om-1'] })
  })

  it('a failure exit carries the reason in words as its error, and the message it was about', () => {
    expect(failedOutput(failure({ providerError: 'Error 30004', template: 'showcase_preview', undelivered: true }), ['om-0'])).toEqual({
      error: 'blocked us',
      reasonKey: 'blocked',
      failedMessageId: 'om-1',
      failedSeen: ['om-0', 'om-1'],
      channel: 'whatsapp',
      template: 'showcase_preview',
      providerError: 'Error 30004',
      undelivered: true,
    })
    expect(failedOutput({ messageId: 'om-2' }, [])).toMatchObject({ error: 'not delivered', reasonKey: 'not_delivered', channel: null, template: null, providerError: null })
  })
})

describe('a failure from before the wait', () => {
  it("reads the contact's failures since the run began and takes the oldest of ours", async () => {
    h.query.mockResolvedValueOnce({ rows: [{ data: failure({ messageId: 'om-3' }) }, { data: failure({ messageId: 'om-2', runId: 'r2' }) }, { data: failure({ messageId: 'om-1' }) }, { data: null }] })
    expect(await earlierFailure(ctx(), { runId: 'r1', from: STARTED, unattributed: true }, [])).toMatchObject({ messageId: 'om-1' })
    const [sql, params] = h.query.mock.calls[0]
    expect(sql).toContain("kind = 'message.failed'")
    expect(params).toEqual(['c1', new Date('2026-12-29T04:59:59.000Z')])
  })

  it('finds nothing on a fault, or when none is ours', async () => {
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await earlierFailure(ctx(), { runId: 'r1', ids: ['om-1'] }, [])).toBeNull()
    h.query.mockResolvedValueOnce({ rows: [{ data: failure({ messageId: 'om-9' }) }] })
    expect(await earlierFailure(ctx(), { runId: 'r1', ids: ['om-1'] }, [])).toBeNull()
    expect(h.query.mock.calls[1][1]).toEqual(['c1', new Date(0)])
  })

  it('at park: the failure found and what to keep; a dry run looks for none', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ data: failure() }] })
    expect(await failureBeforePark(ctx({ before: { failedSeen: ['om-0'] } }))).toEqual({ early: { ...failure(), failedMessageId: 'om-1', failedSeen: ['om-0', 'om-1'] }, keep: { failedSeen: ['om-0'] } })
    expect(await failureBeforePark(ctx({}, { dry: true }))).toEqual({ early: null, keep: {} })
    expect(h.query).toHaveBeenCalledTimes(1)
  })

  it('a woken run-wide wait gets ours with what it keeps, or nothing', () => {
    expect(heardFailure(ctx(), failure())).toEqual({ ...failure(), failedMessageId: 'om-1', failedSeen: ['om-1'] })
    expect(heardFailure(ctx({ w: { failedMessageId: 'om-1' } }), failure())).toBeNull()
    expect(heardFailure(ctx({}, { started: '2026-12-29T05:45:00.000Z' }), failure())).toBeNull()
  })

  it('a reply-wait is about the newest WhatsApp to them from this run, or from none, since the run began', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'om-7' }] })
    expect(await lastSent(ctx())).toBe('om-7')
    expect(h.query.mock.calls[0][1]).toEqual(['c1', 'r1', STARTED])
    expect(h.query.mock.calls[0][0]).toContain("NOT LIKE 'sms:%'")
    expect(await lastSent(ctx())).toBeNull()
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await lastSent(ctx())).toBeNull()
  })
})
