import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1/view' }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import ExportPapers from '@admin/app/(admin)/admin/orders/[id]/_components/ExportPapers'

const none = { no: '', date: '', port: '' }

describe('ExportPapers', () => {
  const fetchMock = vi.fn<(...a: any[]) => any>(async () => ({ ok: true, json: async () => ({ ok: true }) }))
  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('saves the shipping bill, the port code in capitals and only a whole one', async () => {
    render(<ExportPapers orderId="o1" type="lut" lutNo="AD330426000001X" saved={{ ...none, date: '2031-03-06' }} canWrite />)
    expect(screen.getByText(/Under LUT, no tax/)).toHaveTextContent('AD330426000001X')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Shipping bill number'), { target: { value: ' 1234567 ' } })
    fireEvent.change(screen.getByLabelText('Port code'), { target: { value: 'inmaa' } })
    expect(screen.getByText('A port code has six letters and digits.')).toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Port code'), { target: { value: 'inmaa4' } })
    fireEvent.click(save)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]
    expect([url, init.method]).toEqual(['/api/admin/orders/o1', 'PATCH'])
    expect(JSON.parse(init.body)).toEqual({ export_shipping_bill_no: '1234567', export_shipping_bill_date: '2031-03-06', export_port_code: 'INMAA4' })
  })

  it('is only read by staff who may not change orders', () => {
    render(<ExportPapers orderId="o1" type="igst" lutNo={null} saved={{ ...none, no: '1234567' }} canWrite={false} />)
    expect(screen.getByText('With IGST (WPAY)')).toBeInTheDocument()
    expect(screen.getByLabelText('Shipping bill number')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})
