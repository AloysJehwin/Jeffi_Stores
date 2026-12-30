import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

const m = vi.hoisted(() => ({ go: vi.fn(), track: vi.fn(), refresh: vi.fn(), abroad: false, back: vi.fn(), popup: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }), usePathname: () => '/signin' }))
vi.mock('@/components/auth/useLeaveTo', () => ({ useLeaveTo: () => ({ leaving: false, go: m.go }) }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackOwnerAuth: m.track }))
vi.mock('@/lib/client/google-oauth-popup', () => ({ consumeGoogleRedirect: m.back, openGoogleOAuthPopup: m.popup }))
vi.mock('@controller/app/(ecom)/ecom/_visitor/Visitor', () => ({ useVisitorAbroad: () => m.abroad }))

import OwnerAuthForm from '@controller/app/(ecom)/ecom/OwnerAuthForm'
import LinkChoice from '@controller/app/(ecom)/ecom/_auth/LinkChoice'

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
const box = () => screen.getByRole('checkbox', { name: /^I agree to the Privacy Policy and Terms & Conditions/ })
const typeCode = () => fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } })
const ASK = 'Please accept the Privacy Policy and Terms & Conditions'

describe('OwnerAuthForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.back.mockReturnValue(null)
    m.abroad = false
  })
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

  it('abroad, ten digits alone ask for the email; a number with India’s code in front gets its code', async () => {
    m.abroad = true
    const f = reply([200, { message: 'OTP sent' }])
    view()
    for (const typed of ['(818) 555-1234', '918 555 1234', '07911 123456']) {
      fireEvent.change(field(), { target: { value: typed } })
      submit(/^Continue$/)
      expect(screen.getByRole('alert')).toHaveTextContent('Codes reach Indian numbers only for now. Use your email, or put +91 in front of an Indian number.')
    }
    expect(f).not.toHaveBeenCalled()
    fireEvent.change(field(), { target: { value: '0091 98765 43210' } })
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    expect(sentTo(f)).toEqual(['/api/ecom/auth/phone/send-otp', { phone: '+91 98765 43210' }])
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
    expect(await screen.findByRole('status')).toHaveTextContent('This link has ended. Sign in with your number or email.')
    expect(field()).not.toHaveAttribute('readonly')
  })

  it('a link that has ended or is used up says so when the page opens', () => {
    view({ linkEnded: true })
    expect(screen.getByRole('status')).toHaveTextContent('This link has ended. Sign in with your number or email.')
    expect(field()).toHaveValue('')
    expect(field()).not.toHaveAttribute('readonly')
  })

  it('a link that ends before its code is checked says the same', async () => {
    reply([200, { message: 'OTP sent' }], [410, { error: 'This sign-in link has ended. Enter your number or email to get a new code.', linkEnded: true }])
    view({ link: link() })
    submit(/^Send code$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } })
    submit(/^Sign in$/)
    expect(await screen.findByRole('status')).toHaveTextContent('This link has ended. Sign in with your number or email.')
    expect(field()).not.toHaveAttribute('readonly')
  })

  it('a sign-up asks for the name above the one field', () => {
    reply()
    view({ mode: 'signup' })
    fireEvent.click(box())
    fireEvent.change(field(), { target: { value: 'o@acme.test' } })
    submit(/^Continue$/)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your name')
    expect(screen.getByLabelText('Your name')).toBeInTheDocument()
  })
})

