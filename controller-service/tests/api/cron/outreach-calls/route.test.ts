import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ run: vi.fn(), agent: vi.fn(), jobs: vi.fn(), sweep: vi.fn(), shops: vi.fn(), previews: vi.fn(), noes: vi.fn(), mails: vi.fn(), oldMails: vi.fn() }))
const run = h.run
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  failTimedOutRuns: vi.fn(async () => ({ failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@controller/lib/outreach/worker', () => ({ runOutreachWorker: h.run }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ runDueAgentTasks: h.agent, runDueJobs: h.jobs }))
vi.mock('@controller/lib/outreach/places/leads', () => ({ sweepPlacesCache: h.sweep }))
vi.mock('@controller/lib/outreach/shops/store', () => ({ sweepShops: h.shops }))
vi.mock('@controller/lib/store-preview/store', () => ({ sweepPreviews: h.previews }))
vi.mock('@controller/lib/outreach/mail/no-contact', () => ({ spreadNoes: h.noes }))
vi.mock('@controller/lib/outreach/mail/send', () => ({ sendDue: h.mails }))
vi.mock('@controller/lib/outreach/mail/threads', () => ({ sweepMails: h.oldMails }))

vi.mock('@controller/lib/outreach/workflows/retention', () => ({ cleanupWorkflowData: vi.fn(async () => null) }))

import { runDueWorkflows } from '@controller/lib/outreach/workflows/engine'
import { GET } from '@controller/app/api/(internal)/cron/outreach-calls/route'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/outreach-calls', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.clearAllMocks()
  h.agent.mockResolvedValue({ claimed: 0, ran: 0, rescheduled: 0, failed: 0, cancelled: 0 })
  h.jobs.mockResolvedValue({ claimed: 0, started: 0, deferred: 0, cancelled: 0, failed: 0 })
  h.sweep.mockResolvedValue({ removed: 0, cleared: 0, previews: 0 })
  h.shops.mockResolvedValue({ deleted: 0, cleared: 0 })
  h.previews.mockResolvedValue(3)
  h.noes.mockResolvedValue(1)
  h.mails.mockResolvedValue({ sent: 2, ended: 0 })
  h.oldMails.mockResolvedValue(0)
  vi.stubEnv('CRON_SECRET', 'test-cron-secret')
})
afterEach(() => vi.unstubAllEnvs())

describe('GET /api/cron/outreach-calls', () => {
  it('401s a missing or wrong secret without dialling', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(run).not.toHaveBeenCalled()
    expect(h.agent).not.toHaveBeenCalled()
  })

  it('200s with the dialler summary and the agent result', async () => {
    const summary = { swept: 0, testMode: false, programs: [{ program: 'showcase-offer', placed: 2, failed: 0 }] }
    const agent = { claimed: 2, ran: 1, rescheduled: 1, failed: 0, cancelled: 0 }
    run.mockResolvedValue(summary)
    h.agent.mockResolvedValue(agent)
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ...summary, jobs: { claimed: 0, started: 0, deferred: 0, cancelled: 0, failed: 0 }, agent, places: { removed: 0, cleared: 0, previews: 0 }, shops: { deleted: 0, cleared: 0 }, storePreviews: 3, noes: 1, mails: { sent: 2, ended: 0 }, oldMails: 0 })
    // A no is heard before anybody is called.
    expect(h.noes.mock.invocationCallOrder[0]).toBeLessThan(run.mock.invocationCallOrder[0])
  })

  it('500s when the Places cache sweep throws, after every other step ran', async () => {
    run.mockResolvedValue({ swept: 0, programs: [] })
    h.sweep.mockRejectedValue(new Error('sweep boom'))
    const res = await call()
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body).toMatchObject({ places: null, shops: { deleted: 0 }, storePreviews: 3, error: 'sweep boom', agent: { claimed: 0 } })
    expect(h.agent).toHaveBeenCalled()
  })

  it('500s when the dialler throws, but still runs the agent tasks', async () => {
    run.mockRejectedValue(new Error('boom'))
    const res = await call()
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('boom')
    expect(body.agent).toMatchObject({ claimed: 0 })
    expect(h.agent).toHaveBeenCalled()
  })

  it('500s when the agent tasks throw, keeping the dialler summary', async () => {
    const summary = { swept: 1, programs: [] }
    run.mockResolvedValue(summary)
    h.agent.mockRejectedValue(new Error('agent boom'))
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ ...summary, jobs: expect.anything(), agent: null, places: expect.anything(), shops: expect.anything(), storePreviews: 3, noes: 1, mails: { sent: 2, ended: 0 }, oldMails: 0, error: 'agent boom' })
  })

  it('no longer runs the workflows (the worker does)', async () => {
    run.mockResolvedValue({ swept: 0, programs: [] })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).not.toHaveProperty('workflows')
    expect(runDueWorkflows).not.toHaveBeenCalled()
  })
})
