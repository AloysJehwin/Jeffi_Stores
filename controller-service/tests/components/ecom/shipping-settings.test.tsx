import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next-intl', () => ({
  useTranslations: () => Object.assign((k: string) => k, { rich: (k: string) => k }),
}))
const showToast = vi.fn()
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, onChange, options, disabled }: { id?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean }) => (
    <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/Card', () => ({ Card: ({ children }: any) => <div>{children}</div> }))

import ShippingSettings from '@controller/app/(ecom)/ecom/dashboard/ShippingSettings'

const settings = (shiprocket: 'own' | 'platform' | 'not_connected') => ({
  defaultProvider: 'delhivery',
  courierRule: 'recommended',
  webhookTokenSet: false,
  providers: [
    { id: 'delhivery', state: 'platform' },
    { id: 'shiprocket', state: shiprocket },
  ],
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('ShippingSettings card', () => {
  it('hides the courier rule and webhook block when Shiprocket is not connected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => settings('not_connected') })))
    render(<ShippingSettings tenantId="t1" webhookUrl="https://x.jeffistores.in/api/webhooks/shiprocket" />)
    await screen.findByText('delivery.settings.description')
    expect(screen.queryByLabelText('delivery.settings.courierRule')).toBeNull()
    expect(screen.queryByText('delivery.settings.webhook')).toBeNull()
  })

  it('saves the default carrier and courier rule', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => settings('platform') }))
    vi.stubGlobal('fetch', fetch)
    render(<ShippingSettings tenantId="t1" webhookUrl="u" />)
    fireEvent.change(await screen.findByLabelText('delivery.settings.defaultCarrier'), { target: { value: 'shiprocket' } })
    fireEvent.change(screen.getByLabelText('delivery.settings.courierRule'), { target: { value: 'cheapest' } })
    fireEvent.click(screen.getByText('delivery.settings.save'))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    const call = fetch.mock.calls[1] as any
    expect(call[1].method).toBe('PUT')
    expect(JSON.parse(call[1].body)).toEqual({ tenantId: 't1', defaultProvider: 'shiprocket', courierRule: 'cheapest' })
  })

  it('shows a generated webhook token once for an own Shiprocket account', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => settings('own') })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...settings('own'), webhookTokenSet: true, generatedWebhookToken: 'abc123' }) })
    vi.stubGlobal('fetch', fetch)
    render(<ShippingSettings tenantId="t1" webhookUrl="https://x.jeffistores.in/api/webhooks/shiprocket" />)
    fireEvent.click(await screen.findByText('delivery.settings.generate'))
    expect(await screen.findByText('abc123')).toBeTruthy()
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ tenantId: 't1', generateWebhookToken: true })
  })
})
