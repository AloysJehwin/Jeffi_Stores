import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import MembersDirectory from '@/components/team-hub/MembersDirectory'

const members = [
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: false, lastSeenAt: null },
]

describe('MembersDirectory', () => {
  it('lists members with presence, no Message button for yourself', async () => {
    stubFetch([['GET /api/t/members', { members, me: 'me' }]])
    render(<MembersDirectory apiBase="/api/t" events={fakeEvents().events} />)
    expect(await screen.findByText('Asha Rao')).toBeTruthy()
    expect(screen.getByText(/me@x.co - Online/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Message' })).toHaveLength(1)
  })

  it('filters by search and updates presence from a frame', async () => {
    stubFetch([['GET /api/t/members', { members, me: 'me' }]])
    const ev = fakeEvents()
    render(<MembersDirectory apiBase="/api/t" events={ev.events} />)
    await screen.findByText('Asha Rao')
    ev.emit({ type: 'presence', adminId: 'a2', online: true })
    expect(await screen.findByText(/asha@x.co - Online/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search members'), { target: { value: 'zzz' } })
    expect(screen.getByText('No members match.')).toBeTruthy()
  })

  it('opens a DM and reports its channel', async () => {
    const calls = stubFetch([['GET /api/t/members', { members, me: 'me' }], ['POST /api/t/channels', { channelId: 'dm1' }]])
    const onOpenChat = vi.fn()
    render(<MembersDirectory apiBase="/api/t" events={fakeEvents().events} onOpenChat={onOpenChat} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Message' }))
    await waitFor(() => expect(onOpenChat).toHaveBeenCalledWith('dm1'))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ kind: 'dm', memberId: 'a2' })
  })
})
