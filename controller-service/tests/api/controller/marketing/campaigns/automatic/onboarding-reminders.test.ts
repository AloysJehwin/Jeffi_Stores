import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ CampaignError: class CampaignError extends Error {} }))
const lib = vi.hoisted(() => ({
  isAutomationOn: vi.fn(), setAutomation: vi.fn(), reminderCounts: vi.fn(), listReminderRecipients: vi.fn(), previewReminder: vi.fn(),
}))
vi.mock('@controller/lib/onboarding-reminders/automation', () => ({ ONBOARDING_REMINDERS: 'onboarding_reminders', isAutomationOn: lib.isAutomationOn, setAutomation: lib.setAutomation }))
vi.mock('@controller/lib/onboarding-reminders/stats', () => ({ reminderCounts: lib.reminderCounts, listReminderRecipients: lib.listReminderRecipients }))
vi.mock('@controller/lib/onboarding-reminders/content', () => ({ previewReminder: lib.previewReminder }))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/campaigns/automatic/onboarding-reminders/route'
import { GET as RECIPIENTS } from '@controller/app/api/(controller)/controller/marketing/campaigns/automatic/onboarding-reminders/recipients/route'
import { GET as PREVIEW } from '@controller/app/api/(controller)/controller/marketing/campaigns/automatic/onboarding-reminders/preview/route'
import { requireController } from '@/lib/controller-auth/gate'

const BASE = 'http://localhost/api/controller/marketing/campaigns/automatic/onboarding-reminders'
const post = (body: unknown) => new NextRequest(BASE, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', email: 'staff@example.com' } as any)
})

describe('automatic onboarding reminders routes', () => {
  it('GET returns the switch and both windows; refused without access', async () => {
    lib.isAutomationOn.mockResolvedValue(true)
    lib.reminderCounts.mockImplementation(async (d: number | null) => ({ sent: d ? 1 : 2 }))
    const res = await GET(new NextRequest(BASE))
    expect(await res.json()).toEqual({ enabled: true, last30: { sent: 1 }, total: { sent: 2 } })
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))
    expect((await GET(new NextRequest(BASE))).status).toBe(403)
  })

  it('POST needs the write scope and a boolean, then stores who changed it', async () => {
    expect((await POST(post({ enabled: 'no' }))).status).toBe(400)
    const res = await POST(post({ enabled: false }))
    expect(res.status).toBe(200)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(lib.setAutomation).toHaveBeenCalledWith('onboarding_reminders', false, 'staff@example.com')
  })

  it('recipients pages through the list', async () => {
    lib.listReminderRecipients.mockResolvedValue({ rows: [], total: 0 })
    const res = await RECIPIENTS(new NextRequest(`${BASE}/recipients?q=asha&limit=10&offset=20`))
    expect(res.status).toBe(200)
    expect(lib.listReminderRecipients).toHaveBeenCalledWith({ q: 'asha', limit: 10, offset: 20 })
  })

  it('preview renders one email in a known language and refuses others', async () => {
    lib.previewReminder.mockResolvedValue({ subject: 's', html: '<p>h</p>' })
    expect((await PREVIEW(new NextRequest(`${BASE}/preview?number=2&locale=hi`))).status).toBe(200)
    expect(lib.previewReminder).toHaveBeenCalledWith(2, 'hi')
    expect((await PREVIEW(new NextRequest(`${BASE}/preview?number=1&locale=xx`))).status).toBe(400)
  })
})
