import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

vi.mock('@/components/team-hub/MessageThread', () => ({ default: (p: any) => <div data-testid="thread">{p.channelId}:{p.title}</div> }))
import TeamHubChat from '@/components/team-hub/TeamHubChat'

describe('TeamHubChat', () => {
  it('asks to pick a conversation, then opens the chosen one and reports it', async () => {
    stubFetch([
      ['GET /api/t/channels/c1', { channel: { name: 'Asha' } }],
      ['GET /api/t/channels', { channels: [{ id: 'c1', kind: 'dm', name: 'Asha', unread: 0, lastMessage: null }] }],
      ['GET /api/t/members', { members: [], me: 'me' }],
    ])
    const onChannelChange = vi.fn()
    render(<TeamHubChat apiBase="/api/t" events={fakeEvents().events} onChannelChange={onChannelChange} />)
    expect(screen.getByText(/Pick a conversation/)).toBeTruthy()
    fireEvent.click(await screen.findByText('Asha'))
    expect(onChannelChange).toHaveBeenCalledWith('c1')
    expect((await screen.findByTestId('thread')).textContent).toBe('c1:Asha')
  })

  it('opens a deep-linked channel straight away', async () => {
    stubFetch([['GET /api/t/channels/c9', { channel: { name: 'Ops' } }], ['GET /api/t/members', { members: [], me: 'me' }], ['GET /api/t/channels', { channels: [] }]])
    render(<TeamHubChat apiBase="/api/t" events={fakeEvents().events} initialChannelId="c9" />)
    expect((await screen.findByTestId('thread')).textContent).toContain('c9')
  })
})
