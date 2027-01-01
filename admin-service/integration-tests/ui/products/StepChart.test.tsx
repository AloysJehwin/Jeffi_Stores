import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { StepChart, scaleOf, valueOn } from '@admin/app/(admin)/admin/products/[id]/analytics/_components/StepChart'

const PERIOD = { from: '2026-02-01', to: '2026-02-10' }
const steps = [
  { day: '2026-02-01', value: 120 },
  { day: '2026-02-06', value: 100 },
]
const bars = Array.from({ length: 10 }, (_, i) => ({ from: `2026-02-${String(i + 1).padStart(2, '0')}`, to: `2026-02-${String(i + 1).padStart(2, '0')}`, value: i === 5 ? 7 : 0 }))

const draw = (more: Partial<Parameters<typeof StepChart>[0]> = {}) => {
  const tip = vi.fn((from: string) => [{ label: 'Price', value: String(valueOn(steps, from)) }])
  const view = render(<StepChart period={PERIOD} lines={[{ key: 'selling', label: 'Selling price', color: 'green', steps }]} bars={bars} barColor="blue" barLabel="Pieces" marks={['2026-02-06']} format={v => `₹${v}`} label="Price and sales" tip={tip} {...more} />)
  return { ...view, tip, chart: screen.getByRole('img') }
}

describe('StepChart', () => {
  it('draws the price as steps, a ring on the change and a bar for the sales', () => {
    const { container } = draw()
    const d = container.querySelector('[data-line="selling"]')!.getAttribute('d')!
    // Level for five of ten days, straight down, level to the end.
    expect(d).toMatch(/^M0 ([\d.]+)H50L50 ([\d.]+)H100$/)
    const [, high, low] = /^M0 ([\d.]+)H50L50 ([\d.]+)H100$/.exec(d)!
    expect(Number(high)).toBeLessThan(Number(low))
    expect(container.querySelectorAll('[data-bar]')).toHaveLength(1)
    expect(container.querySelector<HTMLElement>('[data-mark="2026-02-06"]')!.style.left).toBe('50%')
    expect(screen.getByText('Selling price')).toBeInTheDocument()
    expect(screen.getByText('Pieces')).toBeInTheDocument()
  })

  it('leaves a gap where there was no price', () => {
    const gap = [steps[0], { day: '2026-02-03', value: null }, { day: '2026-02-06', value: 100 }]
    const { container } = draw({ lines: [{ key: 'selling', label: 'Selling price', color: 'green', steps: gap }] })
    expect(container.querySelector('[data-line="selling"]')!.getAttribute('d')).toMatch(/^M0 [\d.]+H20M50 [\d.]+H100$/)
  })

  it('reads a day with the arrow keys, and closes with Escape', () => {
    const { chart, tip } = draw()
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(tip).toHaveBeenLastCalledWith('2026-02-10', '2026-02-10')
    for (let i = 0; i < 4; i++) fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(tip).toHaveBeenLastCalledWith('2026-02-06', '2026-02-06')
    expect(screen.getByText('100')).toBeInTheDocument()
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(screen.queryByText('100')).toBeNull()
  })

  it('reads the tapped day and keeps it when the finger is lifted', () => {
    const { chart } = draw()
    chart.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect
    fireEvent.pointerDown(chart, { clientX: 15, pointerType: 'touch' })
    expect(screen.getByText('120')).toBeInTheDocument()
    fireEvent.pointerLeave(chart, { pointerType: 'touch' })
    expect(screen.getByText('120')).toBeInTheDocument()
  })

  it('stands without any price or sale', () => {
    const { container } = draw({ lines: [{ key: 'selling', label: 'Selling price', color: 'green', steps: [] }], bars: bars.map(b => ({ ...b, value: 0 })), marks: [] })
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })
})

describe('scaleOf', () => {
  it('has round steps around the prices, and all of them on it', () => {
    expect(scaleOf([100, 120], false)).toEqual({ base: 90, step: 10 })
    expect(scaleOf([100, 60], true)).toEqual({ base: 0, step: 25 })
    // From nothing up, the lines fill the chart rather than its lower half.
    expect(scaleOf([4050, 2840], true)).toEqual({ base: 0, step: 1500 })
    for (const values of [[99], [0.4, 0.55], [149_999, 89_500], [1001, 1003], [5]]) {
      const { base, step } = scaleOf(values, false)
      expect(base).toBeLessThanOrEqual(Math.min(...values))
      expect(base + 4 * step).toBeGreaterThanOrEqual(Math.max(...values))
    }
  })
})
