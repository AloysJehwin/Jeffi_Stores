import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))

import AccountClient from '@controller/app/(ecom)/ecom/dashboard/account/AccountClient'

const fetchMock = vi.fn()
const reply = (ok: boolean, data: object) => fetchMock.mockResolvedValueOnce({ ok, json: async () => data })
const bodyOf = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body)

const base = { email: 'o@acme.test', emailVerified: false, phone: null as string | null, phoneVerified: false }

beforeEach(() => {
  fetchMock.mockReset()
  showToast.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AccountClient', () => {
  it('shows a verified phone and a verified email without a verify button', () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified emailVerified />)
    expect(screen.getByText('+919876543210')).toBeTruthy()
    expect(screen.getAllByText('Verified')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Change number' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Verify email' })).toBeNull()
  })

  it('shows no number added and an unverified email', () => {
    render(<AccountClient {...base} />)
    expect(screen.getByText('No number added')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add number' })).toBeTruthy()
    expect(screen.getByText('Not verified')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Verify email' })).toBeTruthy()
  })

  it('turns WhatsApp news on for the verified number and off again', async () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified emailVerified />)
    const news = screen.getByRole('switch', { name: 'WhatsApp news' })
    expect(news.getAttribute('aria-checked')).toBe('false')
    reply(true, { phone: '+919876543210' })
    fireEvent.click(news)
    await waitFor(() => expect(news.getAttribute('aria-checked')).toBe('true'))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/account/whatsapp')
    expect(bodyOf(0)).toEqual({ on: true })
    reply(true, { phone: null })
    fireEvent.click(news)
    await waitFor(() => expect(news.getAttribute('aria-checked')).toBe('false'))
    expect(bodyOf(1)).toEqual({ on: false })
  })

  it('offers WhatsApp news only with a verified number', () => {
    render(<AccountClient {...base} phone="+919876543210" />)
    expect((screen.getByRole('switch', { name: 'WhatsApp news' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Add and verify a mobile number first.')).toBeTruthy()
  })

  it('shows a saved but unverified phone as Not verified', () => {
    render(<AccountClient {...base} phone="+919876543210" emailVerified />)
    expect(screen.getByText('Not verified')).toBeTruthy()
  })

  it('adds a phone: number step, code step, then verified', async () => {
    render(<AccountClient {...base} emailVerified />)
    fireEvent.click(screen.getByRole('button', { name: 'Add number' }))
    const send = screen.getByRole('button', { name: 'Send code' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } })
    expect(send.disabled).toBe(false)

    reply(true, { message: 'OTP sent' })
    fireEvent.click(send)
    await screen.findByText('Enter the code sent to 9876543210.')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/account/phone/send-otp')
    expect(bodyOf(0)).toEqual({ phone: '9876543210' })

    const verify = screen.getByRole('button', { name: 'Verify' }) as HTMLButtonElement
    expect(verify.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '12ab3456' } })
    expect((screen.getByLabelText('6-digit code') as HTMLInputElement).value).toBe('123456')
    expect(verify.disabled).toBe(false)

    reply(true, { phone: '+919876543210', phoneVerified: true })
    fireEvent.click(verify)
    await screen.findByText('+919876543210')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/ecom/account/phone/verify-otp')
    expect(bodyOf(1)).toEqual({ phone: '9876543210', code: '123456' })
    expect(screen.getAllByText('Verified')).toHaveLength(2)
    expect(screen.queryByLabelText('6-digit code')).toBeNull()
    expect(showToast).toHaveBeenCalledWith('Mobile number verified', 'success')
  })

  it('toasts the server error and stays on the number step when the code cannot be sent', async () => {
    render(<AccountClient {...base} emailVerified />)
    fireEvent.click(screen.getByRole('button', { name: 'Add number' }))
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } })
    reply(false, { error: 'This mobile number is already in use by another account.' })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('This mobile number is already in use by another account.', 'error'))
    expect(screen.getByLabelText('Mobile number')).toBeTruthy()
  })

  it('toasts a wrong code and leaves the phone unchanged', async () => {
    render(<AccountClient {...base} phone="+911111111111" phoneVerified emailVerified />)
    fireEvent.click(screen.getByRole('button', { name: 'Change number' }))
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } })
    reply(true, {})
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    await screen.findByLabelText('6-digit code')
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '000000' } })
    reply(false, { error: 'Invalid OTP' })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Invalid OTP', 'error'))
    expect(screen.getByLabelText('6-digit code')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByLabelText('Mobile number')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('+911111111111')).toBeTruthy()
  })

  it('falls back to a generic toast on a network failure', async () => {
    render(<AccountClient {...base} emailVerified />)
    fireEvent.click(screen.getByRole('button', { name: 'Add number' }))
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } })
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Network error', 'error'))
  })

  it('verifies the email: send, enter the code, then verified', async () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified />)
    reply(true, { message: 'OTP sent' })
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }))
    await screen.findByText('Enter the code sent to o@acme.test.')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/account/email/send-otp')

    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '654321' } })
    reply(true, { emailVerified: true })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(screen.getAllByText('Verified')).toHaveLength(2))
    expect(fetchMock.mock.calls[1][0]).toBe('/api/ecom/account/email/verify-otp')
    expect(bodyOf(1)).toEqual({ code: '654321' })
    expect(screen.queryByRole('button', { name: 'Verify email' })).toBeNull()
    expect(showToast).toHaveBeenCalledWith('Email verified', 'success')
  })

  it('marks the email verified straight away when the server says it already is', async () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified />)
    reply(true, { emailVerified: true })
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }))
    await waitFor(() => expect(screen.getAllByText('Verified')).toHaveLength(2))
    expect(screen.queryByLabelText('6-digit code')).toBeNull()
  })

  it('toasts a rate-limit error when the email code cannot be sent, and cancel returns to the button', async () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified />)
    reply(false, { error: 'Please wait 30s before requesting another OTP.' })
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Please wait 30s before requesting another OTP.', 'error'))

    reply(true, {})
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }))
    await screen.findByLabelText('6-digit code')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Verify email' })).toBeTruthy()
  })

  it('toasts a generic message when an error has no text', async () => {
    render(<AccountClient {...base} phone="+919876543210" phoneVerified />)
    reply(false, {})
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Something went wrong', 'error'))
  })

  it('a German number gets the India-only sentence and no request; an Indian one is sent as before', async () => {
    render(<AccountClient {...base} emailVerified abroad />)
    expect(screen.getByText('Codes reach Indian numbers only for now. Use your email.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add number' }))
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '+49 151 12345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Codes reach Indian numbers only for now. Use your email.', 'error'))
    expect(fetchMock).not.toHaveBeenCalled()
    reply(true, { message: 'OTP sent' })
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '+91 98765 43210' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    await waitFor(() => expect(bodyOf(0)).toEqual({ phone: '+91 98765 43210' }))
  })

  it('says nothing about where codes reach for a store in India', () => {
    render(<AccountClient {...base} />)
    expect(screen.queryByText('Codes reach Indian numbers only for now. Use your email.')).toBeNull()
  })
})
