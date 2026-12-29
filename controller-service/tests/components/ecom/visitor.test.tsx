import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'

import { ByVisitor, EcomConsent, EcomCookieSettings, IndiaBadge, VisitorMark } from '@controller/app/(ecom)/ecom/_visitor/Visitor'
import ServicePicker from '@controller/app/(ecom)/ecom/onboard/ServicePicker'

type W = { jeffiConsent?: boolean }
const realOptions = Intl.DateTimeFormat.prototype.resolvedOptions

function inZone(timeZone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realOptions.call(this), timeZone }
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete document.documentElement.dataset.ecomVisitor
  delete (window as unknown as W).jeffiConsent
  document.cookie = 'jeffi_consent=; Max-Age=0; Path=/'
})

describe('visitors outside India', () => {
  it("get India's page from the server, whatever their zone", () => {
    inZone('Europe/Berlin')
    expect(renderToString(<IndiaBadge />)).toBe('')
  })

  it('see the India badge, and the page is marked so India-only menu entries hide', () => {
    inZone('America/New_York')
    render(<><VisitorMark /><IndiaBadge /></>)
    expect(screen.getByText('India')).toBeTruthy()
    expect(document.documentElement.dataset.ecomVisitor).toBe('abroad')
  })

  it('read what they get, not GST or Delhivery, where the sign-up starts', () => {
    const page = (
      <>
        <ByVisitor india="Delhivery" abroad="Your own carriers" />
        <ServicePicker showcasePrice="$3" onContinue={() => {}} />
      </>
    )
    inZone('Asia/Kolkata')
    expect(render(page).container.textContent).toMatch(/Delhivery.*delivery, GST, the lot\..*GST invoices/)
    cleanup()
    inZone('Europe/Berlin')
    const abroad = render(page).container.textContent
    expect(abroad).toMatch(/Your own carriers.*delivery, invoices, the lot\./)
    expect(abroad).not.toMatch(/GST|Delhivery/)
    expect(abroad).toContain('7 days free, then $3/month')
  })

  it('add nothing for a visitor in India', () => {
    inZone('Asia/Calcutta')
    const { container } = render(<><VisitorMark /><IndiaBadge /></>)
    expect(container.textContent).toBe('')
    expect(document.documentElement.dataset.ecomVisitor).toBeUndefined()
  })
})

describe('ecom cookie consent', () => {
  it('asks a visitor in the EEA, links the policy with a plain link and offers Cookie settings', () => {
    inZone('Europe/Paris')
    ;(window as unknown as W).jeffiConsent = true
    render(<><EcomConsent /><ul><EcomCookieSettings /></ul></>)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('link').getAttribute('href')).toBe('/legal/privacy-policy')
    expect(screen.getByRole('button', { name: 'Cookie settings' })).toBeTruthy()
  })

  it('stays out of the way elsewhere', () => {
    inZone('America/Chicago')
    ;(window as unknown as W).jeffiConsent = true
    const { container } = render(<><EcomConsent /><ul><EcomCookieSettings /></ul></>)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelector('li')).toBeNull()
  })
})
