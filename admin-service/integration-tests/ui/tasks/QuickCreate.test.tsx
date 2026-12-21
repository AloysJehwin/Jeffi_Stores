import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../_support'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import QuickCreate from '@admin/app/(admin)/admin/tasks/_components/common/QuickCreate'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const fetchMock = vi.fn()

describe('QuickCreate', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('opens a title field and creates a task in the column and sprint on Enter', async () => {
    fetchMock.mockResolvedValue(json(true, { issue: { id: 'n1', key: 'OPS-9', title: 'Call supplier' } }))
    const onCreated = vi.fn()
    render(asMember(<QuickCreate projectId="p1" statusId="s2" sprintId="sp1" onCreated={onCreated} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }))
    const field = screen.getByRole('textbox', { name: 'What needs to be done?' })
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: '  Call supplier ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'n1', key: 'OPS-9', title: 'Call supplier' }))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/tasks')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ projectId: 'p1', statusId: 's2', sprintId: 'sp1', title: 'Call supplier', type: 'task' })
    // Ready for the next one.
    expect(field).toHaveValue('')
  })

  it('leaves out an absent status or sprint, and toasts a failure', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'Title too long' }))
    const onCreated = vi.fn()
    render(asMember(<QuickCreate projectId="p1" onCreated={onCreated} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }))
    const field = screen.getByRole('textbox')
    fireEvent.change(field, { target: { value: 'Something' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Title too long', 'error'))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ projectId: 'p1', title: 'Something', type: 'task' })
    expect(onCreated).not.toHaveBeenCalled()
    expect(field).toHaveValue('Something')
  })

  it('Escape or leaving an empty field closes it; an empty title sends nothing', () => {
    render(asMember(<QuickCreate projectId="p1" onCreated={vi.fn()} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }))
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.blur(screen.getByRole('textbox'))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
