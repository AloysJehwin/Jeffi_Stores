import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../../_support'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import ComponentsSettings from '@admin/app/(admin)/admin/tasks/_components/settings/ComponentsSettings'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const component = (id: string, name: string, leadId: string | null = null) => ({ id, name, description: null, leadId })
const project = (components = [component('c1', 'Checkout', 'u1'), component('c2', 'Search')]) =>
  ({ id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null, statuses: [], transitions: {}, components }) as any
const people = [
  { id: 'u1', name: 'Asha' },
  { id: 'u2', name: 'Ravi' },
]
const fetchMock = vi.fn()
const call = (i = 0) => ({ url: fetchMock.mock.calls[i][0], method: fetchMock.mock.calls[i][1]?.method, body: fetchMock.mock.calls[i][1]?.body ? JSON.parse(fetchMock.mock.calls[i][1].body) : undefined })
const names = (p: any) => p.components.map((c: any) => c.name)

describe('ComponentsSettings', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('renames a component when the field loses focus', async () => {
    fetchMock.mockResolvedValue(json(true, { component: component('c1', 'Payments', 'u1') }))
    const onChanged = vi.fn()
    render(asMember(<ComponentsSettings project={project()} people={people} onChanged={onChanged} />, ['tasks:write']))
    const field = screen.getByRole('textbox', { name: 'Name of Checkout' })
    fireEvent.change(field, { target: { value: ' Payments ' } })
    fireEvent.blur(field)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(call()).toEqual({ url: '/api/admin/tasks/components/c1', method: 'PATCH', body: { name: 'Payments' } })
    expect(names(onChanged.mock.calls[0][0])).toEqual(['Payments', 'Search'])
  })

  it('will not save an empty name', () => {
    render(asMember(<ComponentsSettings project={project()} people={people} onChanged={vi.fn()} />, ['tasks:write']))
    const field = screen.getByRole('textbox', { name: 'Name of Search' })
    fireEvent.change(field, { target: { value: '  ' } })
    fireEvent.blur(field)
    expect(showToast).toHaveBeenCalledWith('Give the component a name.', 'error')
    expect(field).toHaveValue('Search')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('changes a lead', async () => {
    fetchMock.mockResolvedValue(json(true, { component: component('c2', 'Search', 'u2') }))
    const onChanged = vi.fn()
    render(asMember(<ComponentsSettings project={project()} people={people} onChanged={onChanged} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Lead of Search' }), { target: { value: 'u2' } })
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(call().body).toEqual({ leadId: 'u2' })
  })

  it('adds a component with a lead', async () => {
    fetchMock.mockResolvedValue(json(true, { component: component('c3', 'Billing', 'u2') }))
    const onChanged = vi.fn()
    render(asMember(<ComponentsSettings project={project()} people={people} onChanged={onChanged} />, ['tasks:write']))
    expect(screen.getByRole('button', { name: 'Add component' })).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'New component' }), { target: { value: 'Billing' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Lead' }), { target: { value: 'u2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add component' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(call()).toEqual({ url: '/api/admin/tasks/projects/p1/components', method: 'POST', body: { name: 'Billing', leadId: 'u2' } })
    expect(names(onChanged.mock.calls[0][0])).toEqual(['Billing', 'Checkout', 'Search'])
    expect(showToast).toHaveBeenCalledWith('Billing added', 'success')
  })

  it('deletes a component after confirming', async () => {
    fetchMock.mockResolvedValue(json(true, { ok: true }))
    const onChanged = vi.fn()
    render(asMember(<ComponentsSettings project={project()} people={people} onChanged={onChanged} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Checkout' }))
    expect(screen.getByRole('dialog', { name: 'Delete Checkout?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(call()).toEqual({ url: '/api/admin/tasks/components/c1', method: 'DELETE', body: undefined })
    expect(names(onChanged.mock.calls[0][0])).toEqual(['Search'])
  })

  it('says when there are none yet', () => {
    render(asMember(<ComponentsSettings project={project([])} people={people} onChanged={vi.fn()} />, ['tasks:write']))
    expect(screen.getByText('No components yet.')).toBeInTheDocument()
  })
})
