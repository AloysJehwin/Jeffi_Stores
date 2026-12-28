import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

const m = vi.hoisted(() => ({ go: vi.fn(), track: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/signin' }))
vi.mock('@/components/auth/useLeaveTo', () => ({ useLeaveTo: () => ({ leaving: false, go: m.go }) }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackOwnerAuth: m.track }))
vi.mock('@/lib/client/google-oauth-popup', () => ({ consumeGoogleRedirect: () => null, openGoogleOAuthPopup: vi.fn() }))

import OwnerAuthForm from '@controller/app/(ecom)/ecom/OwnerAuthForm'

const code = 'k'.repeat(22)
const link = (over = {}) => ({ code, masked: '••••••3210', codes: true, ...over })
const view = (props: Partial<Parameters<typeof OwnerAuthForm>[0]> = {}) =>
  render(
    <ToastProvider>
      <OwnerAuthForm mode="signin" {...props} />
    </ToastProvider>
  )
const reply = (...answers: Array<[number, unknown]>) => {
  const f = vi.fn()
  for (const [status, body] of answers) f.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal('fetch', f)
  return f
}
const sentTo = (f: ReturnType<typeof vi.fn>, i = 0) => [f.mock.calls[i][0], JSON.parse(f.mock.calls[i][1].body)]
const field = () => screen.getByLabelText('Email or mobile number')
const submit = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('OwnerAuthForm', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.unstubAllGlobals())

  it('one field, with its label above, takes an email and sends it a code', async () => {
    const f = reply([200, { message: 'OTP sent' }])
    view()
    expect(field()).toHaveAttribute('inputmode', 'email')
    expect(field()).toHaveAttribute('autocomplete', 'username')
    fireEvent.change(field(), { target: { value: ' o@acme.test ' } })
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    expect(sentTo(f)).toEqual(['/api/ecom/auth/send-otp', { email: 'o@acme.test' }])
    // The phone fills the code in from the message.
    expect(screen.getByLabelText('6-digit code')).toHaveAttribute('autocomplete', 'one-time-code')
  })

  it('the same field takes an Indian mobile and the code goes to it', async () => {
    const f = reply([200, { message: 'OTP sent', channel: 'whatsapp' }])
    view()
    fireEvent.change(field(), { target: { value: '+91 98765 43210' } })
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    expect(sentTo(f)).toEqual(['/api/ecom/auth/phone/send-otp', { phone: '+91 98765 43210' }])
    expect(screen.getByLabelText('6-digit code')).toHaveAttribute('autocomplete', 'one-time-code')
  })

  it('a number abroad, a short number and a word each get plain words, and nothing is sent', () => {
    const f = reply()
    view()
    for (const [typed, said] of [
      ['+49 151 12345678', 'Codes reach Indian numbers only for now. Use your email.'],
      ['98765', 'Enter a valid 10-digit mobile number'],
      ['priya', 'Enter an email address or a 10-digit mobile number'],
      ['', 'Enter your email or mobile number'],
    ]) {
      fireEvent.change(field(), { target: { value: typed } })
      submit(/^Continue$/)
      expect(screen.getByRole('alert')).toHaveTextContent(said)
    }
    expect(f).not.toHaveBeenCalled()
  })

  it('a sign-in link shows only the masked number and sends the code to it', async () => {
    const f = reply([200, { message: 'OTP sent' }], [200, { message: 'Signed in' }])
    const { container } = view({ link: link(), returnTo: '/dashboard/showcase/s-1' })
    expect(field()).toHaveValue('••••••3210')
    expect(field()).toHaveAttribute('readonly')
    expect(field()).toHaveAccessibleName('Mobile number ending in 3210')
    expect(container.innerHTML).not.toMatch(/98765/)
    submit(/^Send code$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    expect(screen.getByText('••••••3210')).toBeInTheDocument()
    expect(sentTo(f)).toEqual(['/api/ecom/auth/phone/send-otp', { link: code }])
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } })
    submit(/^Sign in$/)
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/dashboard/showcase/s-1'))
    expect(sentTo(f, 1)).toEqual(['/api/ecom/auth/phone/verify-otp', { link: code, code: '123456' }])
    expect(m.track).toHaveBeenCalledWith('signin', 'phone')
  })

  it('"Use another number or email" opens the empty field', () => {
    view({ link: link() })
    fireEvent.click(screen.getByRole('button', { name: 'Use another number or email' }))
    expect(field()).toHaveValue('')
    expect(field()).not.toHaveAttribute('readonly')
  })

  it('a link to a number no code reaches asks for the email in plain words', () => {
    view({ link: link({ codes: false }) })
    expect(screen.getByRole('status')).toHaveTextContent('We can’t send a code to your number yet. Sign in with your email instead.')
    expect(field()).toHaveValue('')
  })

  it('when no code can be sent through the link, it falls back to the email', async () => {
    reply([500, { error: 'Failed to send OTP. Please try again.' }])
    view({ link: link() })
    submit(/^Send code$/)
    expect(await screen.findByRole('status')).toHaveTextContent('We couldn’t send a code to your number. Sign in with your email instead.')
    expect(field()).toHaveValue('')
  })

  it('a link that ended meanwhile opens the plain field with the reason', async () => {
    reply([410, { error: 'This sign-in link has ended. Enter your number or email to get a new code.', linkEnded: true }])
    view({ link: link() })
    submit(/^Send code$/)
    expect(await screen.findByRole('status')).toHaveTextContent('This sign-in link has ended.')
    expect(field()).not.toHaveAttribute('readonly')
  })

  it('a sign-up asks for the name above the one field', () => {
    reply()
    view({ mode: 'signup' })
    fireEvent.change(field(), { target: { value: 'o@acme.test' } })
    submit(/^Continue$/)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your name')
    expect(screen.getByLabelText('Your name')).toBeInTheDocument()
  })
})
