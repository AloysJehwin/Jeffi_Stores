import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { field, stubApi } from './helpers'

const h = vi.hoisted(() => ({ push: vi.fn(), canWrite: true, showToast: vi.fn(), showConfirm: vi.fn(async () => true) }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<any>()),
  useRouter: () => ({ push: h.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/marketing/campaigns',
}))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<any>()), useToast: () => ({ showToast: h.showToast, showConfirm: h.showConfirm }) }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))
vi.mock('@/contexts/ConfirmContext', async importOriginal => ({ ...(await importOriginal<any>()), useConfirm: () => vi.fn(async () => true) }))
vi.mock('@/components/admin/AdminSelect', async () => ({ default: (await import('./helpers')).SelectMock }))
vi.mock('@/components/ui/DateTimePicker', async () => ({ default: (await import('./helpers')).DateMock }))

import CampaignsHomeClient from '@controller/app/(controller)/controller/marketing/campaigns/CampaignsHomeClient'
import CampaignEditorClient from '@controller/app/(controller)/controller/marketing/campaigns/CampaignEditorClient'
import CampaignViewClient from '@controller/app/(controller)/controller/marketing/campaigns/CampaignViewClient'

const API = '/api/controller/marketing/campaigns'
const campaign = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Spring trial', kind: 'broadcast', status: 'draft', segment_id: 's1', start_at: null, quiet_start: 21, quiet_end: 9,
  rate_per_minute: 60, daily_limit: null, require_consent: false, scenario: null, last_error: null, last_run_at: null, started_at: null,
  steps: [{ id: 'a', delayHours: 0, when: 'all', email: { subject: 'Hi', body: 'Try ecom' } }], ...over,
})
const none = { click: 0, sent: 0 }
const brought = { signed_up: { click: 2, sent: 1 }, started: none, paid: { click: 1, sent: 0 }, monthly: { click: 2654, sent: 0 }, back: none }
const zero = { sent: 0, failed: 0, skipped: 0, suppressed: 0, sending: 0, messages: 0, delivered: 0, opened: 0, clicked: 0, unsubscribed: 0, bounced: 0, complained: 0 }

