import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SacField from '@/components/admin/tax/SacField'

describe('SacField', () => {
  it('ranks the packing SAC first for a charge named Packing and picking reports its rate', () => {
    const onPick = vi.fn()
    render(<SacField id="s" kind="charge" name="Packing" value="" onChange={() => {}} onPick={onPick} />)
    fireEvent.focus(screen.getByRole('combobox'))
    const options = screen.getAllByRole('option')
    expect(options[0].textContent).toContain('998540')
    fireEvent.click(options[0].querySelector('button')!)
    expect(onPick).toHaveBeenCalledWith('998540', 18)
  })
})
