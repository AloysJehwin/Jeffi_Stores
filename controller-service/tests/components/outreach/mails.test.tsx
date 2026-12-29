import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ query: '', write: true }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/workflows/mails',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => nav.write }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, onChange, options }: { id?: string; value?: string; onChange?: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select id={id} value={value ?? ''} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { refusalOf } from '@controller/app/(controller)/controller/workflows/mails/mail-text'
import MailsClient from '@controller/app/(controller)/controller/workflows/mails/MailsClient'
import WriteMails from '@controller/app/(controller)/controller/workflows/mails/WriteMails'
import { MAIL_SETTINGS_API, MAIL_WORKFLOWS_API, MAILS_API, type MailDetail, type MailRow, type MailSettingsView, type MailWorkflow } from '@controller/lib/outreach/mail/model'
import { SHOPS_API, type ShopRow } from '@controller/lib/outreach/shops/model'

const PREVIEW = 'https://ecom.example/store-preview/abcdefghijklmnopqrstuv'
const mail = (o: Partial<MailRow> = {}): MailRow => ({
  id: 'm1', address: 'hello@malasilks.example', name: 'Mala Silks', country: 'US', state: 'draft', reason: null, test: false, sent: 0, steps: 2, lastAt: '2027-01-08T15:00:00.000Z', runId: 'r1', workflowId: 'w1', ...o,
})
const detail = (o: Partial<MailDetail> = {}): MailDetail => ({
  ...mail(), foundOn: 'openstreetmap.org', seenOn: null, previewUrl: PREVIEW, check: { role: true, free: false, mailHost: 'mx.malasilks.example', checkedAt: '2027-01-08T14:00:00.000Z' },
  mails: [
    { step: 0, subject: 'Your shop online', body: 'We made you a store.', afterDays: 0, dueAt: null, sentAt: null, error: null },
    { step: 1, subject: 'Your shop online', body: 'Did you see it?', afterDays: 4, dueAt: null, sentAt: null, error: null },
  ],
  foot: 'Asha\n12 Test Road, Chennai\n\n--\nNot for you? One click here: […]', answer: null, repliedAt: null, conversationId: null, createdAt: '2027-01-08T14:00:00.000Z', ...o,
})
const NEEDS: MailSettingsView['needs'] = ['mailbox', 'fromName', 'fromAddress', 'postalAddress']
const settings = (o: Partial<MailSettingsView> = {}): MailSettingsView => ({
  mode: 'draft', fromName: '', fromAddress: '', postalAddress: '', testAddresses: [], dailyLimit: 20, gapMinutes: 10, stopped: null, needs: NEEDS, sentToday: 0, ...o,
})

const calls: { method: string; url: string; body: any }[] = []
let rows: MailRow[] = []
let one: MailDetail
let how: MailSettingsView
let flows: MailWorkflow[] = []
let answer: { status: number; body: unknown } = { status: 200, body: {} }

// What was brought into view.
const shown: Element[] = []

