import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import PersonComposer from '@controller/components/controller/support/PersonComposer'
import { resetTemplateCache } from '@/components/admin/support/templates'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import { TEMPLATES, channelState, fromOwner, fromTeam, leadPerson, ownerMsg, personDetail, teamMsg } from './support-fixtures'

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const posts = (re: RegExp) => fetchMock.mock.calls.filter(([u, i]) => re.test(String(u)) && i?.method === 'POST').map(([, i]) => JSON.parse(String(i.body)))
const fetched = (url: string) => fetchMock.mock.calls.some(([u]) => String(u) === url)

let replyAnswer: () => Response
const onPending = vi.fn()
const onSettled = vi.fn()

beforeEach(() => {
  resetTemplateCache()
  replyAnswer = () => json({ message: fromOwner(ownerMsg({ id: 'srv1', sender: 'admin', body: 'Sent text', status: 'sent' })), person: personDetail() }, 201)
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/admin/ecom/support/templates?number=')) return json({ provider: 'meta', templates: TEMPLATES })
    if (/\/people\/[^/]+\/messages$/.test(url) && init?.method === 'POST') return replyAnswer()
    if (/\/people\/[^/]+\/template$/.test(url) && init?.method === 'POST') {
      return json({ message: fromTeam(teamMsg({ id: 'srv-t', direction: 'out', kind: 'template', sender: 'team', body: 'Hi Lead, any news on your order?', status: 'sent' })), person: leadPerson() }, 201)
    }
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (person: PersonDetail, view: 'all' | 'chat' | 'whatsapp' | 'email' = 'all') =>
  render(<PersonComposer person={person} view={view} me="u1" meName="Test Agent" lastInbound="Hello" onPending={onPending} onSettled={onSettled} />)
const reply = () => screen.getByLabelText('Reply') as HTMLTextAreaElement
const sendTemplate = () => screen.getByText('Send template').closest('button') as HTMLButtonElement

describe('PersonComposer', () => {
  it('turns the reply into the language they write in before it goes', async () => {
    let answer = json({ text: 'मैं लॉग देख रहा हूँ', same: false })
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => (/\/people\/c1\/translate$/.test(String(input)) && init?.method === 'POST' ? answer : json({})))
    render(<PersonComposer person={personDetail({ channels: [channelState('chat')], replyChannel: 'chat' })} view="all" me="u1" meName="Test Agent" lastInbound="Hello" lang="en" theirLang="hi" onPending={onPending} onSettled={onSettled} />)
    expect(screen.queryByRole('button', { name: 'Translate to Hindi' })).toBeNull()
    fireEvent.change(reply(), { target: { value: 'I am checking the logs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Translate to Hindi' }))
    await waitFor(() => expect(reply().value).toBe('मैं लॉग देख रहा हूँ'))
    expect(posts(/\/people\/c1\/translate$/)).toEqual([{ lang: 'hi', text: 'I am checking the logs' }])
    answer = json({ code: 'wallet_empty' }, 402)
    fireEvent.click(screen.getByRole('button', { name: 'Translate to Hindi' }))
    expect(await screen.findByText('Could not translate the reply. Try again, or send it as it is.')).toBeTruthy()
    expect(reply().value).toBe('मैं लॉग देख रहा हूँ')
  })

  it('sends the reply to the channel picked in All', async () => {
    show(personDetail({ channels: [channelState('chat'), channelState('email')], replyChannel: 'chat' }))
    expect(screen.getByText('Reply goes to Help chat')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const menu = screen.getByRole('menu', { name: 'Choose where the reply goes' })
    expect(within(menu).getByRole('menuitemradio', { name: 'Help chat' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Email' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByText('Reply goes to Email')).toBeTruthy()
    fireEvent.change(reply(), { target: { value: 'Sending you the steps' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSettled).toHaveBeenCalled())
    expect(posts(/\/people\/c1\/messages$/)).toEqual([{ channel: 'email', body: 'Sending you the steps', kind: 'message' }])
    const temp = onPending.mock.calls[0][0]
    expect(temp).toEqual(expect.objectContaining({ channel: 'email', owner: expect.objectContaining({ sender: 'admin', status: 'sending', body: 'Sending you the steps', authorId: 'u1' }) }))
    expect(onSettled).toHaveBeenCalledWith(temp.id, expect.objectContaining({ id: 'srv1' }), expect.objectContaining({ id: 'c1' }))
    expect(reply().value).toBe('')
  })

  it('says why WhatsApp cannot reach them and still takes a note there', async () => {
    show(leadPerson({ channels: [channelState('whatsapp', { number: 'team', reachable: false, refusal: 'opted_out', windowOpen: false })], replyChannel: null }))
    expect(screen.getByRole('status').textContent).toBe('They opted out of WhatsApp messages. Add a note or pick another channel.')
    expect(screen.getByText('No channel can reach them right now. You can still add a note.')).toBeTruthy()
    expect(screen.queryByLabelText('Search templates')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    fireEvent.change(reply(), { target: { value: 'Called them instead' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(screen.getByRole('group', { name: 'Message type' })).getByRole('button', { name: 'Internal note' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Only the team sees notes.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(posts(/\/people\/w1\/messages$/)).toEqual([{ channel: 'whatsapp', body: 'Called them instead', kind: 'note' }]))
    expect(onPending).toHaveBeenCalledWith(expect.objectContaining({ owner: expect.objectContaining({ kind: 'note', status: 'internal' }) }))
  })

  it('a lead with no agreement on file: the templates show, and go out once a member confirms they agreed', async () => {
    const quiet = leadPerson({ channels: [channelState('whatsapp', { number: 'team', reachable: false, refusal: 'no_consent', windowOpen: false })], replyChannel: null })
    const { rerender } = show(quiet)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Reply goes to WhatsApp')).toBeTruthy()
    const agreed = () => screen.getByRole('switch', { name: 'They agreed to be written to' })
    expect(agreed().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Confirm they agreed before sending.')).toBeTruthy()
    fireEvent.focus(screen.getByLabelText('Search templates'))
    fireEvent.click(await screen.findByText('Follow up'))
    expect(sendTemplate().disabled).toBe(true)
    fireEvent.click(agreed())
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(posts(/\/people\/w1\/template$/)).toEqual([{ slug: 'support/follow', variables: { customer_name: 'Lead' }, consent: true }]))
    expect(onSettled).toHaveBeenCalledWith(null, expect.objectContaining({ id: 'srv-t' }), expect.objectContaining({ id: 'w1' }))
    // Another lead starts unconfirmed.
    rerender(<PersonComposer person={{ ...quiet, id: 'w2' }} view="all" me="u1" meName="Test Agent" lastInbound={null} onPending={onPending} onSettled={onSettled} />)
    expect(agreed().getAttribute('aria-checked')).toBe('false')
  })

  it("a lead's own words go out with the same confirmation, as the support reply template", async () => {
    show(leadPerson({ channels: [channelState('whatsapp', { number: 'team', reachable: false, refusal: 'no_consent', windowOpen: false })], replyChannel: null }), 'whatsapp')
    expect(((await screen.findByLabelText('Search templates')) as HTMLInputElement).value).toBe('Support reply')
    fireEvent.change(reply(), { target: { value: 'Your website is ready to look at' } })
    expect(sendTemplate().disabled).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: 'They agreed to be written to' }))
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(posts(/\/people\/w1\/messages$/)).toEqual([{ channel: 'whatsapp', body: 'Your website is ready to look at', kind: 'message', consent: true }]))
  })

  it('puts the text back and says why the server refused it', async () => {
    replyAnswer = () => json({ code: 'no_email' }, 409)
    show(personDetail({ channels: [channelState('email')], replyChannel: 'email' }))
    fireEvent.change(reply(), { target: { value: 'Your invoice is attached' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findByRole('alert')).textContent).toBe("There's no email address for this person.")
    await waitFor(() => expect(reply().value).toBe('Your invoice is attached'))
    expect(onSettled).toHaveBeenCalledWith(onPending.mock.calls[0][0].id, null)
  })

  it('outside the 24-hour window sends their words in the support reply template', async () => {
    show(personDetail({ phone: '+15555550123', channels: [channelState('whatsapp', { windowOpen: false })], replyChannel: 'whatsapp' }))
    expect(screen.getByText(/^From the ecom number they last wrote to · Outside WhatsApp's 24-hour window/)).toBeTruthy()
    expect(((await screen.findByLabelText('Search templates')) as HTMLInputElement).value).toBe('Support reply')
    expect(screen.queryByRole('button', { name: 'Write a message' })).toBeNull()
    fireEvent.change(reply(), { target: { value: 'Your refund is on its way' } })
    await waitFor(() => expect(screen.getByTestId('template-preview').textContent).toBe('Message from Support: Your refund is on its way'))
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(posts(/\/people\/c1\/messages$/)).toEqual([{ channel: 'whatsapp', body: 'Your refund is on its way', kind: 'message' }]))
    expect(fetched('/api/admin/ecom/support/templates?number=ecom')).toBe(true)
  })

  it('inside the window sends an approved template picked from Templates', async () => {
    show(leadPerson())
    expect(screen.getByText(/^From the Team WhatsApp number they last wrote to · Inside WhatsApp's 24-hour window/)).toBeTruthy()
    expect(screen.queryByLabelText('Search templates')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Templates' }))
    expect(screen.getByText('Send an approved WhatsApp template. Fill in its fields and check the preview.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Write a message' })).toBeTruthy()
    expect(screen.queryByLabelText('Reply')).toBeNull()
    fireEvent.focus(screen.getByLabelText('Search templates'))
    expect(await screen.findByText('A marketing template: they have to agree to marketing first.')).toBeTruthy()
    expect(screen.getByText('Sale offer').closest('[role="option"]')?.getAttribute('aria-disabled')).toBe('true')
    expect(screen.queryByText('Pending one')).toBeNull()
    fireEvent.click(screen.getByText('Follow up'))
    expect((screen.getByLabelText('Variable 1') as HTMLInputElement).value).toBe('Lead')
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(posts(/\/people\/w1\/template$/)).toEqual([{ slug: 'support/follow', variables: { customer_name: 'Lead' } }]))
    // Sent: back to the reply box.
    expect(await screen.findByLabelText('Reply')).toBeTruthy()
    expect(onSettled).toHaveBeenCalledWith(null, expect.objectContaining({ id: 'srv-t' }), expect.objectContaining({ id: 'w1' }))
    expect(fetched('/api/admin/ecom/support/templates?number=team')).toBe(true)
  })
})
