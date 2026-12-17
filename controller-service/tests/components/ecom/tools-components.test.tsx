import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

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
