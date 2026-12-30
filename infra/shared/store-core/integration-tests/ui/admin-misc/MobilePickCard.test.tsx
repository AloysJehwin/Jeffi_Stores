import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MobilePickCard from '@/components/admin/mobile/MobilePickCard'

// A phone card whose box ticks the row and whose rest opens its details.

describe('MobilePickCard', () => {
  it('ticks the row without opening it, and opens it without ticking', () => {
    const pick = vi.fn()
    const open = vi.fn()
    render(<MobilePickCard name="Mala Silks" badge={<b>Call</b>} picked={false} onPick={pick} onOpen={open}>Clothes · Madurai</MobilePickCard>)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row: Mala Silks' }))
    expect([pick.mock.calls.length, open.mock.calls.length]).toEqual([1, 0])
    fireEvent.click(screen.getByRole('button', { name: /Mala Silks.*Call.*Clothes · Madurai/ }))
    expect([pick.mock.calls.length, open.mock.calls.length]).toEqual([1, 1])
  })

  it('shows a ticked row, and no box to people who may only read', () => {
    const { rerender } = render(<MobilePickCard name="Mala Silks" badge={null} picked onPick={() => {}} onOpen={() => {}}>Clothes</MobilePickCard>)
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    rerender(<MobilePickCard name="Mala Silks" badge={null} picked={false} onOpen={() => {}}>Clothes</MobilePickCard>)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
