import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next-intl', () => ({
  useTranslations: () => Object.assign((k: string) => k, { rich: (k: string) => k }),
}))
vi.mock('motion/react', () => ({
  motion: { div: ({ children, ...p }: any) => <div {...p}>{children}</div> },
  useReducedMotion: () => true,
}))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/Card', () => ({ Card: ({ children }: any) => <div>{children}</div> }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/domains/FadeSwap', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/delivery/RouteLine', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/_ui/motion', () => ({
  Stagger: ({ children }: any) => <ul>{children}</ul>,
  StaggerItem: ({ children }: any) => <li>{children}</li>,
}))

import DeliveryAccount from '@controller/app/(ecom)/ecom/dashboard/DeliveryAccount'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('DeliveryAccount Shiprocket section', () => {
  it('saves a Shiprocket login through the delivery-account route', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, ownShiprocket: true, shiprocketConnected: true }) }))
    vi.stubGlobal('fetch', fetch)
    render(<DeliveryAccount tenantId="t1" ownDelhivery={false} tokenConnected={false} />)
    fireEvent.click(screen.getByText('delivery.shiprocket.connect'))
    fireEvent.change(screen.getByLabelText('delivery.shiprocket.emailPlaceholder'), { target: { value: 'a@b.in' } })
    fireEvent.change(screen.getByLabelText('delivery.shiprocket.passwordPlaceholder'), { target: { value: 'secret1' } })
    fireEvent.click(screen.getByText('delivery.verifySave'))
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    const body = JSON.parse((fetch.mock.calls[0] as any)[1].body)
    expect(body).toMatchObject({ tenantId: 't1', provider: 'shiprocket', email: 'a@b.in', password: 'secret1' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('delivery.shiprocket.saved', 'success'))
  })
})
