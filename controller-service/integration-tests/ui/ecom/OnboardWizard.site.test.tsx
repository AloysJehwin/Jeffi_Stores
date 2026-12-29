import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'

// Your site in the wizard: nothing chosen on a new application, a theme or the AI paid for right there before Continue,
// our standard design always one click away (asked about once a design is paid for), and the choice saved the moment it
// is made. An earlier store's site that comes back with its data leaves nothing to choose.

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackStoreApplication: vi.fn() }))
// The studio as the wizard sees it: the choice it holds, and the summary it reports.
const st = vi.hoisted(() => ({ summary: null as unknown }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/SiteStudio', async orig => ({
  ...(await orig<object>()),
  default: ({ mode, onModeChange, onSummary }: { mode: string | null; onModeChange: (m: string) => void; onSummary: (s: unknown) => void }) => (
    <div>
      <p>Chosen: {mode ?? 'nothing'}</p>
      <button type="button" onClick={() => onModeChange('theme')}>Take a theme</button>
      <button type="button" onClick={() => onModeChange('self')}>Take the standard design</button>
      <button type="button" onClick={() => onSummary(st.summary)}>Studio read</button>
    </div>
  ),
}))

// The welcome gift's own reading of the studio.
const gift = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<object>()), studioGet: gift.get }))

// The other steps of an application, as good as filled in.
vi.mock('@controller/app/(ecom)/ecom/onboard/kyb', async orig => ({ ...(await orig<object>()), businessIssue: () => null, gstIssue: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/store-details', async orig => ({ ...(await orig<object>()), storeDetailsProblem: () => null }))
vi.mock('@controller/lib/catalog/compliance', async orig => ({ ...(await orig<object>()), complianceProblem: () => null }))

import OnboardWizard from '@controller/app/(ecom)/ecom/onboard/OnboardWizard'
import { stepIndex } from '@controller/app/(ecom)/ecom/onboard/steps'

const drafts: { step: number; data: { site?: Record<string, unknown> } }[] = []
/** Every application sent, and the server's answers to them, in order. */
const sent: Record<string, unknown>[] = []
let answers: Response[] = []
let backup: object = {}
beforeEach(() => {
  drafts.length = 0
  sent.length = 0
  answers = []
  backup = {}
  localStorage.clear()
  gift.get.mockReset().mockResolvedValue({})
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ecom/onboard/draft' && init?.method === 'POST') drafts.push(JSON.parse(String(init.body)))
    if (url === '/api/ecom/coupons') return new Response(JSON.stringify({ coupons: [], offer: null }))
    if (url === '/api/ecom/onboard/restore-available') return new Response(JSON.stringify(backup))
    if (url === '/api/ecom/onboard/submit') {
      sent.push(JSON.parse(String(init?.body)))
      return answers.shift() ?? new Response('{}')
    }
    return new Response('{}')
  }))
})
afterEach(() => vi.unstubAllGlobals())

