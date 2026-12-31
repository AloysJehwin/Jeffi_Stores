import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ usePathname: () => '/workflows', useSearchParams: () => new URLSearchParams('status=interested'), useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
// The kit's header buttons ask through the confirm context; here they need no dialog of their own.
vi.mock('@/contexts/ConfirmContext', async orig => ({ ...(await orig<typeof import('@/contexts/ConfirmContext')>()), useConfirm: () => async () => true }))
// The shared filter bar has its own tests; here it only needs to render with the contacts entity.
vi.mock('@/components/admin/kit/list-filters', () => ({ ListFilters: (p: { entity: string; noun?: string }) => createElement('div', { 'data-testid': 'list-filters', 'data-entity': p.entity }, p.noun) }))
vi.mock('@/components/admin/export/export-rows', () => ({ useExportRows: () => {} }))

import OutreachListsClient from '@controller/app/(controller)/controller/workflows/OutreachListsClient'
import OutreachContactsClient from '@controller/app/(controller)/controller/workflows/OutreachContactsClient'
import OutreachSuppressionsClient from '@controller/app/(controller)/controller/workflows/OutreachSuppressionsClient'
import ContactDetailClient, { linksFromEvents } from '@controller/app/(controller)/controller/workflows/ContactDetailClient'
import CallPanelClient, { transcriptTurns } from '@controller/app/(controller)/controller/workflows/CallPanelClient'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'

