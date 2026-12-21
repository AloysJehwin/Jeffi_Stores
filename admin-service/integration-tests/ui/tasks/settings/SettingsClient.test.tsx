import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../../_support'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import SettingsClient from '@admin/app/(admin)/admin/tasks/_components/settings/SettingsClient'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const status = (id: string, category: string, position: number, over: Record<string, unknown> = {}) => ({ id, key: null, name: null, category, position, wipLimit: null, color: null, ...over })
const project = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  key: id.toUpperCase(),
  name: null,
  description: null,
  leadId: null,
  defaultAssigneeId: null,
  isDefault: false,
  archivedAt: null,
  statuses: [status(`${id}-todo`, 'todo', 0, { key: 'todo' }), status(`${id}-done`, 'done', 1, { key: 'done' })],
  transitions: {},
  components: [],
  ...over,
})
const prefs = { emailAssign: true, emailMention: true, emailComment: true, emailStatus: false, emailDue: true, digest: true, digestHour: 9, dashboard: {}, board: {} }
const fetchMock = vi.fn()
const asked = (part: string) => fetchMock.mock.calls.some(([u]) => String(u).includes(part))

describe('SettingsClient', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/admin/tasks/preferences')) return json(true, prefs)
      if (url.startsWith('/api/admin/tasks/projects')) {
        return json(true, {
          projects: [project('web', { name: 'Web', components: [{ id: 'c1', name: 'Checkout', description: null, leadId: null }] }), project('ops', { isDefault: true }), project('old', { name: 'Old', archivedAt: '2026-01-01T00:00:00Z' })],
        })
      }
      if (url.startsWith('/api/admin/tasks/people')) return json(true, { people: [{ id: 'u1', name: 'Asha' }], me: 'u1' })
      return json(false, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows only my notifications without tasks:write', async () => {
    render(asMember(<SettingsClient />, ['tasks:read']))
    expect(await screen.findByRole('switch', { name: 'Assigned to me' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Projects' })).toBeNull()
    expect(asked('/api/admin/tasks/projects')).toBe(false)
  })

  it('adds projects, workflow and components for tasks:write, starting from the default project', async () => {
    render(asMember(<SettingsClient />, ['tasks:write']))
    const chooser = await screen.findByRole('combobox', { name: 'Project' })
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/admin/tasks/projects?all=1')).toBe(true)
    expect(chooser).toHaveValue('ops')
    expect([...(chooser as HTMLSelectElement).options].map(o => o.textContent)).toEqual(['Operations (OPS)', 'Web (WEB)'])
    expect(screen.getByText('Statuses and transitions of Operations.')).toBeInTheDocument()
    expect(screen.getByText('No components yet.')).toBeInTheDocument()

    fireEvent.change(chooser, { target: { value: 'web' } })
    expect(screen.getByText('Statuses and transitions of Web.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Name of Checkout' })).toBeInTheDocument()
  })

  it('offers a retry when the projects fail to load', async () => {
    let fail = true
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (fail && url.startsWith('/api/admin/tasks/projects') ? json(false, { error: 'Down' }) : base(url, init)))
    render(asMember(<SettingsClient />, ['tasks:write']))
    expect(await screen.findByText('Could not load the projects.')).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getAllByRole('button', { name: 'Try again' }).at(-1)!)
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Project' })).toBeInTheDocument())
  })
})
