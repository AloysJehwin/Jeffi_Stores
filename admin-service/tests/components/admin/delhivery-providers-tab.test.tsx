import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import DelhiveryProvidersTab from '@admin/app/(admin)/admin/delhivery/_components/DelhiveryProvidersTab'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))
vi.mock('@/contexts/AdminScopesContext', () => ({ RequireWrite: ({ children }: any) => children }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

const snapshot = {
  providers: [
    { id: 'delhivery', label: 'Delhivery', state: 'platform' },
    { id: 'shiprocket', label: 'Shiprocket', state: 'own' },
  ],
  defaultProvider: 'delhivery',
  courierRule: 'recommended',
  webhook: { url: 'https://acme.jeffistores.in/api/webhooks/shiprocket', tokenSource: null },
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DelhiveryProvidersTab', () => {
  it('shows each carrier with its connection state and the webhook url', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => snapshot }))
    vi.stubGlobal('fetch', fetch)
    render(<DelhiveryProvidersTab />)
    expect(await screen.findByText('Shiprocket')).toBeTruthy()
    expect(screen.getByText('delhivery.providers.state.own')).toBeTruthy()
    expect(screen.getByText('delhivery.providers.state.platform')).toBeTruthy()
    expect(screen.getByText('https://acme.jeffistores.in/api/webhooks/shiprocket')).toBeTruthy()
    expect(fetch).toHaveBeenCalledWith('/api/admin/delhivery/providers')
  })
})
