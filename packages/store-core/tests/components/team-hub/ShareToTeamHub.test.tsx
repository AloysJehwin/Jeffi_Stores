import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, stubFetch } from './_setup'
beforeEach(() => {
  ;(globalThis as any).__toast = toastStub
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import ShareToTeamHub from '@/components/team-hub/ShareToTeamHub'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const record = { kind: 'order' as const, id: '11111111-1111-4111-8111-111111111111' }
const channels = [
  { id: 'c1', kind: 'dm', name: 'Asha Rao', members: [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha Rao' }] },
  { id: 'c2', kind: 'group', name: 'Ops', members: [] },
]
const members = [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha Rao' }, { adminId: 'a3', name: 'Dev Kumar' }]
const routes = (): [string, unknown, number?][] => [
  ['GET /api/admin/team-hub/channels', { channels }],
  ['GET /api/admin/team-hub/members', { members, me: 'me' }],
  ['POST /api/admin/team-hub/share', { channelId: 'c2', message: { id: 'm1' } }, 201],
]
const mount = (scopes: string[]) =>
  render(
    <AdminScopesProvider role="staff" scopes={scopes}>
      <ShareToTeamHub record={record} />
    </AdminScopesProvider>
  )

describe('ShareToTeamHub', () => {
  it('renders nothing without team_hub:write', () => {
    stubFetch(routes())
    const { container } = mount(['team_hub:read'])
    expect(container.firstChild).toBeNull()
    expect(screen.queryByRole('button', { name: 'Share to Team hub' })).toBeNull()
  })

  it('opens a popover, offers chats then people without a chat, and posts the share', async () => {
    const calls = stubFetch(routes())
    mount(['team_hub:write'])
    fireEvent.click(screen.getByRole('button', { name: 'Share to Team hub' }))
    expect(screen.getByRole('dialog', { name: 'Share to Team hub' })).toBeTruthy()
    const select = screen.getByRole('combobox', { name: 'Send to' })
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/members'))).toBe(true))
    await waitFor(() => expect(select.textContent).toContain('Choose'))
    fireEvent.click(select)
    expect(await screen.findByRole('option', { name: 'Ops' })).toBeTruthy()
    expect(screen.getAllByRole('option', { name: 'Asha Rao' })).toHaveLength(1)
    expect(screen.getByRole('option', { name: 'Dev Kumar' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Me' })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: 'Ops' }))
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: ' please look ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(toastStub.success).toHaveBeenCalledWith('Shared with Ops', expect.objectContaining({ action: expect.objectContaining({ label: 'Open chat' }) })))
    expect(calls.at(-1)!.body).toEqual({ record, channelId: 'c2', note: 'please look' })
    expect(screen.queryByRole('dialog', { name: 'Share to Team hub' })).toBeNull()
  })

  it('sends to a person without a chat by admin id', async () => {
    const calls = stubFetch(routes())
    mount(['team_hub:write'])
    fireEvent.click(screen.getByRole('button', { name: 'Share to Team hub' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/members'))).toBe(true))
    fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Dev Kumar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/admin/team-hub/share'))
    expect(calls.at(-1)!.body).toEqual({ record, adminId: 'a3' })
  })

  it('closes on Escape and on an outside click, and keeps Send off until a target is chosen', () => {
    stubFetch(routes())
    mount(['team_hub:write'])
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Share to Team hub' }))
    open()
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    open()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the server error', async () => {
    stubFetch([...routes().slice(0, 2), ['POST /api/admin/team-hub/share', { error: "You can't share that record" }, 403]])
    mount(['team_hub:write'])
    fireEvent.click(screen.getByRole('button', { name: 'Share to Team hub' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Ops' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith("You can't share that record"))
  })
})
