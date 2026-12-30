import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// A store outside India; an Indian store keeps the 10-digit field (PhoneVerifyModal.test.tsx).
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: { country: 'DE' } }) }))
const refreshUser = vi.fn()
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ refreshUser }) }))
vi.mock('@/components/ui/DatePicker', () => ({
  default: ({ value, onChange }: any) => <input aria-label="dob" value={value} onChange={e => onChange(e.target.value)} />,
}))

import PhoneVerifyModal from '@/components/visitor/PhoneVerifyModal'

const fetchMock = vi.fn()
const res = (data: any, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => data })
const calls = (path: string) => fetchMock.mock.calls.filter(c => c[0] === path)
const setup = (props: Record<string, any> = {}) => {
  const onVerified = vi.fn()
  render(<PhoneVerifyModal onVerified={onVerified} onCancel={vi.fn()} {...props} />)
  return { onVerified }
}
const typePhone = (v: string) => fireEvent.change(screen.getByLabelText('Mobile Number *'), { target: { value: v } })

describe('PhoneVerifyModal outside India', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    refreshUser.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it("picks the country, starting at the store's, with no +91", () => {
    setup()
    expect(screen.getByRole('combobox', { name: 'Country code' })).toHaveTextContent('Germany +49')
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
    const send = screen.getByRole('button', { name: 'Send OTP' })
    expect(send).toBeDisabled()
    typePhone('151')
    expect(screen.getByText('Enter a valid mobile number')).toBeInTheDocument()
    typePhone('01512 3456789')
    expect(screen.getByLabelText('Mobile Number *')).toHaveValue('15123456789')
    expect(send).toBeEnabled()
  })

  it('prefills a saved number in its national form', () => {
    setup({ initialPhone: '+4915123456789' })
    expect(screen.getByLabelText('Mobile Number *')).toHaveValue('15123456789')
  })

  it('sends and verifies the number in E.164 and names it in full', async () => {
    const { onVerified } = setup()
    typePhone('01512 3456789')
    fetchMock.mockResolvedValueOnce(res({ channel: 'email' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
    await screen.findByLabelText('Enter OTP *')
    expect(JSON.parse(calls('/api/auth/phone/send-otp')[0][1].body)).toEqual({ phone: '+4915123456789' })
    expect(screen.getByText('Enter the 6-digit code we emailed you to verify +4915123456789.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Enter OTP *'), { target: { value: '123456' } })
    fetchMock.mockResolvedValueOnce(res({}))
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Continue' }))
    await waitFor(() => expect(onVerified).toHaveBeenCalled())
    expect(JSON.parse(calls('/api/auth/phone/verify-otp')[0][1].body)).toEqual({ phone: '+4915123456789', otp: '123456' })
  })
})
