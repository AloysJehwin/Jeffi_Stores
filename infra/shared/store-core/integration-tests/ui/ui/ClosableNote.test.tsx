import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { LOCALES } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import ClosableNote, { noteClosed } from '@/components/ui/ClosableNote'

const LONG = Array.from({ length: 8 }, (_, i) => `Line ${i + 1} about the parcel on its way.`).join(' ')

// happy-dom has no layout: the clamped text is `inside` tall and shows two lines (40 px).
function layout(inside: number) {
  const text = (el: HTMLElement) => el.classList?.contains('leading-5')
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return text(this) ? inside : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return text(this) ? 40 : 0 } })
}
beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  delete (HTMLElement.prototype as any).scrollHeight
  delete (HTMLElement.prototype as any).clientHeight
})

describe('ClosableNote', () => {
  it('holds two lines; "More" opens the rest, and the actions stay in view', () => {
    layout(120)
    render(
      <ClosableNote id="n-long" title="On its way" actions={<button type="button">Track</button>}>
        <span>{LONG}</span>
      </ClosableNote>,
    )
    const text = screen.getByText(LONG).parentElement!
    expect(text.className).toContain('line-clamp-2')
    expect(screen.getByRole('button', { name: 'Track' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(text.className).not.toContain('line-clamp-2')
    fireEvent.click(screen.getByRole('button', { name: 'Less' }))
    expect(text.className).toContain('line-clamp-2')
  })

  it('a short note has no "More"', () => {
    layout(40)
    render(<ClosableNote id="n-short">Paid.</ClosableNote>)
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument()
  })

  it('"×" closes it on this device for good; another note still shows', () => {
    layout(40)
    const { unmount } = render(<ClosableNote id="order-paid:o1">Payment received.</ClosableNote>)
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(noteClosed('order-paid:o1')).toBe(true)
    expect(localStorage.getItem('closed-note:order-paid:o1')).toBe('1')
    unmount()
    render(
      <>
        <ClosableNote id="order-paid:o1">Payment received.</ClosableNote>
        <ClosableNote id="order-paid:o2">Payment received for the second order.</ClosableNote>
      </>,
    )
    expect(screen.getAllByRole('note')).toHaveLength(1)
    expect(screen.getByText('Payment received for the second order.')).toBeInTheDocument()
  })

  it('with a way to close of its own (`onClose`) it remembers nothing', () => {
    layout(40)
    let closed = 0
    render(<ClosableNote id="n-own" onClose={() => closed++}>Open this on a computer.</ClosableNote>)
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(closed).toBe(1)
    expect(noteClosed('n-own')).toBe(false)
  })

  it('a note that blocks the work has no "×" and ignores an old close', () => {
    layout(40)
    localStorage.setItem('closed-note:pay-failed:o1', '1')
    render(
      <ClosableNote id="pay-failed:o1" tone="red" blocking>
        The payment failed.
      </ClosableNote>,
    )
    expect(screen.getByRole('note')).toHaveAttribute('data-note', 'blocking')
    expect(screen.queryByRole('button', { name: 'Close note' })).not.toBeInTheDocument()
  })

  it('every shop language has the note and record top words', async () => {
    for (const l of LOCALES) {
      const m = (await loadMessages(l, ['ui'])) as { ui: Record<string, Record<string, string>> }
      for (const k of ['more', 'less', 'close']) expect(m.ui.note?.[k], `${l} ui.note.${k}`).toBeTruthy()
      expect(m.ui.recordTop?.details, `${l} details`).toBeTruthy()
      expect(m.ui.recordTop?.moreChips, `${l} moreChips`).toContain('{count}')
      expect(m.ui.recordTop?.moreChipsLabel, `${l} moreChipsLabel`).toContain('{count}')
    }
  })
})
