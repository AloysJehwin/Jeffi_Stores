import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MobilePickCard from '@/components/admin/mobile/MobilePickCard'

it('opens the details from anywhere on the card, and has no box of its own', () => {
  const open = vi.fn()
  render(<MobilePickCard name="Mala Silks" badge={<b>Call</b>} onOpen={open}>Clothes · Madurai</MobilePickCard>)
  fireEvent.click(screen.getByRole('button', { name: /Mala Silks.*Call.*Clothes · Madurai/ }))
  expect(open).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('checkbox')).toBeNull()
})
