import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/agent/logs',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/admin/kit/list-filters', async orig => ({ ...(await orig<any>()), ListFilters: () => <div>filters</div> }))

import AgentLogsPage from '@admin/app/(admin)/admin/agent/logs/page'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'

const message = {
  id: 'm1',
  conversation_id: 'c1',
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  tool_calls: [
    { tool: 'list_orders', input: {}, output: 'ok' },
    { tool: 'refund_order', input: {}, output: 'denied', isError: true },
  ],
  admin_first_name: 'Asha',
  admin_last_name: 'Rao',
  admin_username: null,
}
const page = (ui: ReactNode = <AgentLogsPage />) => render(asAdmin(ui))

describe('AgentLogsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ messages: [message], total: 1, window: { days: 30 } }) })))
  })

  it("shows each run's tool count, errors, time, who ran it and the tools", async () => {
    page()
    expect(await screen.findByText('list_orders, refund_order')).toBeInTheDocument()
    expect(screen.getByText(/Asha Rao/)).toBeInTheDocument()
    expect(screen.getByText(/1 error/)).toBeInTheDocument()
    expect(screen.getByText('5m ago')).toBeInTheDocument()
  })

  it("shows or hides a run's details by the person's columns", async () => {
    page(
      <ListColumnsProvider initial={{ choices: { 'agent.actions': ['errors', 'time', '-by', '-tools'] }, meta: {} }}>
        <AgentLogsPage />
      </ListColumnsProvider>
    )
    expect(await screen.findByText(/1 error/)).toBeInTheDocument()
    expect(screen.queryByText('list_orders, refund_order')).not.toBeInTheDocument()
    expect(screen.queryByText(/Asha Rao/)).not.toBeInTheDocument()
    expect(screen.getByText('5m ago')).toBeInTheDocument()
  })
})