const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => unknown> = {}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}`.startsWith(k))
      const body = key ? routes[key](init) : { error: 'no route' }
      const ok = !(body && typeof body === 'object' && 'error' in (body as object))
      return { ok, json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const contact = (o: object = {}) => ({
  id: 'c1', list_id: null, program: 'showcase-offer', phone: '+919876543210', business_name: 'Acme Sweets', owner_name: null, category: null, city: 'Pune', address: null, language: 'hi',
  source: 'upload', extra: {}, status: 'interested', attempts: 1, next_attempt_at: null, last_call_id: null, showcase_site_id: 's1', claim_token_hash: 'x', claimed_owner_id: null,
  consent_whatsapp_at: '2026-11-24T10:00:00Z', consent_evidence: { said: 'yes' }, opted_out_at: null, dnd_status: 'clear', dnd_checked_at: null, wa_window_expires_at: null, created_at: '', updated_at: '', ...o,
})

describe('helpers', () => {
  it('masks a phone to the last four digits', () => {
    expect(maskPhone('+919876543210')).toBe('••••3210')
    expect(maskPhone(null)).toBe('-')
  })
  it('reads transcripts and links tolerantly', () => {
    expect(transcriptTurns([{ role: 'agent', text: 'Hi' }, { speaker: 'user', content: '' }])).toEqual([{ who: 'agent', text: 'Hi' }])
    expect(transcriptTurns('not json')).toEqual([])
    const ev = (data: Record<string, unknown>) => ({ id: 1, contact_id: 'c1', call_id: null, kind: 'k', data, actor: null, created_at: '' })
    expect(linksFromEvents([ev({ previewUrl: 'https://p' }), ev({ liveUrl: 'https://l' }), ev({ previewUrl: 'https://old' })])).toEqual({ preview: 'https://p', live: 'https://l' })
  })
})

describe('OutreachListsClient', () => {
  it('connects a sheet for an agent: checks access, previews, then shows rejected rows with reasons', async () => {
    const fields = ['business_name', 'phone', 'source'].map(name => ({ name, type: 'text', required: true, description: null, example: 'x', enum: null }))
    routes = {
      'GET /api/admin/ecom/outreach/lists/spec': () => ({ spec: { skillId: null, title: 'Showcase offer', mode: 'contacts', program: 'showcase-offer', fields, phoneField: 'phone' }, statusColumns: ['jeffi_id', 'jeffi_status'] }),
      'GET /api/admin/ecom/outreach/lists/sheet': () => ({ connected: true, kind: 'service_account', serviceAccountEmail: 'sync@jeffi.iam.gserviceaccount.com', canCreate: false }),
      'POST /api/admin/ecom/outreach/lists/sheet': () => ({ check: { spreadsheetId: 'abc', title: 'Pune leads', tabs: ['Sheet1'], headers: ['business_name', 'phone', 'source'], mapping: { business_name: 'business_name', phone: 'phone', source: 'source' }, missing: [], serviceAccountEmail: 'sync@jeffi.iam.gserviceaccount.com' } }),
      'POST /api/admin/ecom/outreach/lists/preview': () => ({ preview: { headers: ['business_name', 'phone', 'source'], mapping: { business_name: 'business_name', phone: 'phone', source: 'source' }, missing: [], total: 3, valid: 2, invalid: 1, duplicates: 0, existing: 0, rows: [], errors: [] } }),
      'GET /api/admin/ecom/outreach/skills': () => ({ skills: [] }),
      'GET /api/admin/ecom/outreach/lists': () => ({ lists: [{ id: 'l1', name: 'Pune', source: 'google_sheet', mode: 'contacts', row_count: 12, last_synced_at: null, created_at: '' }] }),
      'POST /api/admin/ecom/outreach/lists': () => ({ list: {}, sheetUrl: 'https://docs.google.com/spreadsheets/d/abc', sync: { new: 1, updated: 1, skipped: 0, errors: 1, total: 3, at: '', details: [{ row: 4, reason: 'Not a valid Indian mobile number', phone: '12' }] } }),
    }
    render(<OutreachListsClient />)
    await screen.findByText('Pune')
    fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'New' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Google Sheet' }))
    const mine = screen.queryByRole('tab', { name: 'Use my sheet' })
    if (mine) fireEvent.click(mine)
    expect(await screen.findByText(/sync@jeffi\.iam\.gserviceaccount\.com/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Sheet link'), { target: { value: 'https://docs.google.com/spreadsheets/d/abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check access' }))
    expect(await screen.findByText('2 ready')).toBeTruthy()
    expect(screen.getByText('1 with errors')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Connect and sync' }))
    expect(await screen.findByText('Not a valid Indian mobile number')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeTruthy()
    expect(screen.getAllByText('Showcase offer (default)').length).toBeGreaterThan(0)
  })
})

describe('Find businesses', () => {
  const fields = ['business_name', 'phone', 'source'].map(name => ({ name, type: 'text', required: true, description: null, example: 'x', enum: null }))
  const settings = (o: object = {}) => ({ enabled: true, configured: true, env: 'GOOGLE_PLACES_API_KEY', usdInr: 84, pricePer1000Usd: 35, maxResults: 60, pageSize: 20, cacheDays: 30, previewHours: 24, ...o })
  const row = (n: number, verdict: string, o: object = {}) => ({
    placeId: `ChIJplace00000${n}`, name: `Shop ${n}`, address: `${n} MG Road, Raipur`, phone: `098765 4321${n}`, website: null, types: [], businessStatus: 'OPERATIONAL',
    ratingCount: 4, mapsUrl: `https://maps.google.com/?cid=${n}`, mobile: `+91987654321${n}`, verdict, ...o,
  })
  const base = (o: Record<string, (init?: RequestInit) => unknown> = {}) => ({
    'GET /api/admin/ecom/outreach/lists/spec': () => ({ spec: { skillId: null, title: 'Showcase offer', mode: 'contacts', program: 'showcase-offer', fields, phoneField: 'phone' }, statusColumns: [] }),
    'GET /api/admin/ecom/outreach/lists/sheet': () => ({ connected: false, kind: null, serviceAccountEmail: null, canCreate: false }),
    'GET /api/admin/ecom/outreach/skills': () => ({ skills: [] }),
    'POST /api/admin/ecom/outreach/lists/places/add': () => ({ list: { id: 'l2', name: 'Raipur hardware' }, summary: { total: 1, inserted: 1, updated: 0, rejected: 0, rejections: [] } }),
    'POST /api/admin/ecom/outreach/lists/places': () => ({ searchId: 's1', fetchedAt: '', query: 'hardware store', area: 'Raipur', cost: { requests: 1, usd: 0.035, inr: 2.94 }, rows: [row(1, 'new'), row(2, 'exists'), row(3, 'no_mobile', { mobile: null, phone: null })] }),
    'GET /api/admin/ecom/outreach/lists/places': () => settings(),
    'GET /api/admin/ecom/outreach/lists': () => ({ lists: [{ id: 'l1', name: 'Pune', source: 'google_sheet', mode: 'contacts', row_count: 12, last_synced_at: null, created_at: '' }] }),
    ...o,
  })
  const body = (key: string) => JSON.parse(String(calls.filter(c => `${c.init?.method ?? 'GET'} ${c.url}` === key).pop()?.init?.body))

  it('shows the cost first, previews the search and adds only the ticked new businesses', async () => {
    localStorage.clear()
    routes = base()
    render(<OutreachListsClient />)
    await screen.findByText('Pune')
    fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Raipur hardware' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Find businesses' }))
    expect(await screen.findByText('Up to 1 billed requests: about $0.035 (₹2.94).')).toBeTruthy()
    const searchBtn = screen.getByRole('button', { name: 'Search Google Places' }) as HTMLButtonElement
    expect(searchBtn.disabled).toBe(true)
    fireEvent.change(screen.getByRole('combobox', { name: 'Business' }), { target: { value: 'hardware store' } })
    fireEvent.change(screen.getByLabelText('City or area'), { target: { value: 'Raipur' } })
    expect(searchBtn.disabled).toBe(false)
    fireEvent.click(searchBtn)
    expect(await screen.findByText('1 can be added')).toBeTruthy()
    expect(body('POST /api/admin/ecom/outreach/lists/places')).toEqual({ query: 'hardware store', area: 'Raipur', maxResults: 20 })
    expect(screen.getByText('2 skipped')).toBeTruthy()
    expect(screen.getByText('Already a contact')).toBeTruthy()
    expect(screen.getByText('••••3211')).toBeTruthy()
    expect(screen.queryByRole('switch', { name: 'Add Shop 2' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Shop 1 in Google Maps' }).getAttribute('rel')).toMatch(/noopener/)
    const addBtn = screen.getByRole('button', { name: 'Add 0 to the list' }) as HTMLButtonElement
    expect(addBtn.disabled).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: 'Add Shop 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 to the list' }))
    await waitFor(() => expect(calls.some(c => c.url === '/api/admin/ecom/outreach/lists/places/add')).toBe(true))
    expect(body('POST /api/admin/ecom/outreach/lists/places/add')).toMatchObject({ searchId: 's1', placeIds: ['ChIJplace000001'], name: 'Raipur hardware' })
    expect(JSON.parse(localStorage.getItem('jeffi.outreach.places.recent') || '[]')).toEqual([{ query: 'hardware store', area: 'Raipur' }])
  })

  it('says why a search cannot run, and predicts business kinds in the field', async () => {
    routes = base({ 'GET /api/admin/ecom/outreach/lists/places': () => settings({ configured: false }) })
    render(<OutreachListsClient />)
    await screen.findByText('Pune')
    fireEvent.click(screen.getByRole('tab', { name: 'Find businesses' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/GOOGLE_PLACES_API_KEY is not set/)
    const field = screen.getByRole('combobox', { name: 'Business' }) as HTMLInputElement
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'tai' } })
    fireEvent.click(await screen.findByRole('button', { name: 'tailor' }))
    expect(field.value).toBe('tailor')
    fireEvent.change(screen.getByLabelText('City or area'), { target: { value: 'Raipur' } })
    expect((screen.getByRole('button', { name: 'Search Google Places' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('OutreachContactsClient', () => {
  it('shows the standard filter bar, passes the URL filters to the API and masks phones', async () => {
    routes = { 'GET /api/admin/ecom/outreach/contacts': () => ({ rows: [contact({ flags: { mood: { value: 'angry', at: '', callId: 'k1' }, interest: { value: 'partially_interested', at: '', callId: 'k1' }, call_window: { value: 'after_six', at: '', callId: 'k1' } } })], total: 1, page: 1, pageSize: 50 }) }
    render(<OutreachContactsClient />)
    expect(screen.getByTestId('list-filters').getAttribute('data-entity')).toBe('outreach.contacts')
    await waitFor(() => expect(calls[0].url).toContain('status=interested'))
    expect((await screen.findAllByText('••••3210')).length).toBeGreaterThan(0)
    // The flags in words, the third one folded with its name on hover.
    expect(screen.getAllByText('Interest: Partially interested').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Mood: Angry').length).toBeGreaterThan(0)
    expect(screen.getAllByTitle('Call window: After six').length).toBeGreaterThan(0)
  })
})

describe('OutreachSuppressionsClient', () => {
  it('adds a suppression, and removes one restoring its contacts', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/suppressions': () => ({ rows: [{ phone: '+919000000001', reason: 'asked', source: 'admin', created_at: '', contacts: 2 }], total: 1 }),
      'POST /api/admin/ecom/outreach/suppressions': () => ({ phone: '+919000000002' }),
      'DELETE /api/admin/ecom/outreach/suppressions': () => ({ ok: true, restored: 2 }),
    }
    render(<OutreachSuppressionsClient />)
    await screen.findByText('+919000000001')
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9000000002' } })
    fireEvent.click(screen.getByRole('button', { name: 'Suppress' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Remove suppression' }))
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'DELETE')).toBe(true))
    const del = calls.find(c => c.init?.method === 'DELETE')!
    expect(JSON.parse(String(del.init!.body))).toEqual({ phone: '+919000000001', restore: true })
  })
})

describe('Contact detail and call panel', () => {
  it('shows the timeline, consent, links and loads a call with its recording', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/contacts/c1': () => ({
        contact: contact(),
        calls: [{ id: 'k1', status: 'completed', outcome: 'interested', created_at: '2026-11-24T10:00:00Z', started_at: null }],
        messages: [{ id: 'm1', direction: 'out', template_slug: 'preview', body: 'Your site', status: 'sent', created_at: '' }],
        events: [
          { id: 3, contact_id: 'c1', call_id: 'k1', kind: 'team_question', data: { question: 'What does it cost after the trial?' }, actor: 'voice', created_at: '2026-11-24T10:03:00Z' },
          { id: 2, contact_id: 'c1', call_id: null, kind: 'published', data: { claimLinkCreated: true, claimExpiresAt: '2026-12-08T00:00:00.000Z' }, actor: 'build', created_at: '2026-11-24T10:05:00Z' },
          { id: 1, contact_id: 'c1', call_id: null, kind: 'preview.minted', data: { previewUrl: 'https://preview.example/x' }, actor: 'system', created_at: '2026-11-24T10:00:00Z' },
        ],
      }),
      'GET /api/admin/ecom/outreach/calls/k1': () => ({ call: { id: 'k1', status: 'completed', outcome: 'interested', created_at: '', flags: { interest: 'interested' }, transcript: [{ role: 'agent', text: 'Namaste' }], consent: { recorded: true } }, recordingUrl: 'https://rec.example/a.mp3', events: [] }),
    }
    const { container } = render(<ContactDetailClient contactId="c1" />)
    await screen.findByText('Acme Sweets')
    expect(screen.getByText('preview minted')).toBeTruthy()
    expect(screen.getByText('What does it cost after the trial?')).toBeTruthy()
    expect(screen.getByText(/^Claim link sent · expires /)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'https://preview.example/x' })).toBeTruthy()
    expect(screen.getByText(/Given/)).toBeTruthy()
    expect(screen.getByText('Your site')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show transcript and recording' }))
    expect(await screen.findByText('Namaste')).toBeTruthy()
    expect(screen.getByText('Interest: Interested')).toBeTruthy()
    expect(container.querySelector('audio')?.getAttribute('src')).toBe('https://rec.example/a.mp3')
  })

  it('keeps what they asked on a call at the top until someone marks it as answered', async () => {
    const asked = { id: 3, contact_id: 'c1', call_id: 'k1', kind: 'team_question', data: { question: 'What does it cost after the trial?' }, actor: 'voice', created_at: '2026-11-24T10:03:00Z' }
    routes = {
      'GET /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact(), calls: [], messages: [], events: [], questions: [asked] }),
      'PATCH /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact(), calls: [], messages: [], events: [], questions: [] }),
    }
    render(<ContactDetailClient contactId="c1" />)
    expect(await screen.findByText('What does it cost after the trial?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mark as answered' }))
    await waitFor(() => expect(screen.queryByText('What does it cost after the trial?')).toBeNull())
    expect(JSON.parse(String(calls.find(c => c.init?.method === 'PATCH')!.init!.body))).toEqual({ action: 'answered' })
  })

  it('requeues through PATCH', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact({ status: 'no_answer' }), calls: [], messages: [], events: [] }),
      'PATCH /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact({ status: 'queued' }), calls: [], messages: [], events: [] }),
    }
    render(<ContactDetailClient contactId="c1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Requeue' }))
    await waitFor(() => expect(screen.getAllByText('Queued').length).toBeGreaterThan(0))
  })

  it('keeps Call now beside the name on a phone and folds the rest behind "…", Delete last', async () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    const rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
    try {
      routes = { 'GET /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact({ status: 'no_answer' }), calls: [], messages: [], events: [] }) }
      render(<ContactDetailClient contactId="c1" />)
      await screen.findByText('Acme Sweets')
      const corner = document.querySelector('.action-corner')!
      expect(corner.getAttribute('data-fold')).toBe('menu')
      expect(corner.querySelector('[data-fold-primary] button')!.textContent).toBe('Call now')
      // The kit's own Details row comes first, what deletes comes last.
      expect(screen.getAllByRole('menuitem').map(i => i.getAttribute('aria-label') || i.textContent)).toEqual(['Details', 'Requeue', 'Not interested', 'Suppress', 'Delete data'])
    } finally {
      window.matchMedia = real
      rects.mockRestore()
    }
  })

  it('deletes the data after confirming, then goes back to the contacts', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact(), calls: [], messages: [], events: [] }),
      'DELETE /api/admin/ecom/outreach/contacts/c1': () => ({ ok: true, siteDeleted: true, recordings: 0, images: 0 }),
    }
    render(<ContactDetailClient contactId="c1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete data' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/its Showcase on ecom/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete data' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows?tab=contacts'))
    expect(calls.some(c => c.init?.method === 'DELETE' && c.url === '/api/admin/ecom/outreach/contacts/c1')).toBe(true)
  })

  it('asks once more for a site another account paid for, with the day in words', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/contacts/c1': () => ({ contact: contact(), calls: [], messages: [], events: [] }),
      'DELETE /api/admin/ecom/outreach/contacts/c1': () => ({ error: 'Confirm once more', needsConfirm: true, paidUntil: '2027-01-26' }),
    }
    render(<ContactDetailClient contactId="c1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete data' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete data' }))
    expect(await screen.findByText(/paid up to 26 Jan 2027\./)).toBeTruthy()
  })

  it('reports a call that fails to load', async () => {
    routes = { 'GET /api/admin/ecom/outreach/calls/zz': () => ({ error: 'Call not found' }) }
    render(<CallPanelClient callId="zz" defaultOpen />)
    expect(await screen.findByText('Call not found')).toBeTruthy()
    expect(within(document.body).queryByRole('button')).toBeNull()
  })
})