beforeEach(() => {
  h.canWrite = true
  h.push.mockReset()
  h.showToast.mockReset()
  h.showConfirm.mockReset().mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CampaignsHomeClient', () => {
  it('lists campaigns with links and offers a new one to writers', async () => {
    stubApi(c => (c.url === API ? { json: { campaigns: [{ ...campaign(), segment_name: 'SMB', sent: 10, opened: 4, clicked: 1 }] } } : undefined))
    render(<CampaignsHomeClient tab="campaigns" />)
    const name = (await screen.findAllByText('Spring trial'))[0]
    expect(name.closest('a')?.getAttribute('href')).toBe('/marketing/campaigns/c1')
    expect(screen.getAllByText('40.0%').length).toBeGreaterThan(0)
    expect(document.querySelector('a[href="/marketing/campaigns/new"]')).toBeTruthy()
  })

  it('says what the messages brought, in all and per campaign', async () => {
    stubApi(c => (c.url === API ? { json: { campaigns: [{ ...campaign(), sent: 10, opened: 4, clicked: 1, brought }], brought } } : undefined))
    render(<CampaignsHomeClient tab="campaigns" />)
    expect(await screen.findByText('What the messages brought')).toBeTruthy()
    expect(screen.getByText('2 after a click, 1 without one')).toBeTruthy()
    expect(screen.getByText('₹2,654')).toBeTruthy()
    expect(screen.getByText('2 after a click')).toBeTruthy()
  })

  it('hides the create action from read-only members', async () => {
    h.canWrite = false
    stubApi(c => (c.url.startsWith(`${API}/datasets`) ? { json: { datasets: [], platform: { kinds: {}, lists: [] }, sheet: { connected: true, serviceAccountEmail: null } } } : undefined))
    render(<CampaignsHomeClient tab="data" />)
    expect(await screen.findByText('No datasets yet')).toBeTruthy()
    expect(document.querySelector('a[href="/marketing/campaigns/data/new"]')).toBeNull()
  })

  it('adds addresses to the unsubscribe list', async () => {
    const calls = stubApi(c => {
      if (c.url.startsWith(`${API}/suppressions`) && c.method === 'GET') return { json: { rows: [], total: 0 } }
      if (c.method === 'POST') return { json: { added: 2, invalid: [] } }
    })
    render(<CampaignsHomeClient tab="unsubscribes" />)
    await screen.findByText('Nobody has unsubscribed yet.')
    fireEvent.change(field('Emails or phone numbers'), { target: { value: 'a@x.co\nb@x.co' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Added 2. 0 not valid.', 'success'))
    expect(calls.find(c => c.method === 'POST')?.body).toEqual({ values: 'a@x.co\nb@x.co', reason: 'manual' })
  })
})

describe('CampaignEditorClient', () => {
  it('creates a broadcast for a segment and opens it', async () => {
    const calls = stubApi(c => {
      if (c.url.startsWith(`${API}/segments`)) return { json: { segments: [{ id: 's1', name: 'SMB owners' }], catalog: {} } }
      if (c.url === API && c.method === 'POST') return { status: 201, json: { campaign: { id: 'c9' } } }
    })
    render(<CampaignEditorClient />)
    await screen.findByText('SMB owners')
    fireEvent.change(field('Name'), { target: { value: 'Trial push' } })
    fireEvent.change(field('Segment'), { target: { value: 's1' } })
    fireEvent.change(field('Subject'), { target: { value: 'Hello {firstName}' } })
    fireEvent.change(field('Message'), { target: { value: 'Try ecom free for 14 days.' } })
    expect(screen.getByTitle('Preview')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save campaign' }))
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/marketing/campaigns/c9'))
    const body = calls.find(c => c.method === 'POST')!.body
    expect(body).toMatchObject({ name: 'Trial push', kind: 'broadcast', segment_id: 's1', start_at: null, quiet_start: 21, quiet_end: 9 })
    expect(body.steps[0].email).toEqual({ subject: 'Hello {firstName}', body: 'Try ecom free for 14 days.' })
  })

  it('writes copy with AI and picks an approved WhatsApp template', async () => {
    const calls = stubApi(c => {
      if (c.url.startsWith(`${API}/segments`)) return { json: { segments: [] } }
      if (c.url === `${API}/ai`) return { json: { result: { subject: 'Grow online', body: 'Hello there', preheader: 'Free trial' } } }
      if (c.url === `${API}/templates?channel=whatsapp`) return { json: { templates: [{ slug: 'trial_offer', name: 'Trial offer', category: 'MARKETING', body: 'Hi {{1}}, try ecom', slots: ['1'], approved: true, hasButton: false, languages: ['hi', 'ta'] }] } }
    })
    render(<CampaignEditorClient />)
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }))
    await waitFor(() => expect(field('Subject').value).toBe('Grow online'))
    expect(calls.find(c => c.url === `${API}/ai`)?.body).toMatchObject({ task: 'copy' })
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }))
    await screen.findByText('Trial offer')
    fireEvent.change(field('Approved template'), { target: { value: 'trial_offer' } })
    fireEvent.change(field('{{1}}'), { target: { value: '{firstName}' } })
    expect(screen.getByText('Asha, try ecom', { exact: false })).toBeTruthy()
    expect(screen.getByText('People who use Hindi and Tamil get it in their language, everybody else in English.')).toBeTruthy()
  })

  it('puts a coupon into a step and tells the AI what it gives', async () => {
    const ID = '11111111-2222-4333-8444-555555555555'
    const forAll = { audience: 'everyone', region: 'any', named: 0 }
    const coupons = [
      { ...forAll, id: ID, code: 'FIRST50', name: 'First 50 shops', state: 'active', benefits: [{ kind: 'design', design: 'ai', percentOff: 100 }] },
      { ...forAll, id: 'x', code: 'OLD', name: 'Old one', state: 'ended', benefits: [] },
      { id: 'n', code: 'PARTNERS', name: 'Two partners', state: 'active', benefits: [], audience: 'new', region: 'india', named: 2 },
    ]
    const calls = stubApi(c => {
      if (c.url === '/api/controller/marketing/coupons') return { json: { coupons, totals: {} } }
      if (c.url.startsWith(`${API}/segments`)) return { json: { segments: [] } }
      if (c.url === API && c.method === 'POST') return { status: 201, json: { campaign: { id: 'c9' } } }
    })
    render(<CampaignEditorClient />)
    await screen.findByText('FIRST50')
    expect(screen.queryByText(/OLD/)).toBeNull()
    fireEvent.change(field('Name'), { target: { value: 'Coupon push' } })
    fireEvent.change(field('Message'), { target: { value: 'Your code: {coupon}' } })
    expect(screen.getByText('The text has {coupon}, so pick a coupon.')).toBeTruthy()
    // One for named owners can be picked too; the step says whom it is for.
    fireEvent.change(field('Coupon'), { target: { value: 'n' } })
    expect(screen.getByText(/Only for: 2 named email addresses, Never paid for a plan, India\. Others in the list are skipped/)).toBeTruthy()
    fireEvent.change(field('Coupon'), { target: { value: ID } })
    expect(screen.queryByText('The text has {coupon}, so pick a coupon.')).toBeNull()
    expect(screen.queryByText(/Only for:/)).toBeNull()
    expect(screen.getByRole('button', { name: '{coupon}' })).toBeTruthy()
    expect((screen.getByTitle('Preview') as HTMLIFrameElement).srcdoc).toContain('Your code: FIRST50')
    fireEvent.click(screen.getByRole('button', { name: 'Improve with AI' }))
    await waitFor(() => expect(calls.find(c => c.url === `${API}/ai`)?.body.offer).toContain('Free AI design with the coupon code {coupon}'))
    fireEvent.click(screen.getByRole('button', { name: 'Save campaign' }))
    await waitFor(() => expect(h.push).toHaveBeenCalled())
    expect(calls.find(c => c.url === API && c.method === 'POST')!.body.steps[0].coupon).toBe(ID)
  })

  it('is read-only while the campaign is sending', async () => {
    stubApi(c => (c.url === `${API}/c1` ? { json: { campaign: campaign({ status: 'running' }), readiness: { problems: [], blocked: {} } } } : { json: { segments: [] } }))
    render(<CampaignEditorClient id="c1" />)
    expect(await screen.findByText('Pause the campaign to edit it.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save campaign' })).toBeNull()
  })
})

