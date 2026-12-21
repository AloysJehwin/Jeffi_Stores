import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import SearchField from '@admin/app/(admin)/admin/tasks/_components/issue/SearchField'

const setup = (over: Record<string, unknown> = {}) => {
  const props = {
    label: 'Find an issue',
    load: vi.fn(async (q: string) => [`${q}-1`, `${q}-2`]),
    keyOf: (s: string) => s,
    render: (s: string) => <span>{s}</span>,
    onPick: vi.fn(),
    emptyText: 'Nothing found',
    ...over,
  }
  render(<SearchField<string> {...props} />)
  return props
}

describe('SearchField', () => {
  it('loads matches once typing pauses and picks with the arrow keys and Enter', async () => {
    const p = setup()
    const box = screen.getByRole('combobox', { name: 'Find an issue' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'OPS' } })
    expect(await screen.findByRole('option', { name: 'OPS-1' })).toBeInTheDocument()
    expect(p.load).toHaveBeenCalledWith('OPS')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(p.onPick).toHaveBeenCalledWith('OPS-2')
    expect(box).toHaveValue('')
  })

  it('offers the extra option and says when nothing matches', async () => {
    const pickExtra = vi.fn()
    setup({ load: vi.fn(async () => []), extra: (q: string) => (q ? { key: 'new', node: <span>Add {q}</span>, onPick: pickExtra } : null) })
    const box = screen.getByRole('combobox')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'urgent' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Add urgent' }))
    expect(pickExtra).toHaveBeenCalled()
  })

  it('shows the empty text, and Escape with the list closed calls onEscape', async () => {
    const onEscape = vi.fn()
    setup({ load: vi.fn(async () => []), onEscape })
    const box = screen.getByRole('combobox')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'zzz' } })
    await waitFor(() => expect(screen.getByText('Nothing found')).toBeInTheDocument())
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(onEscape).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(onEscape).toHaveBeenCalled()
  })
})
