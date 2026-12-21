import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { FilterChip, PeopleFilter } from '@admin/app/(admin)/admin/tasks/_components/board/FilterBits'

const card = (id: string, assignee: { id: string; name: string } | null) => ({ id, assignee }) as any

describe('FilterBits', () => {
  it('FilterChip carries its state in aria-pressed', () => {
    const onClick = vi.fn()
    const { rerender } = render(<FilterChip on={false} onClick={onClick}>Only my issues</FilterChip>)
    const chip = screen.getByRole('button', { name: 'Only my issues' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(chip)
    expect(onClick).toHaveBeenCalled()
    rerender(<FilterChip on onClick={onClick}>Only my issues</FilterChip>)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
  })

  it('PeopleFilter lists everyone with issues, unassigned last, and toggles assignee chips', () => {
    const onToggle = vi.fn()
    render(<PeopleFilter cards={[card('1', { id: 'u2', name: 'Zed' }), card('2', null), card('3', { id: 'u1', name: 'Asha' })]} chips={['assignee:u2']} onToggle={onToggle} />)
    const group = screen.getByRole('group', { name: 'Filter by person' })
    const names = [...group.querySelectorAll('button')].map(b => b.getAttribute('aria-label'))
    expect(names).toEqual(['Show issues for Asha', 'Show issues for Zed', 'Show issues for Unassigned'])
    expect(screen.getByRole('button', { name: 'Show issues for Zed' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Show issues for Unassigned' }))
    expect(onToggle).toHaveBeenCalledWith('assignee:none')
  })

  it('keeps a chosen person visible after their issues are filtered away', () => {
    render(<PeopleFilter cards={[]} people={[{ id: 'u9', name: 'Ravi' }]} chips={['assignee:u9']} onToggle={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Show issues for Ravi' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('renders nothing without people', () => {
    const { container } = render(<PeopleFilter cards={[]} chips={[]} onToggle={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})
