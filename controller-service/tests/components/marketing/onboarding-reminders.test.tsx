import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { stubApi } from './helpers'

vi.mock('next/navigation', async importOriginal => ({ ...(await importOriginal<any>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/marketing/campaigns' }))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<any>()), useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn(async () => true) }) }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => true }))
vi.mock('@/components/admin/AdminSelect', async () => ({ default: (await import('./helpers')).SelectMock }))

import AutomaticList from '@controller/app/(controller)/controller/marketing/campaigns/_components/AutomaticList'
import OnboardingRemindersClient from '@controller/app/(controller)/controller/marketing/campaigns/automatic/onboarding-reminders/OnboardingRemindersClient'

const API = '/api/controller/marketing/campaigns/automatic/onboarding-reminders'
const counts = { sent: 10, owners: 8, opened: 5, clicked: 2, finished: 1, unsubscribed: 1 }
const schedule = { first: 24, second: 72, gap: 24, cap: 2, days: 30 }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('onboarding reminders under Campaigns', () => {
  it('lists the automatic entry with its status and a link to the detail page', async () => {
    stubApi(c => (c.url === API ? { json: { enabled: false, last30: counts, total: counts } } : undefined))
    render(<AutomaticList />)
    const link = await screen.findByText('Unfinished sign-up reminders')
    expect(link.closest('a')?.getAttribute('href')).toBe('/marketing/campaigns/automatic/onboarding-reminders')
    expect(screen.getByText('Paused')).toBeTruthy()
  })

  it('shows the switch, the numbers and the schedule on the detail page', async () => {
    const calls = stubApi(c => (c.url.startsWith(API) && c.method === 'GET' ? { json: { enabled: true, last30: counts, total: counts } } : undefined))
    render(<OnboardingRemindersClient schedule={schedule} />)
    expect(await screen.findByText('Pause')).toBeTruthy()
    expect(screen.getAllByText('50.0%').length).toBeGreaterThan(0)
    expect(screen.getByText(/72 hours after their last activity/)).toBeTruthy()
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })
})