beforeEach(() => {
  calls.length = 0
  shown.length = 0
  Element.prototype.scrollIntoView = function () {
    shown.push(this)
  }
  nav.query = ''
  nav.write = true
  rows = [mail()]
  one = detail()
  how = settings()
  flows = [{ id: 'w1', name: 'Store preview by email' }]
  answer = { status: 200, body: { changed: 1 } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const read = () => (url === MAIL_SETTINGS_API ? how : url === MAIL_WORKFLOWS_API ? { workflows: flows } : url === `${MAILS_API}/${one.id}` ? one : { rows, total: rows.length, page: 1, pageSize: 25 })
    const res = method === 'GET' ? { status: 200, body: read() } : answer
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const wrap = (ui: React.ReactNode) => render(<ToastProvider><ConfirmProvider>{ui}</ConfirmProvider></ToastProvider>)
const sent = (method: string) => calls.filter(c => c.method === method)
const lists = () => sent('GET').filter(c => c.url.startsWith(`${MAILS_API}?`))
const row = (name: string) => within(screen.getAllByText(name).map(e => e.closest('tr')).find(Boolean)!)
const dialog = () => within(screen.getByRole('dialog'))
const onPhone = () => vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList)
const read = async (name = 'Mala Silks') => {
  await screen.findAllByText(name)
  fireEvent.click(row(name).getByRole('button', { name: 'Read' }))
  return within(await screen.findByRole('dialog'))
}

describe('MailsClient', () => {
  it('says of each shop where its emails stand and why they ended', async () => {
    rows = [
      mail(), mail({ id: 'm2', name: 'Ravi Books', address: 'ravi@books.example', state: 'sent', sent: 1 }), mail({ id: 'm3', name: 'Paper Lane', state: 'stopped', reason: 'link', sent: 2 }),
      mail({ id: 'm4', name: 'Test Shop', state: 'stopped', reason: 'not_released', test: true }),
    ]
    wrap(<MailsClient />)
    await screen.findAllByText('Mala Silks')
    for (const [name, texts] of [
      ['Mala Silks', ['hello@malasilks.example', 'Draft', 'United States', '0 of 2 sent']], ['Ravi Books', ['Waiting for an answer', '1 of 2 sent']],
      ['Paper Lane', ['Stopped', 'They used the link to stop.']], ['Test Shop', ['Test', 'Nobody sent it within 30 days.']],
    ] as const) for (const text of texts) expect(row(name).getByText(text), `${name}: ${text}`).toBeTruthy()
    // One that ended is not stopped again.
    expect(row('Ravi Books').getByRole('button', { name: 'Stop' })).toBeTruthy()
    expect(row('Paper Lane').queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(row('Mala Silks').getByRole('link', { name: 'Open the workflow run' }).getAttribute('href')).toBe('/workflows/runs/r1')
    expect(await screen.findByText('Drafts only')).toBeTruthy()
    // Only shops that may get an email are offered.
    expect(screen.getAllByRole('link', { name: 'Choose shops' })[0].getAttribute('href')).toBe('/workflows/shops?way=mail%7Cmail_check')
  })

  it('asks the API for what the address filters by', async () => {
    nav.query = 'state=draft%7Csent&country=US&test=true&q=silk'
    wrap(<MailsClient />)
    await screen.findAllByText('Mala Silks')
    expect(Object.fromEntries(new URL(lists()[0].url, 'http://x').searchParams)).toEqual({ state: 'draft|sent', country: 'US', test: 'true', q: 'silk', page: '1' })
  })

  it('sends ticked drafts only after a question, and says why when it may not', async () => {
    rows = [mail(), mail({ id: 'm2', name: 'Ravi Books' })]
    wrap(<MailsClient />)
    await screen.findAllByText('Mala Silks')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const question = within(await screen.findByRole('dialog'))
    expect(question.getByText(/^These 2 emails go out one after another, with their follow-ups\. Nobody asked for them: read them first\.$/)).toBeTruthy()
    expect(sent('POST')).toHaveLength(0)
    answer = { status: 409, body: { error: 'x', code: 'off' } }
    fireEvent.click(question.getAllByRole('button').at(-1)!)
    expect(await screen.findByText(/^Sending is switched off\./)).toBeTruthy()
    expect(sent('POST')[0]).toEqual({ method: 'POST', url: MAILS_API, body: { action: 'release', ids: ['m1', 'm2'] } })
    expect(lists()).toHaveLength(1)
  })

  it('stops one after a question, and reads the list again', async () => {
    wrap(<MailsClient />)
    await screen.findAllByText('Mala Silks')
    fireEvent.click(row('Mala Silks').getByRole('button', { name: 'Stop' }))
    const question = within(await screen.findByRole('dialog'))
    expect(question.getByText('No further email goes to this shop.')).toBeTruthy()
    fireEvent.click(question.getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(sent('POST')[0]?.body).toEqual({ action: 'stop', ids: ['m1'] }))
    expect(await screen.findByText('1 email stopped')).toBeTruthy()
    await waitFor(() => expect(lists()).toHaveLength(2))
  })

  it('says how many went out today, and why sending stopped by itself until somebody starts it again', async () => {
    how = settings({ mode: 'live', needs: [], sentToday: 3 })
    const view = wrap(<MailsClient />)
    expect(await screen.findByText('Live: 3 of 20 in 24 hours')).toBeTruthy()
    view.unmount()
    how = settings({ mode: 'live', needs: [], stopped: { at: '2027-01-09T10:00:00.000Z', reason: 'complaints' } })
    wrap(<MailsClient />)
    expect((await screen.findByRole('status')).textContent).toContain('shops reported our emails as spam')
    answer = { status: 200, body: settings({ mode: 'live', needs: [] }) }
    fireEvent.click(screen.getByRole('button', { name: 'Start sending again' }))
    expect(await screen.findByText('Live: 0 of 20 in 24 hours')).toBeTruthy()
    expect(sent('PATCH')[0]).toEqual({ method: 'PATCH', url: MAIL_SETTINGS_API, body: { goOn: true } })
    expect(screen.queryByText(/reported our emails as spam/)).toBeNull()
  })

  it('only shows them to somebody who may not write', async () => {
    nav.write = false
    how = settings({ mode: 'live', stopped: { at: '2027-01-09T10:00:00.000Z', reason: 'bounces' } })
    wrap(<MailsClient />)
    const window = await read()
    await window.findByText('We made you a store.')
    for (const name of ['Send', 'Stop', 'Edit', 'Delete their data']) expect(window.queryByRole('button', { name }), name).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Choose shops' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start sending again' })).toBeNull()
  })
})

