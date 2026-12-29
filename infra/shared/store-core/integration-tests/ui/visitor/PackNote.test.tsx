import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// The shop's words for a unit are the product page's own (UnitLabel); here German ones.
const intl = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', async () => {
  const { client } = await import('../../../tests/helpers/next-intl')
  const words: Record<string, string> = { box: 'Karton', pc: 'Stück' }
  const units = Object.assign((key: string) => words[key], { has: (key: string) => key in words })
  return { ...client, useLocale: () => intl.locale, useTranslations: (ns?: string) => (ns === 'ui.units' ? units : client.useTranslations(ns as never)) }
})

import PackNote, { CardPrice } from '@/components/visitor/PackNote'

const box = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }

beforeEach(() => {
  intl.locale = 'en'
})

describe('CardPrice', () => {
  it.each([
    [{}, '₹236.00'],
    [{ plain: true }, '₹236'],
    [{ pack: box }, '₹236.00 / box'],
    [{ pack: box, hasVariants: true }, 'From ₹236.00 / box'],
    [{ hasVariants: true }, 'From ₹236.00'],
    [{ pack: { ...box, display_label: 'Box of 10' } }, '₹236.00 / Box of 10'],
  ])('%j reads %s', (of, said) => {
    expect(render(<CardPrice amount={236} {...of} />).container).toHaveTextContent(said, { normalizeWhitespace: false })
  })

  it('takes the unit’s word of the visitor’s language', () => {
    intl.locale = 'de'
    expect(render(<CardPrice amount={236} pack={box} />).container.textContent).toMatch(/ \/ Karton$/)
  })
})

describe('PackNote', () => {
  it('says what the pack holds, and the least quantity', () => {
    const { rerender } = render(<PackNote pack={box} className="mb-1" />)
    expect(screen.getByText('1 box = 10 pc')).toHaveClass('mb-1')
    rerender(<PackNote pack={{ ...box, min_qty: 5 }} />)
    expect(screen.getByText('1 box = 10 pc · Min: 5')).toBeInTheDocument()
    intl.locale = 'de'
    rerender(<PackNote pack={{ ...box }} />)
    expect(screen.getByText('1 Karton = 10 Stück')).toBeInTheDocument()
  })

  it('says nothing of a product sold by the piece', () => {
    expect(render(<PackNote pack={null} />).container).toBeEmptyDOMElement()
  })
})
