import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'

const intl = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', () => {
  const words: Record<string, string> = { box: 'डिब्बा', pc: 'पीस' }
  const t = Object.assign((key: string) => words[key] ?? key, { has: (key: string) => key in words })
  return { useLocale: () => intl.locale, useTranslations: () => t }
})

import UnitLabel from '@/components/shared/UnitLabel'

afterEach(() => {
  cleanup()
  intl.locale = 'en'
})

describe('UnitLabel', () => {
  it('renders nothing without a label', () => {
    expect(render(<UnitLabel label={null} />).container.innerHTML).toBe('')
  })

  it('writes an area or volume code as its symbol', () => {
    expect(render(<UnitLabel label="m2" />).container.textContent).toBe('m²')
    cleanup()
    expect(render(<UnitLabel label="FT3" dimension="volume" />).container.textContent).toBe('ft³')
  })

  it('leaves a label that only ends in a digit as typed', () => {
    expect(render(<UnitLabel label="Pack of 12" />).container.textContent).toBe('Pack of 12')
    cleanup()
    expect(render(<UnitLabel label="M2" />).container.textContent).toBe('M2')
    cleanup()
    expect(render(<UnitLabel label="m2" dimension="count" />).container.textContent).toBe('m2')
  })

  it('shows the word as written in English', () => {
    expect(render(<UnitLabel label="Box" />).container.textContent).toBe('Box')
  })

  it("puts a known word into the visitor's language and leaves symbols and unknown words", () => {
    intl.locale = 'hi'
    expect(render(<UnitLabel label="Box" />).container.textContent).toBe('डिब्बा')
    cleanup()
    expect(render(<UnitLabel label="kg" />).container.textContent).toBe('kg')
    cleanup()
    expect(render(<UnitLabel label="tray" />).container.textContent).toBe('tray')
  })
})
