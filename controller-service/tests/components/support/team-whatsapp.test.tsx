import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import TeamWaInbox from '@controller/components/controller/support/TeamWaInbox'
import TeamWaThread from '@controller/components/controller/support/TeamWaThread'
import TeamWaContact from '@controller/components/controller/support/TeamWaContact'
import TeamWaMessageRow from '@controller/components/controller/support/TeamWaMessageRow'
import SupportTabs from '@controller/components/controller/support/SupportTabs'
import type { TeamWaContactPane, TeamWaConversation } from '@controller/lib/team-whatsapp/types'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const conv = (o: Partial<TeamWaConversation> = {}): TeamWaConversation => ({
  id: 'w1',
  phone: '+15550000001',
  contactId: 'k1',
  contactName: 'Ravi Kumar',
  businessName: 'Ravi Hardware',
  status: 'open',
  assigneeRole: 'support',
  assigneeId: null,
  assigneeName: null,
  handoffReason: 'Wants a demo',
  handoffAt: new Date().toISOString(),
  takenOverAt: null,
  takenOverBy: null,
  takenOverByName: null,
  waWindowOpen: false,
  waWindowExpiresAt: null,
  block: null,
  unread: 1,
  lastMessageAt: new Date().toISOString(),
  lastPreview: 'Can you call me?',
  createdAt: new Date().toISOString(),
  ...o,
})

const pane: TeamWaContactPane = {
  contactId: 'k1',
  businessName: 'Ravi Hardware',
  ownerName: 'Ravi Kumar',
  category: 'Hardware',
  city: 'Chennai',
  language: 'ta',
  status: 'interested',
  consentWhatsappAt: '2026-12-20T10:00:00Z',
  optedOutAt: null,
  flags: { interested: true },
  lastCall: { id: 'call1', startedAt: '2026-12-20T09:00:00Z', durationS: 95, outcome: 'interested', summary: 'Asked for a callback', transcript: [{ role: 'agent', text: 'Hello' }, { role: 'user', text: 'Hi' }] },
  showcase: { siteId: 's1', url: 'https://ravi.example.com' },
  href: '/outreach/contacts/k1',
}

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
let status = { bound: false, number: null as string | null, provider: null, pending: false, bindHref: '/providers/numbers#team' }
let detail = conv()
const msg = (o: Record<string, unknown>) => ({ conversationId: 'w1', direction: 'in', kind: 'text', templateSlug: null, media: null, status: 'received', error: null, authorId: null, authorName: null, sender: 'customer', workflowId: null, workflowName: null, runId: null, runHref: null, call: null, createdAt: new Date().toISOString(), ...o })
let messages: Record<string, unknown>[] = []

