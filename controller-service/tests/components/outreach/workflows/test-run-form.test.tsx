import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/ui/Select', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { 'aria-label'?: string })['aria-label']} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import TestRunForm from '@controller/components/outreach/workflows/TestRunForm'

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

const API = '/api/admin/ecom/outreach'
const FIELDS = [
  { path: 'phone', label: 'Phone', required: true, source: 'contact' },
  { path: 'contact.business_name', label: 'Business name', required: true, source: 'contact' },
  { path: 'contact.city', label: 'City', required: false, source: 'contact' },
  { path: 'trigger.data.order_id', label: 'Order id', required: true, source: 'trigger' },
]

describe('TestRunForm', () => {
  it('renders every field the run needs, marks the required ones, and carries the test-number note', async () => {
    routes = {
      [`GET ${API}/workflows/w1/runs/inputs`]: () => ({ fields: FIELDS }),
      [`GET ${API}/program`]: () => ({ state: { test_numbers: ['+919876543210'] } }),
    }
    render(<TestRunForm workflowId="w1" audience="lead" />)
    for (const f of FIELDS) expect(await screen.findByLabelText(f.label)).toBeTruthy()
    expect(screen.getAllByText('Required')).toHaveLength(3)
    expect(screen.getByText(/only to one of the program's test numbers/)).toBeTruthy()
    expect(calls.some(c => c.url.endsWith('program?program=showcase-offer'))).toBe(true)
  })

  it('stays disabled until every required field is filled, then posts the test with contact and trigger data', async () => {
    routes = {
      [`GET ${API}/workflows/w1/runs/inputs`]: () => ({ fields: FIELDS }),
      [`GET ${API}/program`]: () => ({ state: { test_numbers: ['+919876543210'] } }),
      [`POST ${API}/workflows/w1/runs`]: () => ({ run: { id: 'r1' } }),
    }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" audience="shopper" onStarted={onStarted} />)
    const btn = (await screen.findByRole('button', { name: 'Start test run' })) as HTMLButtonElement
    await waitFor(() => expect((screen.getByLabelText('Phone') as HTMLSelectElement).value).toBe('+919876543210'))
    expect(btn.disabled).toBe(true)
    expect(screen.getByText(/Fill in: contact.business_name, trigger.data.order_id/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Business name'), { target: { value: 'Acme' } })
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Order id'), { target: { value: '1001' } })
    expect(btn.disabled).toBe(false)
    fireEvent.click(btn)
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('r1'))
    const post = calls.find(c => c.init?.method === 'POST')!
    expect(JSON.parse(post.init!.body as string)).toEqual({ test: { phone: '+919876543210', contact: { business_name: 'Acme' }, triggerData: { order_id: '1001' } } })
    expect(calls.some(c => c.url.endsWith('program?program=store'))).toBe(true)
  })

  it('shows the API refusal and does not report a start', async () => {
    routes = {
      [`GET ${API}/workflows/w1/runs/inputs`]: () => ({ fields: [FIELDS[0]] }),
      [`GET ${API}/program`]: () => ({ state: { test_numbers: ['+919876543210'] } }),
      [`POST ${API}/workflows/w1/runs`]: () => ({ error: 'A test run only goes to one of the program\'s test numbers' }),
    }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" onStarted={onStarted} />)
    const btn = (await screen.findByRole('button', { name: 'Start test run' })) as HTMLButtonElement
    await waitFor(() => expect(btn.disabled).toBe(false))
    fireEvent.click(btn)
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(onStarted).not.toHaveBeenCalled()
  })
})
