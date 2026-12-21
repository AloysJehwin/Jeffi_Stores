import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/tasks/reminders', () => ({ runTaskReminders: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/task-reminders/route'
import { runTaskReminders } from '@/lib/tasks/reminders'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/task-reminders', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/task-reminders', () => {
  it('401s without the cron secret and does nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(runTaskReminders).not.toHaveBeenCalled()
  })

  it('sends the reminders and reports the counts', async () => {
    vi.mocked(runTaskReminders).mockResolvedValue({ reminders: 2, dueSoon: 5 })
    expect(await (await run(OK)).json()).toEqual({ ok: true, reminders: 2, dueSoon: 5 })
  })

  it('500s when the job throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runTaskReminders).mockRejectedValue(new Error('db'))
    expect((await run(OK)).status).toBe(500)
  })
})