describe('CampaignViewClient', () => {
  const reach = { channel: 'email', reachable: 5, already: 0, opted_out: 1, no_consent: 0, suppressed: 0, held: 2, duplicates: 0, coupon: 0, eligible: 4 }
  const dryRun = (over = {}) => ({ json: { dryRun: { problems: [], blocked: {}, quietNow: false, first: [{ ...reach, ...over }], minutes: 1, days: null, preview: { email: { subject: 'Hi', html: '<p>x</p>' } }, sample: 'Asha' } } })
  const answer = (status = 'draft', problems: string[] = []) => (c: { url: string; method: string }) => {
    if (c.url.startsWith(`${API}/c1?`)) return { json: { campaign: campaign({ status }), readiness: { problems, blocked: {} } } }
    if (c.url.startsWith(`${API}/c1/insights`)) return { json: { insights: { totals: { ...zero, tests: 0 }, byChannel: [], bySteps: [], daily: [], reasons: [] } } }
    if (c.url === `${API}/c1/action`) return { json: { campaign: campaign({ status: 'scheduled' }) } }
    if (c.url === `${API}/c1/dry-run`) return dryRun()
  }

  it('shows in the insights what each step brought', async () => {
    const insights = { totals: { ...zero, sent: 9, tests: 0 }, byChannel: [], bySteps: [{ ...zero, step: 0 }, { ...zero, step: 1 }], daily: [], reasons: [], brought, broughtBySteps: [{ step: 1, brought }] }
    stubApi(c => (c.url.startsWith(`${API}/c1/insights`) ? { json: { insights } } : answer('running')(c)))
    render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('What each step brought')).toBeTruthy()
    expect(screen.getByText('What the messages brought')).toBeTruthy()
    expect(screen.getAllByText('Paid a plan').length).toBe(2)
  })

  it('shows who took and used the coupon of a step, and only then', async () => {
    const got = { ...brought, took: { click: 3, sent: 1 }, used: { click: 2, sent: 0 } }
    const insights = { totals: { ...zero, sent: 9, tests: 0 }, byChannel: [], bySteps: [], daily: [], reasons: [], brought: got, broughtBySteps: [] }
    const steps = [{ ...campaign().steps[0], coupon: 'x' }]
    let withCoupon = true
    stubApi(c => {
      if (c.url.startsWith(`${API}/c1/insights`)) return { json: { insights } }
      if (c.url.startsWith(`${API}/c1?`)) return { json: { campaign: campaign({ status: 'running', ...(withCoupon ? { steps } : {}) }), readiness: { problems: [], blocked: {} } } }
    })
    const view = render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('Took the coupon')).toBeTruthy()
    expect(screen.getByText('3 after a click, 1 without one')).toBeTruthy()
    expect(screen.getByText('Used the coupon')).toBeTruthy()
    view.unmount()
    withCoupon = false
    render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('What the messages brought')).toBeTruthy()
    expect(screen.queryByText('Took the coupon')).toBeNull()
  })

  it('lists what blocks sending and sends now after confirming', async () => {
    const calls = stubApi(answer('draft', ['Pick a segment for the campaign']))
    render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('Pick a segment for the campaign')).toBeTruthy()
    // A draft's main action is Schedule; Send now sits with the others, and the status stands by them.
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeTruthy()
    expect(screen.getByRole('banner').textContent).toContain('Spring trial')
    // The dangerous ones come last, away from the rest.
    const names = Array.from(screen.getByRole('banner').querySelectorAll('[data-fold-panel] button, [data-fold-panel] a')).map(b => b.getAttribute('aria-label') || b.textContent)
    expect(names.slice(-2)).toEqual(['Cancel campaign', 'Delete'])
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Sending started.', 'success'))
    expect(h.showConfirm).toHaveBeenCalled()
    expect(calls.find(c => c.url === `${API}/c1/action`)?.body).toEqual({ action: 'send_now' })
  })

  it('does nothing when the confirm is declined, and offers no actions to readers', async () => {
    h.showConfirm.mockResolvedValue(false)
    const calls = stubApi(answer())
    render(<CampaignViewClient id="c1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel campaign' }))
    await waitFor(() => expect(h.showConfirm).toHaveBeenCalled())
    expect(calls.some(c => c.method === 'POST')).toBe(false)
    cleanup()
    h.canWrite = false
    render(<CampaignViewClient id="c1" />)
    await screen.findByText('Insights')
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull()
  })

  it('shows how many WhatsApp and SMS arrived, and no reads for SMS', async () => {
    const wa = { ...zero, sent: 8, messages: 8, delivered: 6, opened: 3 }
    const sms = { ...zero, sent: 2, messages: 2, delivered: 2 }
    const insights = { totals: { ...wa, sent: 10, messages: 10, delivered: 8, tests: 0 }, byChannel: [{ ...wa, channel: 'whatsapp' }, { ...sms, channel: 'sms' }], bySteps: [], daily: [], reasons: [] }
    stubApi(c => (c.url.startsWith(`${API}/c1/insights`) ? { json: { insights } } : answer('running')(c)))
    render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('of 10 WhatsApp and SMS')).toBeTruthy()
    expect(screen.getByText('80.0%')).toBeTruthy()
    const cells = (name: string) => Array.from(screen.getAllByText(name).map(e => e.closest('tr')).find(Boolean)!.querySelectorAll('td')).map(c => c.textContent)
    expect(cells('WhatsApp')).toEqual(expect.arrayContaining(['75.0%', '37.5%']))
    expect(cells('SMS').slice(-3)).toEqual(['100.0%', '-', '0.0%'])
  })

  it('sends a test in one of the languages the template is approved in', async () => {
    const steps = [{ id: 'a', delayHours: 0, when: 'all', whatsapp: { slug: 'offer', vars: {} } }]
    const calls = stubApi(c => {
      if (c.url === `${API}/templates?channel=whatsapp`) return { json: { templates: [{ slug: 'offer', name: 'Offer', category: null, body: '', slots: [], approved: true, hasButton: false, languages: ['ta'] }] } }
      if (c.url.startsWith(`${API}/c1?`)) return { json: { campaign: campaign({ steps }), readiness: { problems: [], blocked: {} } } }
      return answer()(c)
    })
    render(<CampaignViewClient id="c1" />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Test' }))
    await screen.findByRole('option', { name: 'Tamil' })
    fireEvent.change(field('Language'), { target: { value: 'ta' } })
    fireEvent.change(field('Test phone'), { target: { value: '+919000000001' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }))
    await waitFor(() => expect(calls.find(c => c.url === `${API}/c1/test`)?.body).toMatchObject({ step: 0, phone: '+919000000001', locale: 'ta' }))
  })

  it('names the language a message went out in', async () => {
    const row = { id: 'r1', contact_id: null, step: 0, channel: 'whatsapp', destination: '+919000000001', name: 'Asha', status: 'sent', reason: null, locale: 'ta', test: false, sent_at: null, delivered_at: '2027-01-02T06:30:00.000Z', opened_at: null, clicked_at: null, unsubscribed_at: null, bounced_at: null, complained_at: null }
    stubApi(c => (c.url.startsWith(`${API}/c1/recipients`) ? { json: { rows: [row], total: 1 } } : answer('running')(c)))
    render(<CampaignViewClient id="c1" />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Recipients' }))
    expect((await screen.findAllByText('WhatsApp · Tamil')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Delivered', { selector: 'td, td *' }).length).toBeGreaterThan(0)
  })

  it('says in words why somebody did not get it', async () => {
    const base = { contact_id: null, step: 0, channel: 'email', status: 'skipped', locale: null, test: false, sent_at: null }
    const rows = [
      { ...base, id: 'r1', destination: 'asha@example.com', name: 'Asha', reason: 'in_support' },
      { ...base, id: 'r2', destination: 'ravi@example.com', name: 'Ravi', status: 'failed', reason: 'Mailbox full' },
    ]
    const insights = { totals: { ...zero, skipped: 1, failed: 1, tests: 0 }, byChannel: [], bySteps: [], daily: [], reasons: [{ reason: 'duplicate', n: 3 }, { reason: 'coupon_region', n: 1 }] }
    stubApi(c => (c.url.startsWith(`${API}/c1/recipients`) ? { json: { rows, total: 2 } } : c.url.startsWith(`${API}/c1/insights`) ? { json: { insights } } : answer('running')(c)))
    render(<CampaignViewClient id="c1" />)
    expect(await screen.findByText('Same person as another contact')).toBeTruthy()
    expect(screen.getByText('The coupon is for another region')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Recipients' }))
    expect((await screen.findAllByText('In a support talk')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Mailbox full').length).toBeGreaterThan(0)
  })

  it('counts in the dry run whom the coupon is not for, only when there are any', async () => {
    let misses = 3
    stubApi(c => (c.url === `${API}/c1/dry-run` ? dryRun({ coupon: misses }) : answer()(c)))
    render(<CampaignViewClient id="c1" />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Test' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run dry run' }))
    expect((await screen.findAllByText('Coupon not for them')).length).toBeGreaterThan(0)
    misses = 0
    fireEvent.click(screen.getByRole('button', { name: 'Run dry run' }))
    await waitFor(() => expect(screen.queryByText('Coupon not for them')).toBeNull())
    expect(screen.getByText(/as long as the campaign still runs/)).toBeTruthy()
  })

  it('shows recipients as cards on a phone, ten at a time', async () => {
    const wide = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as any
    try {
      const rows = [{ id: 'r1', contact_id: null, step: 0, channel: 'email', destination: 'asha@example.com', name: 'Asha', status: 'sent', reason: null, locale: null, test: false, sent_at: null }]
      const calls = stubApi(c => (c.url.startsWith(`${API}/c1/recipients`) ? { json: { rows, total: 12 } } : answer('running')(c)))
      render(<CampaignViewClient id="c1" />)
      fireEvent.click(await screen.findByRole('tab', { name: 'Recipients' }))
      expect((await screen.findByText('asha@example.com')).closest('[data-list-card]')).toBeTruthy()
      expect(calls.find(c => c.url.startsWith(`${API}/c1/recipients`))?.url).toContain('limit=10')
      expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy()
    } finally {
      window.matchMedia = wide
    }
  })

  it('runs a dry run from the Test tab', async () => {
    stubApi(answer())
    render(<CampaignViewClient id="c1" />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run dry run' }))
    expect(await screen.findByText("At the campaign's rate this takes about 1 min.", { exact: false })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send test' })).toBeTruthy()
  })
})
