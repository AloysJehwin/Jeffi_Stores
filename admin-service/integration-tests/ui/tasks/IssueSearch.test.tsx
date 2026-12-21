import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import IssueSearch from '@admin/app/(admin)/admin/tasks/_components/board/IssueSearch'

const cards = [
  { id: '1', key: 'OPS-1', type: 'bug', title: 'Checkout fails' },
  { id: '2', key: 'OPS-2', type: 'task', title: 'Restock shelves' },
  { id: '3', key: 'OPS-3', type: 'story', title: 'Checkout redesign' },
] as any[]

function Harness({ onPick, onChange }: { onPick: (k: string) => void; onChange?: (q: string) => void }) {
  const [q, setQ] = useState('')
  return (
    <IssueSearch
      value={q}
      onChange={v => {
        setQ(v)
        onChange?.(v)
      }}
      cards={cards}
      onPick={onPick}
      placeholder="Search this board"
    />
  )
}

describe('IssueSearch', () => {
  it('lists matches in an attached dropdown and opens the picked issue', () => {
    const onPick = vi.fn()
    render(<Harness onPick={onPick} />)
    const box = screen.getByRole('combobox', { name: 'Search this board' })
    fireEvent.change(box, { target: { value: 'checkout' } })
    expect(box).toHaveAttribute('aria-expanded', 'true')
    const options = screen.getAllByRole('option')
    expect(options.map(o => o.textContent)).toEqual(['OPS-1Checkout fails', 'OPS-3Checkout redesign'])
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(options[1]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('OPS-3')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('clicks a match, says when nothing matches, and clears', () => {
    const onPick = vi.fn()
    const onChange = vi.fn()
    render(<Harness onPick={onPick} onChange={onChange} />)
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: 'ops-2' } })
    fireEvent.click(screen.getByRole('option'))
    expect(onPick).toHaveBeenCalledWith('OPS-2')
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(screen.getByText('No matching issues')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(onChange).toHaveBeenLastCalledWith('')
    expect(box).toHaveValue('')
  })

  it('Escape closes the list first, then clears the field', () => {
    render(<Harness onPick={vi.fn()} />)
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: 'restock' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(box).toHaveValue('restock')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box).toHaveValue('')
  })
})
