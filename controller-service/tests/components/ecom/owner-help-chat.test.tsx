import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import OwnerHelpChat from '@controller/components/ecom/OwnerHelpChat'
import { StoreRegionProvider } from '@controller/components/ecom/StoreRegion'
import type { HelpChatMessage } from '@controller/lib/owner-support/types'

const fetchMock = vi.fn<(...a: any[]) => any>()
const msg = (id: string, from: 'owner' | 'team', body: string, channel: HelpChatMessage['channel'] = 'chat'): HelpChatMessage => ({ id, from, body, channel, at: new Date().toISOString() })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const state = { messages: [] as HelpChatMessage[], post: null as null | ((body: { text: string }) => Response) }

const helpButton = () => screen.getByRole('button', { name: /^Help/ })
const open = async () => {
  fireEvent.click(helpButton())
  return (await screen.findByLabelText('Your message')) as HTMLTextAreaElement
}
const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST')

beforeEach(() => {
  window.localStorage.clear()
  state.messages = []
  state.post = null
  fetchMock.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string)
      if (state.post) return state.post(body)
      state.messages = [...state.messages, msg('m-new', 'owner', body.text)]
      return json(201, { conversationId: 'c1', status: 'open', messages: state.messages })
    }
    return json(200, { conversationId: 'c1', status: 'open', messages: state.messages })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('OwnerHelpChat', () => {
  it('opens with the heading, loads the thread and notes the channel', async () => {
    state.messages = [msg('m1', 'owner', 'My domain is down'), msg('m2', 'team', 'Looking now', 'whatsapp')]
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    const input = await open()
    expect(screen.getByText('Message the Jeffi team. We usually reply within a few hours.')).toBeTruthy()
    expect(await screen.findByText('Looking now')).toBeTruthy()
    expect(screen.getByText('My domain is down')).toBeTruthy()
    expect(screen.getByText(/via WhatsApp/)).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/support')
    expect(document.activeElement).toBe(input)
  })

  it("dates an older message on the store's clock", async () => {
    state.messages = [{ ...msg('m1', 'team', 'Fixed it'), at: '2026-10-05T02:00:00Z' }]
    render(
      <StoreRegionProvider zone="America/New_York">
        <OwnerHelpChat storeName="Latte Cafe" />
      </StoreRegionProvider>,
    )
    await open()
    expect(await screen.findByText(/4 Oct/)).toBeTruthy()
  })

  it('shows a prompt when there is no thread yet', async () => {
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    await open()
    expect(await screen.findByText(/Questions about Latte Cafe/)).toBeTruthy()
  })

  it('sends on Enter with {text}, but not on Shift+Enter', async () => {
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    const input = await open()
    await screen.findByText(/Questions about/)
    fireEvent.change(input, { target: { value: 'Hello team' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(posts()).toHaveLength(0)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0][0]).toBe('/api/ecom/support')
    expect(JSON.parse(posts()[0][1].body)).toEqual({ text: 'Hello team' })
    expect(await screen.findByText('Hello team')).toBeTruthy()
    expect(input.value).toBe('')
  })

  it('keeps the text and says so when sending fails', async () => {
    state.post = () => json(500, { error: 'boom' })
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    const input = await open()
    await screen.findByText(/Questions about/)
    fireEvent.change(input, { target: { value: 'Hello team' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't send. Try again.")
    expect(input.value).toBe('Hello team')
    expect(screen.queryByText('Hello team', { selector: 'p' })).toBeNull()
  })

  it('closes on Escape and returns focus to the button', async () => {
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    await open()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(helpButton())
  })

  it('shows an unread dot when the team replies while the panel is closed, and clears it on open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    state.messages = [msg('m1', 'team', 'Welcome!')]
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(screen.queryByTestId('help-unread')).toBeNull()

    state.messages = [...state.messages, msg('m2', 'team', 'Your domain is fixed')]
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(screen.getByTestId('help-unread')).toBeTruthy()

    await open()
    expect(await screen.findByText('Your domain is fixed')).toBeTruthy()
    expect(screen.queryByTestId('help-unread')).toBeNull()
  })

  it('polls every 15 seconds while open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<OwnerHelpChat storeName="Latte Cafe" />)
    await open()
    await screen.findByText(/Questions about/)
    const before = fetchMock.mock.calls.length
    state.messages = [msg('m9', 'team', 'Anything else?')]
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(before)
    expect(await screen.findByText('Anything else?')).toBeTruthy()
  })
})
