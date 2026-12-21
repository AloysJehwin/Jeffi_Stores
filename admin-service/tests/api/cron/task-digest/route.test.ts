import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/tasks/digest', () => ({ runTaskDigest: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/task-digest/route'
import { runTaskDigest } from '@/lib/tasks/digest'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/task-digest', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/task-digest', () => {
  it('401s without the cron secret and does nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(runTaskDigest).not.toHaveBeenCalled()
  })

  it('sends the digests due this hour and reports the counts', async () => {
    vi.mocked(runTaskDigest).mockResolvedValue({ claimed: 3, sent: 2 })
    expect(await (await run(OK)).json()).toEqual({ ok: true, claimed: 3, sent: 2 })
  })

  it('500s when the job throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runTaskDigest).mockRejectedValue(new Error('db'))
    expect((await run(OK)).status).toBe(500)
  })
})