describe('the terms of a new account', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.back.mockReturnValue(null)
    m.abroad = false
    sessionStorage.clear()
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'client-1')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('a sign-up has one box, unticked, whose links open the policy pages in a new tab', () => {
    view({ mode: 'signup' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(box()).not.toBeChecked()
    for (const [name, href] of [['Privacy Policy', '/legal/privacy-policy'], ['Terms & Conditions', '/legal/terms-and-conditions']]) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
      expect(screen.getByRole('link', { name })).toHaveAttribute('target', '_blank')
    }
  })

  it('without the tick neither the code nor Google starts, and the box says why', () => {
    const f = reply()
    view({ mode: 'signup' })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Priya' } })
    fireEvent.change(field(), { target: { value: 'o@acme.test' } })
    submit(/^Continue$/)
    expect(screen.getByRole('alert')).toHaveTextContent(ASK)
    fireEvent.click(box())
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(box())
    submit(/^Continue with Google$/)
    expect(screen.getByRole('alert')).toHaveTextContent(ASK)
    expect(box()).toHaveFocus()
    expect(f).not.toHaveBeenCalled()
    expect(m.popup).not.toHaveBeenCalled()
  })

  it('with the tick the code goes out and the account is made with it', async () => {
    const f = reply([200, { message: 'OTP sent' }], [200, { message: 'Signed in' }])
    view({ mode: 'signup' })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Priya' } })
    fireEvent.change(field(), { target: { value: 'o@acme.test' } })
    fireEvent.click(box())
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    typeCode()
    submit(/^Create account$/)
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/onboard'))
    expect(sentTo(f, 1)).toEqual(['/api/ecom/auth/verify-otp', { email: 'o@acme.test', otp: '123456', name: 'Priya', acceptTerms: true }])
  })

  it('the sign-in page has no box; a proven email without an account gets it before one is made', async () => {
    const f = reply([200, { message: 'OTP sent' }], [200, { needTerms: true }], [200, { message: 'Signed in' }])
    view()
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.change(field(), { target: { value: 'new@acme.test' } })
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    typeCode()
    submit(/^Sign in$/)
    expect(await screen.findByRole('status')).toHaveTextContent('No account found for new@acme.test. Create one to continue.')
    submit(/^Create account$/)
    expect(screen.getByRole('alert')).toHaveTextContent(ASK)
    expect(f).toHaveBeenCalledTimes(2)
    fireEvent.click(box())
    submit(/^Create account$/)
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/dashboard'))
    expect(sentTo(f, 2)).toEqual(['/api/ecom/auth/verify-otp', { email: 'new@acme.test', otp: '123456', acceptTerms: true }])
  })

  it('the tick is still there when the page comes back from Google', async () => {
    m.popup.mockReturnValue(new Promise(() => {}))
    const { unmount } = view({ mode: 'signup' })
    // Two loads of a mocked module at once give the second the real one, so the page's own comes first.
    await waitFor(() => expect(m.back).toHaveBeenCalled())
    fireEvent.click(box())
    submit(/^Continue with Google$/)
    await waitFor(() => expect(m.popup).toHaveBeenCalled())
    unmount()
    m.back.mockReturnValueOnce({ accessToken: 'tok', error: null })
    const f = reply([200, { message: 'Signed in' }])
    view({ mode: 'signup' })
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/onboard'))
    expect(sentTo(f)).toEqual(['/api/ecom/auth/google', { accessToken: 'tok', acceptTerms: true }])
  })

  it('Google with an email no account has: the box first, then the same token again', async () => {
    m.back.mockReturnValueOnce({ accessToken: 'tok', error: null })
    const f = reply([200, { needTerms: true, email: 'new@acme.test' }], [200, { message: 'Signed in' }])
    view()
    expect(await screen.findByRole('status')).toHaveTextContent('No account found for new@acme.test.')
    fireEvent.click(box())
    submit(/^Create account$/)
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/dashboard'))
    expect(sentTo(f)).toEqual(['/api/ecom/auth/google', { accessToken: 'tok', acceptTerms: false }])
    expect(sentTo(f, 1)).toEqual(['/api/ecom/auth/google', { accessToken: 'tok', acceptTerms: true }])
    expect(m.track).toHaveBeenCalledWith('signin', 'google')
  })

  it('a new number: the box comes with the email code', async () => {
    const f = reply([200, { message: 'OTP sent' }], [200, { needEmail: true, ticket: 't-1' }], [200, { message: 'OTP sent' }], [200, { needTerms: true }], [200, { message: 'Signed in' }])
    view()
    fireEvent.change(field(), { target: { value: '98765 43210' } })
    submit(/^Continue$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    typeCode()
    submit(/^Sign in$/)
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'new@acme.test' } })
    submit(/^Send code$/)
    await screen.findByText(/Enter the 6-digit code sent to/)
    typeCode()
    submit(/^Sign in$/)
    expect(await screen.findByRole('status')).toHaveTextContent('No account found for new@acme.test.')
    submit(/^Create account$/)
    expect(screen.getByRole('alert')).toHaveTextContent(ASK)
    fireEvent.click(box())
    submit(/^Create account$/)
    await waitFor(() => expect(m.go).toHaveBeenCalledWith('/dashboard'))
    expect(sentTo(f, 4)).toEqual(['/api/ecom/auth/phone/email/verify', { ticket: 't-1', email: 'new@acme.test', code: '123456', acceptTerms: true }])
  })
})

describe('a sign-in link opened in another account', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.unstubAllGlobals())

  it('names only the last four digits and lets the owner stay', () => {
    const f = reply()
    const { container } = render(<LinkChoice last4="3210" stay="/dashboard" />)
    expect(screen.getByRole('status')).toHaveTextContent('This link is for the number ending in 3210.')
    expect(container.textContent?.match(/\d+/g)).toEqual(['3210'])
    expect(screen.getByRole('link', { name: 'Stay in this account' })).toHaveAttribute('href', '/dashboard')
    expect(f).not.toHaveBeenCalled()
  })

  it('"Sign in with that number" signs this account out and opens the form again', async () => {
    const f = reply([200, { message: 'Signed out' }])
    render(<LinkChoice last4="3210" stay="/dashboard" />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with that number' }))
    await waitFor(() => expect(m.refresh).toHaveBeenCalled())
    expect(f).toHaveBeenCalledWith('/api/ecom/auth/signout', { method: 'POST' })
  })
})
