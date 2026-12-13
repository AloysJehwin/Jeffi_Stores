import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/team-hub/reminders', () => ({ sendMeetingReminders: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/team-hub-reminders/route'
import { sendMeetingReminders } from '@/lib/team-hub/reminders'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/team-hub-reminders', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/team-hub-reminders', () => {
  it('401s without the cron secret and does nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(sendMeetingReminders).not.toHaveBeenCalled()
  })

  it('sends the reminders and reports the counts', async () => {
    vi.mocked(sendMeetingReminders).mockResolvedValue({ meetings: 1, sent: 3 })
    const res = await run(OK)
    expect(await res.json()).toEqual({ ok: true, meetings: 1, sent: 3 })
  })

  it('500s when the job throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(sendMeetingReminders).mockRejectedValue(new Error('db'))
    expect((await run(OK)).status).toBe(500)
  })
})
