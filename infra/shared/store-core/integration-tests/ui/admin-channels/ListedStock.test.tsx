import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ListedStock } from '@/components/admin/channels/ListedStock'

const show = (value: number | null, editable = true) => {
  const save = vi.fn(async () => true)
  render(<ListedStock value={value} name="Drill" target={{ ids: ['p1'] }} edit={{ editable, save }} />)
  return save
}
const field = () => screen.getByLabelText('Listed stock of Drill')

describe('ListedStock', () => {
  it('saves once with Enter, and nothing for the same number or after Escape', async () => {
    const save = show(7)
    fireEvent.change(field(), { target: { value: '9' } })
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(field()).toHaveValue('7')
    fireEvent.change(field(), { target: { value: '7' } })
    await act(async () => fireEvent.blur(field()))
    expect(save).not.toHaveBeenCalled()
    field().focus()
    fireEvent.change(field(), { target: { value: '12' } })
    await act(async () => fireEvent.keyDown(field(), { key: 'Enter' }))
    expect(save.mock.calls).toEqual([[{ ids: ['p1'] }, 12]])
  })

  it('is a plain number where it follows the inventory, and a dash where nothing is listed', () => {
    show(1500, false)
    expect(screen.getByText('1,500')).toBeInTheDocument()
    expect(screen.queryByLabelText('Listed stock of Drill')).not.toBeInTheDocument()
    show(null)
    expect(screen.getByText('-')).toBeInTheDocument()
  })
})