describe('reading the emails of one shop', () => {
  it('shows every word that goes out, what was checked and where the address was found', async () => {
    wrap(<MailsClient />)
    const window = await read()
    for (const text of [
      'Your shop online', 'We made you a store.', 'Did you see it?', 'First email', 'Follow-up 1', '4 days later, if nobody answered', 'openstreetmap.org', 'The shop’s shared address, checked on 8 Jan 2027',
    ]) expect(await window.findByText(text), text).toBeTruthy()
    expect(window.getByText(/12 Test Road, Chennai/)).toBeTruthy()
    // Staff who look at it are no visit.
    expect(window.getByRole('link', { name: 'Open their preview' }).getAttribute('href')).toBe(`${PREVIEW}#staff`)
  })

  it('sends the draft that was just read', async () => {
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent('POST')[0]?.body).toEqual({ action: 'release', ids: ['m1'] }))
    expect(await screen.findByText('1 email will go out')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('asks before it stops them, one window at a time', async () => {
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: 'Stop' }))
    expect(await screen.findByText('No further email goes to this shop.')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    expect(sent('POST')).toHaveLength(0)
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('POST')).toHaveLength(0)
  })

  it('takes new words for a draft, under one subject', async () => {
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: 'Edit' }))
    fireEvent.change(window.getByLabelText(/Subject/), { target: { value: 'A store for Mala Silks' } })
    fireEvent.keyDown(window.getByLabelText(/Subject/), { key: 'Enter' })
    expect(document.activeElement).toBe(window.getByLabelText(/First email/))
    fireEvent.change(window.getByLabelText(/Follow-up 1/), { target: { value: ' ' } })
    expect((window.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(window.getByLabelText(/Follow-up 1/), { target: { value: 'Shall we keep it?' } })
    answer = { status: 200, body: detail({ mails: detail().mails.map((m, i) => ({ ...m, subject: 'A store for Mala Silks', body: i ? 'Shall we keep it?' : m.body })) }) }
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    expect(await window.findByText('Shall we keep it?')).toBeTruthy()
    expect(sent('PATCH')[0]).toEqual({
      method: 'PATCH', url: `${MAILS_API}/m1`,
      body: { mails: [{ step: 0, subject: 'A store for Mala Silks', body: 'We made you a store.' }, { step: 1, subject: 'A store for Mala Silks', body: 'Shall we keep it?' }] },
    })
  })

  it('keeps the words that were typed when it was sent in the meantime', async () => {
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: 'Edit' }))
    fireEvent.change(window.getByLabelText(/Subject/), { target: { value: 'Another subject' } })
    answer = { status: 409, body: { error: 'x', code: 'not_draft' } }
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('This one was sent or stopped in the meantime.')).toBeTruthy()
    expect((window.getByLabelText(/Subject/) as HTMLInputElement).value).toBe('Another subject')
  })

  it('shows the answer with the way to the conversation, and changes nothing any more', async () => {
    rows = [mail({ state: 'replied', sent: 1 })]
    one = detail({
      state: 'replied', sent: 1, answer: 'Looks good.\nWhat does it cost?', repliedAt: '2027-01-10T09:00:00.000Z', conversationId: 'c1', check: null, seenOn: 'Contact page: “Write to us”',
      mails: [{ ...detail().mails[0], sentAt: '2027-01-09T15:00:00.000Z' }, { ...detail().mails[1], error: 'unconfirmed' }],
    })
    wrap(<MailsClient />)
    const window = await read()
    for (const text of ['Answer of 10 Jan 2027', 'Sent on 9 Jan 2027', /did not confirm this one/, 'Contact page: “Write to us”']) expect(await window.findByText(text), String(text)).toBeTruthy()
    expect(window.getByText(/What does it cost\?/)).toBeTruthy()
    expect(window.getByRole('link', { name: 'Open the conversation' }).getAttribute('href')).toBe('/support?c=c1')
    for (const name of ['Send', 'Stop', 'Edit']) expect(window.queryByRole('button', { name }), name).toBeNull()
  })

  it('says when old words were deleted, and tries again when it could not be read', async () => {
    one = detail({ state: 'no_answer', mails: [{ ...detail().mails[0], subject: '', body: '', sentAt: '2026-05-01T09:00:00.000Z' }] })
    vi.mocked(fetch).mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => how }) as Response)
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ rows, total: 1, page: 1, pageSize: 25 }) }) as Response)
      .mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({ error: 'x' }) }) as Response)
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: /try again|retry/i }))
    expect(await window.findByText('The words were deleted after 180 days.')).toBeTruthy()
  })

  it('deletes everything about a shop after a question', async () => {
    wrap(<MailsClient />)
    const window = await read()
    fireEvent.click(await window.findByRole('button', { name: 'Delete their data' }))
    const question = await screen.findByText(/^This deletes the emails to Mala Silks, its entry on the shop list and its previews\./)
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    expect(sent('DELETE')).toHaveLength(0)
    answer = { status: 200, body: { deleted: true } }
    fireEvent.click(within(question.closest('[role="dialog"]') as HTMLElement).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('DELETE')[0]?.url).toBe(`${MAILS_API}/m1`))
    expect(await screen.findByText('Their data is deleted')).toBeTruthy()
    await waitFor(() => expect(lists()).toHaveLength(2))
  })
})

