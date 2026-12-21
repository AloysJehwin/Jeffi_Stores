import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import ProjectPicker from '@admin/app/(admin)/admin/tasks/_components/common/ProjectPicker'

const project = (id: string, over: Record<string, unknown> = {}) => ({ id, key: id.toUpperCase(), name: null, isDefault: false, archivedAt: null, ...over })
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const fetchMock = vi.fn()

describe('ProjectPicker', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('offers the open projects and reports a switch', async () => {
    fetchMock.mockResolvedValue(json(true, { projects: [project('ops', { isDefault: true }), project('web', { name: 'Website' }), project('old', { name: 'Old', archivedAt: '2026-01-01' })] }))
    const onChange = vi.fn()
    render(<ProjectPicker value={null} onChange={onChange} />)
    const select = await screen.findByRole('combobox', { name: 'Project' })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/projects')
    expect([...select.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Operations (OPS)', 'Website (WEB)'])
    expect(select).toHaveValue('ops')
    fireEvent.change(select, { target: { value: 'web' } })
    expect(onChange).toHaveBeenCalledWith('web')
  })

  it('renders nothing with a single project or when the list fails', async () => {
    fetchMock.mockResolvedValueOnce(json(true, { projects: [project('ops', { isDefault: true })] }))
    const { container, unmount } = render(<ProjectPicker value={null} onChange={vi.fn()} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    unmount()
    fetchMock.mockResolvedValueOnce(json(false, { error: 'no' }))
    const second = render(<ProjectPicker value={null} onChange={vi.fn()} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(second.container).toBeEmptyDOMElement()
  })
})
