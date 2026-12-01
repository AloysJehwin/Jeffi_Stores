import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { Section, Btn, Pill, stockTone, stockText } from '@/components/admin/support/ops-ui'

afterEach(cleanup)

describe('ops-ui', () => {
  it('Section toggles its body and shows a count', () => {
    render(<Section title="Orders" count={3}><p>body</p></Section>)
    expect(screen.getByText('3')).toBeTruthy()
    expect(screen.getByText('body')).toBeTruthy()
    fireEvent.click(screen.getByText('Orders'))
    expect(screen.queryByText('body')).toBeNull()
  })

  it('Section can start collapsed', () => {
    render(<Section title="Payments" defaultOpen={false}><p>hidden</p></Section>)
    expect(screen.queryByText('hidden')).toBeNull()
  })

  it('Btn fires onClick, blocks when disabled or busy, and renders a link with href', () => {
    const onClick = vi.fn()
    const { rerender } = render(<Btn onClick={onClick}>Go</Btn>)
    fireEvent.click(screen.getByText('Go'))
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(<Btn onClick={onClick} busy>Go</Btn>)
    expect((screen.getByText('Go').closest('button') as HTMLButtonElement).disabled).toBe(true)
    rerender(<Btn href="/x">Go</Btn>)
    expect(screen.getByText('Go').closest('a')?.getAttribute('href')).toBe('/x')
    rerender(<Btn href="/x" disabled>Go</Btn>)
    expect(screen.getByText('Go').closest('a')).toBeNull()
  })

  it('Pill renders its children', () => {
    render(<Pill tone="green">Paid</Pill>)
    expect(screen.getByText('Paid')).toBeTruthy()
  })

  it('maps stock status to tone and text', () => {
    expect(stockTone('out_of_stock')).toBe('red')
    expect(stockTone('low_stock')).toBe('amber')
    expect(stockTone('in_stock')).toBe('green')
    expect(stockText('out_of_stock', 0)).toBe('Out of stock')
    expect(stockText('low_stock', 2)).toBe('Low stock · 2')
    expect(stockText('in_stock', 9)).toBe('In stock · 9')
    expect(stockText('in_stock', null)).toBe('In stock')
  })
})
