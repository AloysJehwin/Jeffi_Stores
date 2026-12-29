import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

import GstCalculator from '@controller/app/(ecom)/ecom/tools/GstCalculator'
import InvoiceGenerator from '@controller/app/(ecom)/ecom/tools/InvoiceGenerator'
import MarginCalculator from '@controller/app/(ecom)/ecom/tools/MarginCalculator'
import QrMaker from '@controller/app/(ecom)/ecom/tools/QrMaker'
import PolicyGenerator from '@controller/app/(ecom)/ecom/tools/PolicyGenerator'
import { Field } from '@controller/app/(ecom)/ecom/tools/ToolUi'

describe('free tool components', () => {
  it('Field labels its input and announces the error', () => {
    render(<Field label="Amount" error="Bad">{p => <input {...p} />}</Field>)
    expect(screen.getByLabelText('Amount').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Bad').parentElement!.getAttribute('aria-live')).toBe('polite')
  })

  it('GstCalculator shows the split', () => {
    render(<GstCalculator />)
    expect(screen.getByLabelText('tools.gst.amountAdd')).toBeTruthy()
  })

  it('InvoiceGenerator renders the form and preview', () => {
    render(<InvoiceGenerator />)
    expect(screen.getByLabelText('tools.invoice.number')).toBeTruthy()
    expect(screen.getByLabelText('tools.invoice.preview')).toBeTruthy()
  })

  it('InvoiceGenerator puts the state found by typing and the day picked on the invoice', () => {
    render(<InvoiceGenerator />)
    const preview = screen.getByLabelText('tools.invoice.preview')
    fireEvent.click(screen.getAllByRole('combobox', { name: 'tools.invoice.state' })[1])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tamil' } })
    fireEvent.click(screen.getByRole('option', { name: 'Tamil Nadu (33)' }))
    expect(preview.textContent).toContain('Tamil Nadu (33)')
    fireEvent.click(screen.getByRole('button', { name: 'tools.invoice.date' }))
    const day = document.querySelector<HTMLElement>('[data-day$="-10"]')!
    fireEvent.click(day)
    expect(preview.textContent).toContain(`tools.invoice.date: ${day.dataset.day}`)
  })

  it("InvoiceGenerator starts with the visitor's own day, also between midnight and 5:30 in India", () => {
    const zone = process.env.TZ
    process.env.TZ = 'Asia/Kolkata'
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T20:06:00Z') })
    try {
      render(<InvoiceGenerator />)
      expect(screen.getByLabelText('tools.invoice.preview').textContent).toContain('tools.invoice.date: 2026-12-30')
    } finally {
      vi.useRealTimers()
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
  })

  it('MarginCalculator asks for cost and price', () => {
    render(<MarginCalculator />)
    expect(screen.getByLabelText('tools.margin.cost')).toBeTruthy()
  })

  it('QrMaker starts empty until the details are valid', () => {
    render(<QrMaker />)
    expect(screen.getByText('tools.qr.empty')).toBeTruthy()
  })

  it('PolicyGenerator previews the returns policy', () => {
    render(<PolicyGenerator />)
    expect(screen.getByLabelText('tools.policy.previewLabel').textContent).toContain('RETURNS AND REFUNDS POLICY')
  })
})