describe('MailsClient on a phone', () => {
  it('is a card per shop: the box ticks it, the rest opens its emails', async () => {
    onPhone()
    rows = [mail({ state: 'stopped', reason: 'said_no', sent: 1 })]
    one = detail({ state: 'stopped', reason: 'said_no', sent: 1 })
    wrap(<MailsClient />)
    const card = within(await waitFor(() => screen.getByText('Mala Silks').closest('[data-list-card]') as HTMLElement))
    for (const text of ['Stopped', 'hello@malasilks.example', '1 of 2 sent · They want no emails.']) expect(card.getByText(text), text).toBeTruthy()
    fireEvent.click(card.getByRole('checkbox'))
    expect((card.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(card.getByRole('button'))
    expect(await within(await screen.findByRole('dialog')).findByText('We made you a store.')).toBeTruthy()
  })
})

describe('how emails go out', () => {
  const open = async () => {
    wrap(<MailsClient />)
    const button = (await screen.findAllByRole('button', { name: 'Settings' }))[0] as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
    return within(await screen.findByRole('dialog'))
  }

  it('saves test sending with its addresses, one per line', async () => {
    const window = await open()
    expect(window.getByText('Emails are written as drafts. Nothing goes out.')).toBeTruthy()
    fireEvent.click(window.getByRole('button', { name: 'Test' }))
    expect(window.getByText('Only emails to the test addresses go out.')).toBeTruthy()
    fireEvent.change(window.getByLabelText(/Test addresses/), { target: { value: 'one@test.example\n two@test.example ' } })
    answer = { status: 200, body: settings({ mode: 'test', testAddresses: ['one@test.example', 'two@test.example'] }) }
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('PATCH')[0]).toEqual({
      method: 'PATCH', url: MAIL_SETTINGS_API,
      body: { mode: 'test', fromName: '', fromAddress: '', postalAddress: '', testAddresses: ['one@test.example', 'two@test.example'], dailyLimit: 20, gapMinutes: 10 },
    })
    expect(await screen.findByText('Test')).toBeTruthy()
  })

  it('names what live sending still needs, before and after it was tried', async () => {
    const window = await open()
    fireEvent.click(window.getByRole('button', { name: 'Live' }))
    for (const text of ['a mailbox of its own, which a developer connects', 'the sender’s name', 'a postal address', /real shops, up to 20 in 24 hours/]) expect(window.getByText(text), String(text)).toBeTruthy()
    fireEvent.change(window.getByLabelText('Sender’s name'), { target: { value: 'Asha' } })
    answer = { status: 409, body: { error: 'x', code: 'not_ready', needs: ['mailbox'] } }
    fireEvent.click(window.getByRole('button', { name: 'Switch live sending on' }))
    const said = await window.findByRole('alert')
    expect(said.textContent).toBe('Live sending still needs the points above.')
    expect(shown).toContain(said)
    expect(window.queryByText('the sender’s name')).toBeNull()
    expect(window.getByText('a mailbox of its own, which a developer connects')).toBeTruthy()
  })

  it('takes only whole numbers in range, and says at the field when an address is none', async () => {
    const window = await open()
    fireEvent.change(window.getByLabelText('Most emails in 24 hours'), { target: { value: '500' } })
    expect(window.getByText('A whole number from 1 to 100.')).toBeTruthy()
    expect((window.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(window.getByLabelText('Most emails in 24 hours'), { target: { value: '10' } })
    answer = { status: 409, body: { error: 'x', code: 'test_addresses' } }
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    expect(await window.findByText('One of these is not an email address.')).toBeTruthy()
    expect(document.activeElement).toBe(window.getByLabelText(/Test addresses/))
  })

  it('goes on to the next field with Enter, and switches live sending on by its button alone', async () => {
    const window = await open()
    fireEvent.click(window.getByRole('button', { name: 'Live' }))
    const field = (label: string) => window.getByLabelText(label)
    for (const [from, to] of [['Sender’s name', 'Sender’s address'], ['Sender’s address', 'Business name and postal address'], ['Most emails in 24 hours', 'Minutes between two emails']]) {
      field(from).focus()
      expect(fireEvent.keyDown(field(from), { key: 'Enter' }), `${from} sends nothing`).toBe(false)
      expect(document.activeElement, from).toBe(field(to))
    }
    expect(fireEvent.keyDown(field('Minutes between two emails'), { key: 'Enter' })).toBe(false)
    expect(document.activeElement).not.toBe(field('Minutes between two emails'))
    expect(sent('PATCH')).toHaveLength(0)
  })

  it('knows the server’s codes', () => {
    expect([refusalOf('off'), refusalOf('nobody'), refusalOf('x'), refusalOf(undefined)]).toEqual(['off', 'nobody', null, null])
  })
})

describe('WriteMails', () => {
  const shop = (o: Partial<ShopRow> = {}): ShopRow => ({
    id: 's1', ref: 'node/1', name: 'Mala Silks', trade: 'clothes', country: 'US', region: 'US-NY', city: 'Edison', address: null, language: 'en', phone: null, email: 'hello@malasilks.example', website: null, social: null,
    hours: null, way: 'mail', listedAt: '2026-11-02T00:00:00.000Z', status: 'found', createdAt: '2026-12-28T00:00:00.000Z', seen: null, mail: null, ...o,
  })
  const close = vi.fn()
  const started = vi.fn()
  const open = async (shops: ShopRow[]) => {
    close.mockReset()
    started.mockReset()
    wrap(<WriteMails shops={shops} onClose={close} onStarted={started} />)
    await waitFor(() => expect(sent('GET').some(c => c.url === MAIL_WORKFLOWS_API)).toBe(true))
    return within(await screen.findByRole('dialog'))
  }

  it('has the workflow write drafts, and sends nothing', async () => {
    const window = await open([shop(), shop({ id: 's2' }), shop({ id: 's3', mail: 'sent' })])
    expect(window.getByText('2 shops')).toBeTruthy()
    expect(await window.findByText(/Nothing is sent: you read the drafts first\./)).toBeTruthy()
    answer = { status: 201, body: { started: 1, left: 1 } }
    fireEvent.click(window.getByRole('button', { name: 'Write drafts' }))
    expect(await screen.findByText('1 draft is being written')).toBeTruthy()
    expect(sent('POST')[0]).toEqual({ method: 'POST', url: MAIL_WORKFLOWS_API, body: { workflowId: 'w1', shopIds: ['s1', 's2'] } })
    expect(screen.getByRole('status').textContent).toMatch(/Nothing was sent\..*1 shop was left out/)
    expect(dialog().getByRole('link', { name: 'Open the emails' }).getAttribute('href')).toBe('/workflows/mails')
    expect(started).toHaveBeenCalledTimes(1)
  })

  it('asks what somebody saw on the shop’s own page where the law wants that', async () => {
    const window = await open([shop({ country: 'AU', way: 'mail_check', website: 'https://www.malasilks.example/contact' })])
    const link = await window.findByRole('link', { name: 'malasilks.example' })
    expect(link.getAttribute('href')).toBe('https://www.malasilks.example/contact')
    expect(link.getAttribute('rel')).toMatch(/noopener/)
    const go = window.getByRole('button', { name: 'Write drafts' }) as HTMLButtonElement
    fireEvent.change(window.getByLabelText(/What you saw there/), { target: { value: 'yes' } })
    expect(go.disabled).toBe(true)
    fireEvent.change(window.getByLabelText(/What you saw there/), { target: { value: ' Contact page: orders to this address ' } })
    answer = { status: 201, body: { started: 1, left: 0, changed: 1 } }
    fireEvent.click(go)
    expect(await screen.findByText('1 draft is being written')).toBeTruthy()
    expect(calls.filter(c => c.method !== 'GET').map(c => [c.method, c.url, c.body])).toEqual([
      ['PATCH', SHOPS_API, { id: 's1', seen: 'Contact page: orders to this address' }], ['POST', MAIL_WORKFLOWS_API, { workflowId: 'w1', shopIds: ['s1'] }],
    ])
  })

  it('writes nothing when what was seen could not be kept', async () => {
    const window = await open([shop({ country: 'AU', way: 'mail_check' })])
    expect(await window.findByText(/names no page of this shop, so find it first/)).toBeTruthy()
    fireEvent.change(window.getByLabelText(/What you saw there/), { target: { value: 'Contact page: orders to this address' } })
    answer = { status: 500, body: { error: 'x' } }
    fireEvent.click(window.getByRole('button', { name: 'Write drafts' }))
    const said = await window.findByRole('alert')
    expect(said.textContent).toBe('That did not work. Try again.')
    expect(shown).toContain(said)
    expect(sent('POST')).toHaveLength(0)
    expect((window.getByLabelText(/What you saw there/) as HTMLTextAreaElement).value).toContain('Contact page')
  })

  it('leaves out of many the ones somebody has to look at first', async () => {
    const window = await open([shop(), shop({ id: 's2', country: 'AU', way: 'mail_check' }), shop({ id: 's3', country: 'AU', way: 'mail_check', seen: { note: 'Contact page', by: 'x', at: '2027-01-01T00:00:00.000Z' } })])
    expect(await window.findByText('1 shop needs a look at its own page first. Write to it by itself.')).toBeTruthy()
    answer = { status: 409, body: { error: 'x', code: 'nobody' } }
    fireEvent.click(window.getByRole('button', { name: 'Write drafts' }))
    expect((await window.findByRole('alert')).textContent).toMatch(/^None of these shops can get an email now/)
    expect(sent('POST')[0].body.shopIds).toEqual(['s1', 's3'])
  })

  it('takes fifty at once, and lets one of several workflows be chosen', async () => {
    flows = [{ id: 'w1', name: 'Store preview by email' }, { id: 'w2', name: 'Short offer' }]
    const window = await open(Array.from({ length: 51 }, (_, i) => shop({ id: `s${i}` })))
    expect(await window.findByText('At most 50 shops at once.')).toBeTruthy()
    expect((window.getByRole('button', { name: 'Write drafts' }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    const other = await open([shop()])
    fireEvent.change(await other.findByLabelText('Workflow'), { target: { value: 'w2' } })
    fireEvent.click(other.getByRole('button', { name: 'Write drafts' }))
    await waitFor(() => expect(sent('POST')[0]?.body).toEqual({ workflowId: 'w2', shopIds: ['s1'] }))
  })

  it('points to the workflows when none is published that writes emails', async () => {
    flows = []
    const window = await open([shop()])
    expect(await window.findByText(/^No published workflow writes emails yet\./)).toBeTruthy()
    expect(window.getByRole('link', { name: 'Open the workflows' }).getAttribute('href')).toBe('/workflows')
    expect(window.queryByRole('button', { name: 'Write drafts' })).toBeNull()
  })
})
