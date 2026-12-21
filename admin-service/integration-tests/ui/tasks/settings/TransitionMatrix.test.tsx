import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TransitionMatrix from '@admin/app/(admin)/admin/tasks/_components/settings/TransitionMatrix'

const statuses = ['To do', 'QA', 'Done'].map(name => ({ id: name.toLowerCase().replace(' ', ''), saved: true, key: null, name, category: 'todo', wip: '', color: null })) as any[]
const nameOf = (s: any) => s.name

describe('TransitionMatrix', () => {
  it('ticks every move for a status set to Any and only the allowed ones otherwise', () => {
    render(<TransitionMatrix statuses={statuses} transitions={{ qa: ['done'] }} nameOf={nameOf} onAny={vi.fn()} onToggle={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: 'To do may move to any status' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Allow moving from To do to QA' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'QA may move to any status' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Allow moving from QA to Done' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Allow moving from QA to To do' })).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: 'Allow moving from QA to QA' })).toBeNull()
  })

  it('reports Any and single moves', () => {
    const onAny = vi.fn()
    const onToggle = vi.fn()
    render(<TransitionMatrix statuses={statuses} transitions={{ qa: ['done'] }} nameOf={nameOf} onAny={onAny} onToggle={onToggle} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'To do may move to any status' }))
    expect(onAny).toHaveBeenCalledWith('todo', false)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow moving from QA to To do' }))
    expect(onToggle).toHaveBeenCalledWith('qa', 'todo')
  })

  it('warns that a restricted status with nothing ticked may move anywhere', () => {
    render(<TransitionMatrix statuses={statuses} transitions={{ done: [] }} nameOf={nameOf} onAny={vi.fn()} onToggle={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Nothing is ticked for Done, so it may move to any status.')
  })
})
