import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, identity: { name: 'Halo Audio' }, region: store.region }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams('google=1'), usePathname: () => '/business/signup' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: () => null }))
vi.mock('@/components/visitor/PhoneVerifyModal', () => ({ default: () => <p>phone check</p> }))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value, onChange }: any) => <input aria-label="birth date" value={value} onChange={e => onChange(e.target.value)} /> }))
vi.mock('@/components/admin/AdminSelect', () => ({ default: ({ label, value, onChange }: any) => <input aria-label={label ?? 'locality'} value={value} onChange={e => onChange(e.target.value)} /> }))

import BusinessSignUpPage from '@business/app/(business)/business/signup/page'

const WRONG = "This isn't a valid GSTIN. It has 15 characters, like 29ABCDE1234F1Z5."
const signUps = () => vi.mocked(fetch).mock.calls.filter(c => String(c[0]) === '/api/business/google/complete').map(c => JSON.parse(c[1]!.body as string))
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })

beforeEach(() => {
  store.region = INDIA_REGION
  sessionStorage.setItem('business_google_signup', JSON.stringify({ accessToken: 'tok', profile: { email: 'asha@example.com', firstName: 'Asha', lastName: 'R' } }))
  vi.stubGlobal('fetch', vi.fn(async (url: string, _init?: RequestInit) => Response.json(url.startsWith('/api/pincode/') ? { district: 'Bengaluru', state: 'Karnataka', postOffices: ['Indiranagar'] } : {})))
})
afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('the GSTIN of a business sign-up', () => {
  const field = () => screen.getByPlaceholderText('22AAAAA0000A1Z5')

  async function fillRest() {
    type(screen.getByPlaceholderText('00000 00000'), '9876543210')
    type(screen.getByLabelText('birth date'), '1990-05-01')
    type(screen.getByPlaceholderText('Your Company Pvt. Ltd.'), 'Acme Ltd')
    type(screen.getByPlaceholderText('6-digit PIN'), '560038')
    await waitFor(() => expect(screen.getByDisplayValue('Bengaluru')).toBeInTheDocument(), { timeout: 3000 })
    type(screen.getByLabelText(/Industry/), 'Retail & Distribution')
  }

  it('is refused under the field when it is not one, and nothing is sent', async () => {
    render(<BusinessSignUpPage />)
    await fillRest()
    type(field(), 'abc123')
    expect(screen.queryByText(WRONG)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }))
    expect(await screen.findByText(WRONG)).toHaveAttribute('id', field().getAttribute('aria-describedby'))
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field()).toHaveFocus()
    expect(signUps()).toEqual([])
  })

  it('is told as soon as the field is left, and goes once it is right', async () => {
    render(<BusinessSignUpPage />)
    await fillRest()
    type(field(), '29ABCDE1234F1Z')
    fireEvent.blur(field())
    expect(screen.getByText(WRONG)).toBeInTheDocument()
    type(field(), ' 29 abcde 1234 f1z5 ')
    expect(field()).toHaveValue('29ABCDE1234F1Z5')
    expect(screen.queryByText(WRONG)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }))
    expect(await screen.findByText('phone check')).toBeInTheDocument()
    expect(signUps()).toMatchObject([{ companyName: 'Acme Ltd', gstNumber: '29ABCDE1234F1Z5' }])
  })

  it('is any tax ID, or none, in a store abroad', () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<BusinessSignUpPage />)
    const tax = screen.getByPlaceholderText('VAT or company tax number')
    type(tax, 'DE 123 456 789')
    fireEvent.blur(tax)
    expect(tax).toHaveValue('DE 123 456 789')
    expect(tax).toHaveAttribute('maxlength', '50')
    expect(screen.queryByText(WRONG)).toBeNull()
  })
})
