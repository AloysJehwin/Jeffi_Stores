import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'

// The first page's desk: whatever is typed or picked asks a visitor to sign in, and then happens.

const nav = vi.hoisted(() => ({ go: vi.fn() }))
vi.mock('@/components/auth/useLeaveTo', () => ({ useLeaveTo: () => ({ leaving: false, go: nav.go }) }))
const form = vi.hoisted(() => ({ props: null as any }))
vi.mock('@controller/app/(ecom)/ecom/OwnerAuthForm', () => ({
  default: (p: any) => {
    form.props = p
    return <div data-testid="sign-in" />
  },
}))

import AskProvider from '@controller/app/(ecom)/ecom/(home)/AskProvider'
import DemoGate from '@controller/app/(ecom)/ecom/(home)/DemoGate'
import HomeDesk from '@controller/app/(ecom)/ecom/(home)/HomeDesk'

const FAQS = [{ q: 'Which payment methods are supported?', a: 'Cards, UPI and Cash on Delivery.' }]
const page = (signedIn: boolean, demoOpen = signedIn) => (
  <AskProvider signedIn={signedIn} demoOpen={demoOpen}>
    <HomeDesk facts="Plans from ₹499/mo" from="₹499/mo" abroad={false} faqs={FAQS} />
    <section id="demo-stage">
      <DemoGate>
        <p>the demo</p>
      </DemoGate>
    </section>
  </AskProvider>
)
const box = () => screen.getByLabelText('Tell us what you sell, or ask a question')
const type = (text: string) => {
  fireEvent.change(box(), { target: { value: text } })
  fireEvent.keyDown(box(), { key: 'Enter' })
}
const scroll = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  form.props = null
  window.sessionStorage.clear()
  Element.prototype.scrollIntoView = scroll
})

describe('a visitor', () => {
  it('has one box that also works before the script has loaded', () => {
    render(page(false))
    const el = box().closest('form')!
    expect([el.getAttribute('action'), el.getAttribute('method'), box().getAttribute('name')]).toEqual(['/signup', 'get', 'about'])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Sell anything.')
  })

  it('is asked to sign in once the line is sent, and the words go with them', () => {
    render(page(false))
    fireEvent.change(box(), { target: { value: 'Handmade sarees' } })
    expect(screen.queryByTestId('sign-in')).toBeNull()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(within(screen.getByRole('dialog', { name: 'Sign in to go on' })).getByTestId('sign-in')).toBeTruthy()
    expect(form.props).toMatchObject({ mode: 'signup', framed: true, onboardQuery: 'service=store&about=Handmade%20sarees', returnTo: null })
    expect((box() as HTMLTextAreaElement).value).toBe('Handmade sarees')
  })

  it('is asked by every suggestion and card, each with where it leads', () => {
    render(page(false))
    const press = (name: RegExp) => {
      fireEvent.click(screen.getAllByRole('button', { name, hidden: true })[0])
      return [form.props.onboardQuery, form.props.returnTo]
    }
    expect(press(/^How much does it cost\?$/)).toEqual([null, '/pricing'])
    expect(press(/^A website for my salon$/)).toEqual(['service=showcase', null])
    expect(press(/^WhatsApp, SMS & email APIs$/)).toEqual([null, '/onboard'])
    expect(press(/^One order, all the way/)).toEqual([null, '/'])
    expect(press(/^Sign in to try the demo$/)).toEqual([null, '/'])
  })

  it('sees the store under the name typed, and takes it along', () => {
    render(page(false))
    fireEvent.change(screen.getByLabelText('Your shop’s name'), { target: { value: 'Café Asha' } })
    expect(screen.getByText('cafe-asha.jeffistores.in')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make this my store' }))
    expect(form.props.onboardQuery).toBe('service=store&name=Caf%C3%A9%20Asha')
  })

  it('does nothing on an empty line', () => {
    render(page(false))
    type('   ')
    expect(screen.queryByTestId('sign-in')).toBeNull()
  })

  it('who came by a link of ours clicks through the demo, and signs in for the rest', () => {
    render(page(false, true))
    expect(screen.queryByText('Sign in to try the demo')).toBeNull()
    expect(screen.getByText('the demo').closest('[inert]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^One order, all the way/ }))
    type('show me the demo')
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('sign-in')).toBeNull()
    type('Handmade sarees')
    expect(screen.getByTestId('sign-in')).toBeTruthy()
  })

  it('has the question answered on the page once signed in', () => {
    const { rerender } = render(page(false))
    type('Which payment methods are there?')
    expect(form.props.returnTo).toBe('/')
    act(() => rerender(page(true)))
    expect(screen.queryByTestId('sign-in')).toBeNull()
    expect(within(screen.getByRole('status')).getByText('Cards, UPI and Cash on Delivery.')).toBeTruthy()
  })

  it('sees the sign-in in the fonts of the page that opened it', () => {
    render(<div className="ecom-scope text__variable">{page(false)}</div>)
    type('Handmade sarees')
    expect(screen.getByRole('dialog', { name: 'Sign in to go on' }).closest('.ecom-scope.text__variable')).toBeTruthy()
  })
})

describe('an owner who is signed in', () => {
  it('goes straight on, and may click through the demo', () => {
    render(page(true))
    type('Handmade sarees')
    expect(nav.go).toHaveBeenCalledWith('/onboard?service=store&about=Handmade%20sarees')
    expect(screen.queryByText('Sign in to try the demo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^One order, all the way/ }))
    expect(scroll).toHaveBeenCalled()
  })

  it('reads a suggested question once, above its answer', () => {
    render(page(true))
    fireEvent.click(screen.getByRole('button', { name: FAQS[0].q }))
    expect(within(screen.getByRole('status')).getAllByText(FAQS[0].q)).toHaveLength(1)
  })

  it('is told when the page has no answer', () => {
    render(page(true))
    type('Is zebra blue?')
    expect(screen.getByRole('status').textContent).toContain('We have no ready answer to that here.')
  })
})
