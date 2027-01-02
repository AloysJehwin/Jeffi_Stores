import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ scopes: ['collab:write'] as string[], toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/contexts/AdminScopesContext', async orig => ({ ...(await orig<any>()), useCanWrite: (area: string) => h.scopes.includes(`${area}:write`) }))
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => h.toast }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ options, value, onChange, ariaLabel }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="" />
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import SlackButton from '@controller/components/slack/SlackButton'
import SlackIcon from '@controller/components/slack/SlackIcon'
import SlackPanel from '@controller/app/(controller)/controller/team/SlackPanel'

const calls: { url: string; method: string; body: any }[] = []
let status: any
beforeEach(() => {
  calls.length = 0
  h.scopes = ['collab:write']
  h.toast.success.mockReset()
  status = { connected: true, workspace: 'Jeffi team', bot: 'b', channel: { id: 'C1', name: 'team' }, connectedBy: 'Asha', connectedAt: '2027-01-02T08:00:00Z' }
  window.history.replaceState(null, '', '/workflows/executions/e1?tab=runs')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
    const channels = [{ id: 'C1', name: 'team', private: false }, { id: 'C2', name: 'alerts', private: false }]
    return new Response(JSON.stringify(url.endsWith('/team/slack') ? status : init.method === 'POST' ? { channel: 'C2', link: null } : { status, channels: status.connected ? channels : [] }))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (ui: React.ReactNode) =>
  render(
    <div className="admin-shell">
      <main>
        <h1>Executions</h1>
        <div data-share-root=""><h2>Progress</h2><dl><dt>Failed</dt><dd>1</dd></dl>{ui}</div>
      </main>
    </div>
  )

describe('SlackButton', () => {
  it('sends the execution with its figures to the channel picked', async () => {
    page(<SlackButton title="Welcome calls: Completed" />)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Slack' }))
    fireEvent.change(await screen.findByRole('combobox', { name: 'Channel' }), { target: { value: 'C2' } })
    expect(screen.getByText('Failed: 1')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Look at this' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith('Sent to #alerts', undefined))
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { channelId: 'C2', title: 'Welcome calls: Completed', path: '/workflows/executions/e1?tab=runs', note: 'Look at this', details: [{ heading: 'Progress', facts: [['Failed', '1']] }] } })
  })

  it('sends only the link when the details are switched off, and never the details of a page with secrets', async () => {
    window.history.replaceState(null, '', '/team/dev-credentials')
    page(<SlackButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Slack' }))
    await screen.findByRole('combobox', { name: 'Channel' })
    expect(screen.queryByText('Failed: 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(calls.at(-1)?.method).toBe('POST'))
    expect(calls.at(-1)!.body).toEqual({ channelId: 'C1', title: 'Executions', path: '/team/dev-credentials' })
  })

  it('leads an administrator to the connection, and tells the others to ask', async () => {
    status = { connected: false }
    page(<SlackButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Slack' }))
    expect(await screen.findByText(/An administrator connects it/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Connect Slack' })).toBeNull()
    cleanup()
    h.scopes.push('team:write')
    page(<SlackButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Slack' }))
    expect((await screen.findByRole('link', { name: 'Connect Slack' })).getAttribute('href')).toBe('/team?tab=slack')
  })

  it('names a detail page without a main heading after its card, not after the site', async () => {
    render(<div className="admin-shell"><main><section><h2>Welcome calls</h2></section></main><SlackButton variant="bar" /></div>)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Slack' }))
    expect(await screen.findByTitle('Welcome calls')).toBeTruthy()
  })

  it('stays away from people who may not write in Team hub', () => {
    h.scopes = []
    page(<SlackButton />)
    expect(screen.queryByRole('button', { name: 'Send to Slack' })).toBeNull()
  })
})

it('draws the mark for the eye only: the button carries the name', () => {
  const { container } = render(<SlackIcon className="h-5 w-5" />)
  expect(container.querySelector('svg.h-5')?.getAttribute('aria-hidden')).toBe('true')
})

describe('SlackPanel', () => {
  const off = { connected: false, workspace: null, bot: null, channel: null, connectedBy: null, connectedAt: null }

  it('connects with the token from the prepared app', async () => {
    h.scopes = ['team:write']
    render(<SlackPanel initial={off} />)
    expect(screen.getByRole('link', { name: /Create the app/ }).getAttribute('href')).toMatch(/^https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=/)
    fireEvent.change(screen.getByLabelText('Bot token'), { target: { value: 'xoxb-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect Slack' }))
    expect(await screen.findByText('Jeffi team')).toBeTruthy()
    expect(calls[0]).toMatchObject({ url: '/api/controller/team/slack', method: 'PUT', body: { token: 'xoxb-1' } })
  })

  it('sets the usual channel, sends a test, and asks before it disconnects', async () => {
    h.scopes = ['team:write']
    render(<SlackPanel initial={status} />)
    const channel = screen.getByRole('combobox', { name: 'Usual channel' })
    fireEvent.focus(channel)
    await screen.findByRole('option', { name: '#alerts' })
    fireEvent.change(channel, { target: { value: 'C2' } })
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'PUT', body: { channelId: 'C2' } }))
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }))
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ url: '/api/controller/team-hub/slack', method: 'POST' }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Disconnect' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(calls.at(-1)!.method).not.toBe('DELETE')
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' }).at(-1)!)
    await waitFor(() => expect(calls.at(-1)!.method).toBe('DELETE'))
  })

  it('only shows who connected it to people who may not change it', () => {
    h.scopes = []
    render(<SlackPanel initial={status} />)
    expect(screen.getByText('Jeffi team')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
  })
})
