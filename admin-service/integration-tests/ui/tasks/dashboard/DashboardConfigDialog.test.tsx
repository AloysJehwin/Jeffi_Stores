import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@admin/app/(admin)/admin/tasks/_components/common/ProjectPicker', () => ({
  default: ({ value, onChange }: any) => (
    <select aria-label="Project picker" value={value ?? ''} onChange={e => onChange(e.target.value)}>
      <option value="p1">Operations</option>
      <option value="p2">Web</option>
    </select>
  ),
}))

import DashboardConfigDialog from '@admin/app/(admin)/admin/tasks/_components/dashboard/DashboardConfigDialog'

const project = (id: string, over: Record<string, unknown> = {}) => ({ id, key: id.toUpperCase(), name: null, isDefault: false, archivedAt: null, statuses: [], transitions: {}, components: [], ...over }) as any
const projects = [project('p1', { isDefault: true }), project('p2', { name: 'Web' })]
const settings = { gadgets: ['assigned', 'due'] as any, projectId: null, days: 30 as const }

describe('DashboardConfigDialog', () => {
  it('shows, hides and reorders gadgets and saves the period', () => {
    const onSave = vi.fn()
    render(<DashboardConfigDialog open settings={settings} projects={projects} onClose={vi.fn()} onSave={onSave} />)
    expect(screen.getByRole('switch', { name: 'Assigned to me' })).toBeChecked()
    expect(screen.getByRole('switch', { name: 'Recent activity' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Move Assigned to me up' })).toBeDisabled()

    fireEvent.click(screen.getByRole('switch', { name: 'Recent activity' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Due soon up' }))
    expect(screen.getByRole('button', { name: 'Move Due soon down' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSave).toHaveBeenCalledWith({ gadgets: ['due', 'assigned', 'activity'], projectId: null, days: 7 })
  })

  it('narrows to one project, starting from the default', () => {
    const onSave = vi.fn()
    render(<DashboardConfigDialog open settings={settings} projects={projects} onClose={vi.fn()} onSave={onSave} />)
    expect(screen.queryByLabelText('Project picker')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'One project' }))
    fireEvent.change(screen.getByLabelText('Project picker'), { target: { value: 'p2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0]).toMatchObject({ projectId: 'p2' })
  })

  it('hides the project choice with a single open project and cancels without saving', () => {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(<DashboardConfigDialog open settings={settings} projects={[projects[0], project('p3', { archivedAt: '2026-01-01' })]} onClose={onClose} onSave={onSave} />)
    expect(screen.queryByRole('button', { name: 'All projects' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })
})
