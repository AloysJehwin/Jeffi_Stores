import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.filter(o => o.value !== '').map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))

const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => unknown> = {}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}`.startsWith(k))
      const body = key ? routes[key](init) : { error: 'no route' }
      return { ok: !(body && typeof body === 'object' && 'error' in (body as object)), json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const body = (method: string) => JSON.parse([...calls].reverse().find(c => c.init?.method === method)!.init!.body as string)

const API = '/api/admin/ecom/outreach'
const FIELDS = [
  { path: 'phone', label: 'Phone', required: true, source: 'contact' },
  { path: 'business_name', label: 'Business name', required: true, source: 'contact' },
]

import ExecutionSettings from '@controller/components/outreach/executions/ExecutionSettings'

const state = { program: 'showcase-offer', enabled: false, daily_cap: 100, concurrency: 2, window_start: '09:30', window_end: '20:30', test_numbers: ['+919876543210'], default_skill_id: null, updated_at: '', updated_by: null }

describe('ExecutionSettings', () => {
  it('loads the program state, toggles live outreach and saves the window, cap and concurrency', async () => {
    routes = {
      [`GET ${API}/program`]: () => ({ state }),
      [`PATCH ${API}/program`]: init => ({ state: { ...state, ...JSON.parse(init!.body as string) } }),
    }
    render(<ExecutionSettings onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('switch'))
    await waitFor(() => expect(body('PATCH')).toEqual({ enabled: true }))
    expect(screen.queryByText(/default agent/i)).toBeNull()
    fireEvent.change(screen.getByLabelText('Daily call cap'), { target: { value: '50' } })
    // a window stored with an earlier start is saved from 10:00, with a line saying so, never refused
    expect(screen.getByText('Calls start at 10:00 at the earliest, so 09:30 is saved as 10:00.')).toBeTruthy()
    const save = screen.getByRole('button', { name: 'Save settings' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(body('PATCH')).toEqual({ daily_cap: 50, concurrency: 2, window_start: '10:00', window_end: '20:30' }))
    await waitFor(() => expect(screen.queryByText(/is saved as 10:00/)).toBeNull())
  })

  it('blocks a window ending after 20:30 and numbers that are not E.164', async () => {
    routes = { [`GET ${API}/program`]: () => ({ state }) }
    render(<ExecutionSettings onClose={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Calling window end (IST)'), { target: { value: '22:00' } })
    expect(screen.getByText(/must sit inside 10:00-20:30/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save settings' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Allowed numbers'), { target: { value: '98765' } })
    expect(screen.getByText(/not in E.164 form/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save numbers' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('saves the allowed numbers', async () => {
    routes = { [`GET ${API}/program`]: () => ({ state }), [`PATCH ${API}/program`]: () => ({ state }) }
    render(<ExecutionSettings onClose={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Allowed numbers'), { target: { value: '+919876543210\n+919999999999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save numbers' }))
    await waitFor(() => expect(body('PATCH')).toEqual({ test_numbers: ['+919876543210', '+919999999999'] }))
  })
})
