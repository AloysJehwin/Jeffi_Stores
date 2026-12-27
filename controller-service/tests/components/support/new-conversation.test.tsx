import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import NewConversation from '@controller/components/controller/support/NewConversation'
import { resetTemplateCache } from '@/components/admin/support/templates'
import type { StartTarget } from '@controller/lib/owner-support/inbox-types'
import { TEMPLATES, startTarget } from './support-fixtures'

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const START = '/api/admin/ecom/support/start'
const starts = () => fetchMock.mock.calls.filter(([u, i]) => u === START && i?.method === 'POST').map(([, i]) => JSON.parse(String(i.body)))
const fetched = (url: string) => fetchMock.mock.calls.some(([u]) => String(u) === url)

let targets: StartTarget[]
let startAnswer: () => Response
const onClose = vi.fn()
const onStarted = vi.fn()

beforeEach(() => {
  resetTemplateCache()
  targets = []
  startAnswer = () => json({ id: 'c-new' }, 201)
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/admin/ecom/support/templates?number=')) return json({ provider: 'meta', templates: TEMPLATES })
    if (url.startsWith(`${START}?q=`)) return json({ targets })
    if (url === START && init?.method === 'POST') return startAnswer()
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () => render(<NewConversation open onClose={onClose} onStarted={onStarted} />)
const to = () => screen.getByRole('combobox', { name: 'To' })
const search = (text: string) => fireEvent.change(to(), { target: { value: text } })
/** Searches, waits for the owner's row and picks it. */
const pickOwner = async () => {
  search('Test')
  fireEvent.click(within(await screen.findByRole('option', { name: /Test Owner/ })).getByRole('button'))
}
const pickTemplate = async (name: string) => {
  fireEvent.focus(await screen.findByLabelText('Search templates'))
  fireEvent.click(await screen.findByText(name))
}
const sendTemplate = () => screen.getByText('Send template').closest('button') as HTMLButtonElement

describe('NewConversation', () => {
  it('writes to a typed number only once they agreed, and sends that consent', async () => {
    show()
    expect(screen.getByRole('dialog', { name: 'New conversation' })).toBeTruthy()
    search('+15555550123')
    fireEvent.click(within(await screen.findByRole('option', { name: /Write to \+15555550123/ })).getByRole('button'))
    const consent = screen.getByRole('switch', { name: 'They agreed to be written to' })
    expect(consent.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Goes out from the Team WhatsApp number')).toBeTruthy()
    expect(screen.getByText('Confirm they agreed before sending.')).toBeTruthy()
    await pickTemplate('Thanks note')
    expect(sendTemplate().disabled).toBe(true)
    fireEvent.click(consent)
    expect(consent.getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText('Confirm they agreed before sending.')).toBeNull()
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('c-new'))
    expect(starts()).toEqual([{ to: { kind: 'phone', phone: '+15555550123', name: null, consent: true }, channel: 'whatsapp', template: { slug: 'support/thanks', variables: {} } }])
    expect(fetched('/api/admin/ecom/support/templates?number=team')).toBe(true)
    expect(onClose).toHaveBeenCalled()
  })

  it('writes to a lead with no agreement on file once a member confirms it', async () => {
    targets = [{ kind: 'lead', id: 'l1', name: 'Quiet Lead', store: 'Quiet Shop', phone: '+15555550177', email: null, existingId: null, whatsapp: { number: 'team', refusal: 'no_consent', marketing: false } }]
    show()
    search('Quiet')
    fireEvent.click(within(await screen.findByRole('option', { name: /Quiet Lead/ })).getByRole('button'))
    expect(screen.queryByRole('status')).toBeNull()
    await pickTemplate('Thanks note')
    expect(sendTemplate().disabled).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: 'They agreed to be written to' }))
    fireEvent.click(sendTemplate())
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('c-new'))
    expect(starts()).toEqual([{ to: { kind: 'lead', id: 'l1', consent: true }, channel: 'whatsapp', template: { slug: 'support/thanks', variables: {} } }])
  })

  it('opens the conversation a person already has instead of starting another', async () => {
    targets = [startTarget({ existingId: 'c-old' })]
    show()
    search('Test')
    const row = await screen.findByRole('option', { name: /Test Owner/ })
    expect(within(row).getByText('In Support')).toBeTruthy()
    expect(within(row).getByText('Store owner')).toBeTruthy()
    expect(fetched(`${START}?q=Test`)).toBe(true)
    // Escape closes the list, not the dialog.
    fireEvent.keyDown(to(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(to())
    fireEvent.click(within(screen.getByRole('option', { name: /Test Owner/ })).getByRole('button'))
    expect(screen.getByText('They already have a conversation in Support.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open conversation' }))
    expect(onStarted).toHaveBeenCalledWith('c-old')
    expect(onClose).toHaveBeenCalled()
    expect(starts()).toEqual([])
  })

  it('says why the server refused a template to an owner', async () => {
    targets = [startTarget()]
    startAnswer = () => json({ code: 'opted_out' }, 409)
    show()
    await pickOwner()
    expect(screen.getByText('Goes out from the ecom number')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
    await pickTemplate('Follow up')
    expect((screen.getByLabelText('Variable 1') as HTMLInputElement).value).toBe('Test')
    fireEvent.click(sendTemplate())
    expect((await screen.findByRole('alert')).textContent).toBe('They opted out of WhatsApp messages. Add a note or pick another channel.')
    expect(starts()).toEqual([{ to: { kind: 'owner', id: 'o1' }, channel: 'whatsapp', template: { slug: 'support/follow', variables: { customer_name: 'Test' } } }])
    expect(fetched('/api/admin/ecom/support/templates?number=ecom')).toBe(true)
    expect(onStarted).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('starts on email when WhatsApp cannot reach an owner', async () => {
    targets = [startTarget({ phone: null, whatsapp: null })]
    show()
    await pickOwner()
    const channels = screen.getByRole('group', { name: 'Channel' })
    expect(within(channels).getByRole('button', { name: 'Email' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(channels).getByRole('button', { name: 'WhatsApp' }))
    expect(screen.getByRole('status').textContent).toBe("There's no phone number for this person.")
    fireEvent.click(within(channels).getByRole('button', { name: 'Email' }))
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: ' Your store ' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'It is live again.' } })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('c-new'))
    expect(starts()).toEqual([{ to: { kind: 'owner', id: 'o1' }, channel: 'email', subject: 'Your store', body: 'It is live again.' }])
    expect(onClose).toHaveBeenCalled()
  })
})