beforeEach(() => {
  status = { bound: false, number: null, provider: null, pending: false, bindHref: '/providers/numbers#team' }
  detail = conv()
  messages = [msg({ id: 'm1', body: 'Can you call me?' })]
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/status')) return json(status)
    if (url.includes('/team-whatsapp/conversations?')) return json({ conversations: [conv()], nextCursor: null, counts: { open: 1 } })
    if (url.includes('/conversations?')) return json({ conversations: [], nextCursor: null, counts: {} })
    if (url.includes('/messages?')) return json({ messages, hasMore: false, nextCursor: null })
    if (url.endsWith('/members')) return json({ members: [{ id: 'u2', name: 'Meena', role: 'support' }] })
    if (/\/conversations\/w1$/.test(url)) {
      if (init?.method === 'PATCH' && JSON.parse(String(init.body)).takeover === true) detail = conv({ unread: 0, takenOverAt: new Date().toISOString(), takenOverBy: 'u1', takenOverByName: 'Me' })
      return json(init?.method === 'PATCH' ? { conversation: detail } : { conversation: detail, contact: pane })
    }
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('TeamWaInbox', () => {
  it('lists chats and says when no Team number is bound, linking to Providers → Numbers', async () => {
    render(<TeamWaInbox me="u1" meName="Me" />)
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy()
    expect(await screen.findByText(/No Team WhatsApp number is bound/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Bind one in Providers → Numbers' }).getAttribute('href')).toBe('/providers/numbers#team')
    expect(screen.getByText('Support')).toBeTruthy()
  })

  it('shows the bound number instead of the warning', async () => {
    status = { ...status, bound: true, number: '+15550009999' }
    render(<TeamWaInbox me="u1" meName="Me" />)
    expect(await screen.findByText('From +15550009999')).toBeTruthy()
    expect(screen.queryByText(/No Team WhatsApp number is bound/)).toBeNull()
  })
})

describe('TeamWaThread', () => {
  it('loads the chat, marks it read and explains the template outside the 24-hour window', async () => {
    const onChange = vi.fn()
    render(<TeamWaThread conversationId="w1" me="u1" meName="Me" onChange={onChange} onClose={vi.fn()} />)
    expect(await screen.findByText('Can you call me?')).toBeTruthy()
    expect(screen.getByText(/approved support reply template/)).toBeTruthy()
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }), pane)
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => /\/conversations\/w1$/.test(u) && i?.method === 'PATCH')).toBe(true))
    expect((screen.getByRole('button', { name: /Attach/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('tags who sent each message, shows AI calls and lets the team take over and hand back', async () => {
    detail = conv({ unread: 0 })
    messages = [
      msg({ id: 'm0', kind: 'call', direction: 'out', sender: 'ai', body: 'Interested in a website', callId: 'call1', call: { id: 'call1', durationS: 95, outcome: 'interested', flags: { wants_demo: true }, href: '/outreach/calls/call1' } }),
      msg({ id: 'm1', direction: 'out', kind: 'template', body: 'Your preview is ready', sender: 'workflow', workflowId: 'wf1', workflowName: 'Showcase offer', runId: 'r1', runHref: '/workflows/wf1/runs/r1', status: 'delivered' }),
      msg({ id: 'm2', body: 'Looks good' }),
    ]
    render(<TeamWaThread conversationId="w1" me="u1" meName="Me" onChange={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText('Your preview is ready')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Workflow · Showcase offer' }).getAttribute('href')).toBe('/workflows/wf1/runs/r1')
    expect(screen.getByText('AI call')).toBeTruthy()
    expect(screen.getByText('Wants demo')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Transcript' }).getAttribute('href')).toBe('/outreach/calls/call1')
    expect(screen.getByText(/A workflow runs this lead/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Take over/ }))
    expect(await screen.findByText(/You took over/)).toBeTruthy()
    expect(fetchMock.mock.calls.some(([u, i]) => /\/conversations\/w1$/.test(u) && i?.method === 'PATCH' && JSON.parse(String(i.body)).takeover === true)).toBe(true)
    expect(screen.getByRole('button', { name: /Hand back to workflow/ })).toBeTruthy()
  })

  it('allows only notes when the person has not consented', async () => {
    detail = conv({ block: 'no_consent', unread: 0 })
    render(<TeamWaThread conversationId="w1" me="u1" meName="Me" onChange={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText(/hasn't agreed to WhatsApp messages/)).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('TeamWaMessageRow', () => {
  it('tags a team member, marks a failed send and shows a system line plainly', () => {
    const { rerender } = render(<TeamWaMessageRow me="u1" m={msg({ id: 'x1', direction: 'out', body: 'On it', sender: 'team', authorId: 'u2', authorName: 'Meena', status: 'failed', error: 'send_failed' }) as any} />)
    expect(screen.getByText('Meena')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('send_failed')
    rerender(<TeamWaMessageRow me="u1" m={msg({ id: 'x2', direction: 'out', kind: 'system', body: 'Me took over from the workflow', sender: 'system' }) as any} />)
    expect(screen.getByText('Me took over from the workflow')).toBeTruthy()
  })
})

describe('TeamWaContact', () => {
  it('shows consent, the last call and links to the contact and Showcase site', () => {
    render(<TeamWaContact conv={conv()} contact={pane} onClose={vi.fn()} />)
    expect(screen.getByText(/Agreed on/)).toBeTruthy()
    expect(screen.getByText('Asked for a callback')).toBeTruthy()
    expect(screen.getByText('Transcript (2 turns)')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open contact' }).getAttribute('href')).toBe('/outreach/contacts/k1')
    expect(screen.getByRole('link', { name: /Showcase site/ }).getAttribute('href')).toBe('https://ravi.example.com')
  })

  it('says when no outreach contact is linked', () => {
    render(<TeamWaContact conv={conv({ contactId: null })} contact={null} onClose={vi.fn()} />)
    expect(screen.getByText('No outreach contact is linked to this chat.')).toBeTruthy()
  })
})

describe('SupportTabs → Team WhatsApp', () => {
  it('opens the Team WhatsApp inbox and keeps ?tab=team in the URL', async () => {
    render(<SupportTabs me="u1" meName="Me" initialTab="team" />)
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Store owners' }))
    expect(window.location.search).not.toContain('tab=')
  })
})
