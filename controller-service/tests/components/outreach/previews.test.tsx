import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ query: '', write: true }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/workflows/previews',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => nav.write }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, onChange, options, disabled }: { id?: string; value?: string; onChange?: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean }) => (
    <select id={id} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
      <option value="" />
      {options.filter(o => o.value).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import MakePreview from '@controller/app/(controller)/controller/workflows/previews/MakePreview'
import PreviewsClient from '@controller/app/(controller)/controller/workflows/previews/PreviewsClient'
import PickCard from '@controller/app/(controller)/controller/workflows/shops/PickCard'
import { PREVIEWS_API, type PreviewLink } from '@controller/lib/store-preview/model'

const LINK = 'https://ecom.example/store-preview/abcdefghijklmnopqrstuv'
const preview = (o: Partial<PreviewLink> = {}): PreviewLink => ({
  id: 'p1', token: 'abcdefghijklmnopqrstuv', url: LINK, name: 'Mala Silks', trade: 'clothes', city: 'Madurai', country: 'IN', language: 'ta', ownProducts: 2, state: 'made', filling: false,
  opened: 0, lastOpenedAt: null, takenAt: null, expiresAt: '2027-01-28T00:00:00.000Z', createdAt: '2026-12-29T00:00:00.000Z', ...o,
})
const made = { id: 'p1', url: LINK, filling: true, expiresAt: '2027-01-28T00:00:00.000Z' }

const calls: { method: string; url: string; body: unknown }[] = []
let rows: PreviewLink[] = []
let answer: { status: number; body: unknown } = { status: 200, body: {} }
const write = vi.fn()

beforeEach(() => {
  calls.length = 0
  nav.query = ''
  nav.write = true
  rows = [preview()]
  answer = { status: 200, body: { deleted: 1 } }
  write.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const res = method === 'GET' ? { status: 200, body: { rows, total: rows.length, page: 1, pageSize: 25 } } : answer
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
const onPhone = () => vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList)

describe('PreviewsClient', () => {
  it('says of each preview whether it was opened, and until when it is open', async () => {
    rows = [preview(), preview({ id: 'p2', name: 'Ravi Books', trade: 'books', state: 'opened', opened: 3, lastOpenedAt: '2026-12-30T10:00:00.000Z' }), preview({ id: 'p3', name: 'Paper Lane', state: 'taken', opened: 1, lastOpenedAt: '2026-12-30T10:00:00.000Z' })]
    wrap(<PreviewsClient />)
    const row = (name: string) => within(screen.getAllByText(name).map(e => e.closest('tr')).find(Boolean)!)
    await screen.findAllByText('Mala Silks')
    for (const text of ['Clothes · Madurai · India', 'Not opened', 'Nobody opened it yet', '28 Jan 2027']) expect(row('Mala Silks').getByText(text), text).toBeTruthy()
    expect(row('Ravi Books').getByText('Opened 3 times, last on 30 Dec 2026')).toBeTruthy()
    for (const text of ['Now a store', 'Opened once, on 30 Dec 2026']) expect(row('Paper Lane').getByText(text), text).toBeTruthy()
    // Staff who look at it are no visit.
    expect(row('Mala Silks').getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`${LINK}#staff`)
  })

  it('asks the API for what the address filters by', async () => {
    nav.query = 'state=made%7Copened&trade=clothes&country=IN&q=silk'
    wrap(<PreviewsClient />)
    await screen.findAllByText('Mala Silks')
    expect(Object.fromEntries(new URL(sent('GET')[0].url, 'http://x').searchParams)).toEqual({ state: 'made|opened', trade: 'clothes', country: 'IN', q: 'silk', page: '1' })
  })

  it('copies the plain link, and says so when it cannot', async () => {
    wrap(<PreviewsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }))
    expect(await screen.findByText('Copied')).toBeTruthy()
    expect(write).toHaveBeenCalledWith(LINK)
    write.mockRejectedValue(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await screen.findByText(/not copy/i)).toBeTruthy()
  })

  it('passes on no link of a preview that ended or was removed', async () => {
    rows = [preview({ state: 'ended' }), preview({ id: 'p2', name: '', state: 'removed' })]
    wrap(<PreviewsClient />)
    await screen.findAllByText('Ended')
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Open' })).toBeNull()
    // The shop's own removal stays on record.
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
  })

  it('asks once before it deletes, for one and for several', async () => {
    rows = [preview(), preview({ id: 'p2', name: 'Ravi Books' })]
    wrap(<PreviewsClient />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Delete' }))[0])
    let question = within(await screen.findByRole('dialog'))
    expect(question.getByText('The link of this preview stops working at once.')).toBeTruthy()
    expect(sent('DELETE')).toHaveLength(0)
    fireEvent.click(question.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('DELETE')[0]?.body).toEqual({ ids: ['p1'] }))
    expect(await screen.findByText('1 preview deleted')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    answer = { status: 200, body: { deleted: 2 } }
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0])
    question = within(await screen.findByRole('dialog'))
    expect(question.getByText('The links of these 2 previews stop working at once.')).toBeTruthy()
    fireEvent.click(question.getAllByRole('button').at(-1)!)
    await waitFor(() => expect(sent('DELETE')[1]?.body).toEqual({ ids: ['p1', 'p2'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('only shows and copies for somebody who may not write', async () => {
    nav.write = false
    wrap(<PreviewsClient />)
    await screen.findAllByText('Mala Silks')
    for (const name of ['New preview', 'Delete']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
  })
})

describe('PreviewsClient on a phone', () => {
  it('is a card per preview, whose tap opens the rest: copy, open and delete, one window at a time', async () => {
    onPhone()
    wrap(<PreviewsClient />)
    const card = within(await waitFor(() => screen.getByText('Mala Silks').closest('[data-list-card]') as HTMLElement))
    for (const text of ['Not opened', 'Clothes · Madurai · India', 'Nobody opened it yet']) expect(card.getByText(text), text).toBeTruthy()
    fireEvent.click(card.getByRole('button'))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`${LINK}#staff`)
    fireEvent.click(sheet.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(write).toHaveBeenCalledWith(LINK))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(card.getByRole('button'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('The link of this preview stops working at once.')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    expect(sent('DELETE')).toHaveLength(0)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('DELETE')[0]?.body).toEqual({ ids: ['p1'] }))
  })

  it('ticks a card without opening it', () => {
    const pick = vi.fn()
    const open = vi.fn()
    render(<PickCard name="Mala Silks" badge={null} picked={false} onPick={pick} onOpen={open}>Clothes</PickCard>)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row: Mala Silks' }))
    expect([pick.mock.calls.length, open.mock.calls.length]).toEqual([1, 0])
    fireEvent.click(screen.getByRole('button'))
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('MakePreview', () => {
  const dialog = () => within(screen.getByRole('dialog'))
  const field = (name: string | RegExp) => dialog().getByLabelText(name) as HTMLInputElement
  const go = () => fireEvent.click(dialog().getByRole('button', { name: 'New preview' }))

  it('says at the field what is missing and puts the cursor there', () => {
    wrap(<MakePreview open onClose={() => {}} />)
    go()
    expect(dialog().getByText("Type the shop's name.")).toBeTruthy()
    expect(document.activeElement).toBe(field(/Shop's name/))
    fireEvent.change(field(/Shop's name/), { target: { value: 'Mala Silks' } })
    go()
    expect(dialog().getByText('Choose what the shop sells.')).toBeTruthy()
    expect(sent('POST')).toHaveLength(0)
  })

  it('goes on to the next field with Enter instead of sending a half typed form', () => {
    wrap(<MakePreview open shop={{ id: 's1', name: 'Mala Silks', trade: 'clothes', country: 'IN', city: 'Madurai', language: 'ta' }} onClose={() => {}} />)
    fireEvent.keyDown(field(/Shop's name/), { key: 'Enter' })
    expect(document.activeElement).toBe(field(/Sells/))
    fireEvent.keyDown(field('Town'), { key: 'Enter' })
    expect(document.activeElement).toBe(field('Its products'))
    expect(sent('POST')).toHaveLength(0)
  })

  it('sends what was typed, and hands over the link', async () => {
    answer = { status: 201, body: made }
    const done = vi.fn()
    const close = vi.fn()
    wrap(<MakePreview open onClose={close} onMade={done} />)
    fireEvent.change(field(/Shop's name/), { target: { value: 'Atelier Blum' } })
    fireEvent.change(field(/Sells/), { target: { value: 'jewellery' } })
    fireEvent.change(field('Its products'), { target: { value: 'Silver ring, 49' } })
    // A country brings its own language with it.
    fireEvent.change(field('Country'), { target: { value: 'DE' } })
    expect(field('Language of the note').value).toBe('de')
    go()
    expect(await screen.findByText('The preview is ready')).toBeTruthy()
    expect(sent('POST')[0]).toEqual({ method: 'POST', url: PREVIEWS_API, body: { name: 'Atelier Blum', trade: 'jewellery', city: '', products: 'Silver ring, 49', colours: '', country: 'DE', language: 'de' } })
    expect(done).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toMatch(/Its pictures are still being found\. It stays open until 28 Jan 2027\. Nobody was contacted/)
    expect(dialog().getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`${LINK}#staff`)
    fireEvent.click(dialog().getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(write).toHaveBeenCalledWith(LINK))
    expect(close).not.toHaveBeenCalled()
  })

  it('goes to the country when nobody can sign up from there', async () => {
    answer = { status: 409, body: { error: 'x', code: 'country' } }
    wrap(<MakePreview open onClose={() => {}} />)
    fireEvent.change(field(/Shop's name/), { target: { value: 'Atelier Blum' } })
    fireEvent.change(field(/Sells/), { target: { value: 'jewellery' } })
    for (const n of [1, 2]) {
      go()
      await waitFor(() => expect(sent('POST')).toHaveLength(n))
      expect(await dialog().findByText(/Nobody can sign up from this country yet/)).toBeTruthy()
      await waitFor(() => expect(document.activeElement).toBe(field('Country')))
      field(/Shop's name/).focus()
    }
  })

  it.each([
    ['removed', 409, /wants no contact or is off the list/],
    ['country', 409, /Nobody can sign up from this country yet/],
    [undefined, 500, /The preview was not made/],
  ])('says why there is none (%s), and keeps what was typed', async (code, status, words) => {
    answer = { status, body: { error: 'x', code } }
    wrap(<MakePreview open shop={{ id: 's1', name: 'Mala Silks', trade: 'clothes', country: 'IN', city: 'Madurai', language: 'ta' }} onClose={() => {}} />)
    expect(dialog().queryByLabelText('Country')).toBeNull()
    expect(field('Language of the note').value).toBe('ta')
    go()
    expect(await dialog().findByText(words)).toBeTruthy()
    expect(sent('POST')[0].body).toMatchObject({ shop: 's1' })
    expect(field(/Shop's name/).value).toBe('Mala Silks')
  })
})
