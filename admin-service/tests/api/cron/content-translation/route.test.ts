import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/i18n/content/job', () => ({ runContentTranslationJob: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/content-translation/route'
import { runContentTranslationJob } from '@/lib/i18n/content/job'

const run = (auth?: string) =>
  GET(new NextRequest('http://localhost/api/cron/content-translation', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/content-translation', () => {
  it('401 without the cron secret or with a wrong one, and does nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(runContentTranslationJob).not.toHaveBeenCalled()
  })

  it('runs the job and returns its result', async () => {
    vi.mocked(runContentTranslationJob).mockResolvedValue({ paused: false, queued: 3, stale: 1, orphans: 0, drain: null })
    const res = await run(OK)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, paused: false, queued: 3, stale: 1, orphans: 0, drain: null })
  })

  it('500 with the message when the job throws', async () => {
    vi.mocked(runContentTranslationJob).mockRejectedValue(new Error('db down'))
    const res = await run(OK)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'db down' })
  })

  it('500 with the default message when a non-error is thrown', async () => {
    vi.mocked(runContentTranslationJob).mockRejectedValue('x')
    expect(await (await run(OK)).json()).toEqual({ error: 'Content translation failed' })
  })
})
