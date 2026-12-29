// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { bodyEventId, withWebhookInbox } from '@/lib/reliability/inbox'

const event = { provider: 'razorpay', eventId: 'evt_1', payload: '{}' }
const answers = { duplicate: () => ({ status: 200, from: 'duplicate' }), inFlight: () => ({ status: 503, from: 'in_flight' }) }
const ran = () => vi.fn(async () => ({ status: 200, from: 'handler' }))

/** `claimed`: the insert wins; else the row there has `status`. */
const db = (claimed: boolean, status = 'processed') =>
  vi.fn(async (sql: string, _params?: unknown[]) => ({
    rows: sql.includes('INSERT INTO webhook_inbox') ? (claimed ? [{ id: '1' }] : []) : sql.startsWith('SELECT status') ? [{ status }] : [],
  }))
const finishedAs = (q: ReturnType<typeof db>) => q.mock.calls.find(c => c[0].includes('UPDATE webhook_inbox'))?.[1]?.[2]

describe('withWebhookInbox', () => {
  afterEach(() => {
    delete process.env.WEBHOOK_INBOX
  })

  it('is off by default', async () => {
    const q = db(true)
    expect((await withWebhookInbox(q, event, ran(), answers)).from).toBe('handler')
    expect(q).not.toHaveBeenCalled()
  })

  it('runs a new event and marks it processed', async () => {
    process.env.WEBHOOK_INBOX = '1'
    const q = db(true)
    await withWebhookInbox(q, event, ran(), answers)
    expect(finishedAs(q)).toBe('processed')
  })

  it('does not run a processed or in-flight event again', async () => {
    process.env.WEBHOOK_INBOX = '1'
    const handle = ran()
    expect((await withWebhookInbox(db(false, 'processed'), event, handle, answers)).from).toBe('duplicate')
    expect((await withWebhookInbox(db(false, 'processing'), event, handle, answers)).from).toBe('in_flight')
    expect(handle).not.toHaveBeenCalled()
  })

  it('marks it failed on a logged error, a 5xx or a throw', async () => {
    process.env.WEBHOOK_INBOX = '1'
    const logged = db(true)
    await withWebhookInbox(logged, event, async failed => {
      failed(new Error('boom'))
      return { status: 200, from: 'handler' }
    }, answers)
    expect(finishedAs(logged)).toBe('failed')

    const server = db(true)
    await withWebhookInbox(server, event, async () => ({ status: 503, from: 'handler' }), answers)
    expect(finishedAs(server)).toBe('failed')

    const thrown = db(true)
    await expect(withWebhookInbox(thrown, event, async () => Promise.reject(new Error('x')), answers)).rejects.toThrow('x')
    expect(finishedAs(thrown)).toBe('failed')
  })

  it('runs the handler when the table cannot be reached', async () => {
    process.env.WEBHOOK_INBOX = '1'
    const q = vi.fn(async () => Promise.reject(new Error('no table')))
    expect((await withWebhookInbox(q, event, ran(), answers)).from).toBe('handler')
  })

  it('ids a provider without one by its body', () => {
    expect(bodyEventId('{"a":1}')).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(bodyEventId('{"a":1}')).not.toBe(bodyEventId('{"a":2}'))
  })
})