const SITE = stepIndex('site')
const wizard = (site?: object, more: object = {}) =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <OnboardWizard
          owner={{ email: 'owner@example.com', name: null }}
          plans={[{ slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499' }]}
          yearlyMonths={10}
          initialDraft={{ current_step: SITE, data: { stepId: 'site', planSlug: 'grow', interval: 'monthly', displayName: 'Asha Silks', ...(site ? { site } : {}), ...more } }}
        />
      </ConfirmProvider>
    </ToastProvider>
  )
const studioReads = (summary: object) => {
  st.summary = sum(summary)
  fireEvent.click(screen.getByRole('button', { name: 'Studio read' }))
}
const sum = (over: object) => ({ free: 'available', ready: false, pages: 0, style: null, themed: false, description: '', references: [], ...over })
const continueBtn = () => screen.getByRole('button', { name: 'Continue →' })

describe('OnboardWizard: Your site', () => {
  it('shows the welcome gift until a design is chosen', async () => {
    gift.get.mockResolvedValue({ ai: { available: true }, session: null, allowance: { free: 'available', payFirst: true } })
    wizard()
    expect(await screen.findByRole('status', { name: 'A gift for you' }, { timeout: 3000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Take a theme' }))
    await waitFor(() => expect(screen.queryByRole('status', { name: 'A gift for you' })).toBeNull())
  })

  it('starts with nothing chosen: Continue waits, and the standard design goes on with one click', async () => {
    wizard()
    expect(await screen.findByText('Chosen: nothing')).toBeInTheDocument()
    expect(screen.getByText('To continue: Choose a design for your site. Our standard design is free.')).toBeInTheDocument()
    expect(continueBtn()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Go on with the standard design' }))
    await waitFor(() => expect(drafts.at(-1)?.data.site).toMatchObject({ mode: 'self', skip: true }))
    expect(drafts.at(-1)?.step).toBe(SITE + 1)
  })

  it('an older draft keeps its theme, which is paid for here before Continue opens', async () => {
    wizard({ mode: 'theme' })
    expect(await screen.findByText('Chosen: theme')).toBeInTheDocument()
    // The studio not read yet: no reason given, and nothing to go on with.
    expect(screen.queryByText(/To continue:/)).toBeNull()
    expect(continueBtn()).toBeDisabled()
    st.summary = sum({ pay: 'here' })
    fireEvent.click(screen.getByRole('button', { name: 'Studio read' }))
    expect(await screen.findByText('To continue: Pay for the design above, or take our standard design, which is free.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go on with the standard design' })).toBeInTheDocument()
    st.summary = sum({ pay: 'theme' })
    fireEvent.click(screen.getByRole('button', { name: 'Studio read' }))
    await waitFor(() => expect(continueBtn()).toBeEnabled())
    expect(screen.queryByText(/To continue:/)).toBeNull()
  })

  it('saves a choice on the draft the moment it is made', async () => {
    wizard()
    fireEvent.click(await screen.findByRole('button', { name: 'Take a theme' }))
    await waitFor(() => expect(drafts.at(-1)?.data.site).toMatchObject({ mode: 'theme', skip: false }))
    expect(drafts.at(-1)?.step).toBe(SITE)
  })

  it('a design that is paid for is given up only once the owner says so', async () => {
    wizard({ mode: 'theme' })
    await screen.findByText('Chosen: theme')
    studioReads({ pay: 'theme' })
    await waitFor(() => expect(continueBtn()).toBeEnabled())
    drafts.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Take the standard design' }))
    const ask = await screen.findByRole('dialog', { name: 'Go on without the design you paid for?' })
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Chosen: theme')).toBeInTheDocument()
    expect(drafts).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Take the standard design' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Go on without it' }))
    expect(await screen.findByText('Chosen: self')).toBeInTheDocument()
    await waitFor(() => expect(drafts.at(-1)?.data.site).toMatchObject({ mode: 'self', skip: true }))
  })

  it('with a theme paid for and the AI’s design not, the way out leads back to the theme', async () => {
    wizard({ mode: 'ai', description: 'Handloom silk sarees' })
    await screen.findByText('Chosen: ai')
    studioReads({ pay: 'theme', description: 'Handloom silk sarees' })
    expect(await screen.findByText('To continue: Pay for the design above, or go back to the theme you paid for.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go on with the standard design' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Go back to my theme' }))
    expect(await screen.findByText('Chosen: theme')).toBeInTheDocument()
    await waitFor(() => expect(drafts.at(-1)).toMatchObject({ step: SITE, data: { site: { mode: 'theme' } } }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('nothing to choose or pay for when the earlier store’s site comes back with its data', async () => {
    backup = { available: true, capturedAt: '2026-11-20T10:00:00Z' }
    wizard({ mode: 'ai' }, { restorePreviousData: true })
    expect(await screen.findByText(/^Your earlier site comes back with your store’s data, so there’s no design/)).toBeInTheDocument()
    expect(screen.queryByText(/^Chosen:/)).toBeNull()
    expect(screen.queryByText(/To continue:/)).toBeNull()
    expect(continueBtn()).toBeEnabled()
  })
})

describe('OnboardWizard: sending an application that leaves out a paid design', () => {
  const REVIEW = stepIndex('review')
  const filled = {
    slug: 'asha-silks', logoS3Key: 'logos/a.png', productCats: ['Clothing'], bankVerified: true, ownerName: 'Asha Rao', mobile: '9999900000', legalsAccepted: true,
    wh: { originPincode: '600001', pickupLocation: 'Shop', sellerName: 'Asha Silks', sellerAddress: '1 Market Road', sellerPhone: '9999900000' },
  }
  const unused = () => new Response(JSON.stringify({ code: 'design_unused', error: 'You’ve already paid for a site design, but this application doesn’t use it.' }), { status: 409 })
  const send = async () => {
    render(
      <ToastProvider>
        <ConfirmProvider>
          <OnboardWizard
            owner={{ email: 'owner@example.com', name: null }}
            plans={[{ slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499' }]}
            yearlyMonths={10}
            initialDraft={{ current_step: REVIEW, data: { stepId: 'review', planSlug: 'grow', interval: 'monthly', displayName: 'Asha Silks', site: { mode: 'self', skip: true }, ...filled } }}
          />
        </ConfirmProvider>
      </ToastProvider>
    )
    const submit = await screen.findByRole('button', { name: /^Submit for approval/ })
    await waitFor(() => expect(submit).toBeEnabled())
    drafts.length = 0
    fireEvent.click(submit)
  }

  it('asks with the server’s words, then sends it again as the owner wants it', async () => {
    answers = [unused()]
    await send()
    const ask = await screen.findByRole('dialog', { name: 'Go on without the design you paid for?' })
    expect(ask).toHaveTextContent('this application doesn’t use it')
    // What the server judges by was saved first.
    expect(drafts.at(-1)?.data.site).toMatchObject({ mode: 'self' })
    expect(sent).toHaveLength(1)
    expect(sent[0].withoutDesign).toBeUndefined()
    fireEvent.click(within(ask).getByRole('button', { name: 'Go on without it' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1].withoutDesign).toBe(true)
  })

  it('or goes back to Your site and sends nothing', async () => {
    answers = [unused()]
    await send()
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Go on without the design you paid for?' })).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Chosen: self')).toBeInTheDocument()
    expect(sent).toHaveLength(1)
  })
})
