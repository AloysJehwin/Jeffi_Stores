import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

// Your site in the wizard: nothing chosen on a new application, a theme or the AI paid for right there before Continue,
// our standard design always one click away, and the choice saved the moment it is made.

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
      <button type="button" onClick={() => onSummary(st.summary)}>Studio read</button>
    </div>
  ),
}))

// The welcome gift's own reading of the studio.
const gift = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<object>()), studioGet: gift.get }))

import OnboardWizard from '@controller/app/(ecom)/ecom/onboard/OnboardWizard'
import { stepIndex } from '@controller/app/(ecom)/ecom/onboard/steps'

const drafts: { step: number; data: { site?: Record<string, unknown> } }[] = []
beforeEach(() => {
  drafts.length = 0
  localStorage.clear()
  gift.get.mockReset().mockResolvedValue({})
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ecom/onboard/draft' && init?.method === 'POST') drafts.push(JSON.parse(String(init.body)))
    if (url === '/api/ecom/coupons') return new Response(JSON.stringify({ coupons: [], offer: null }))
    return new Response('{}')
  }))
})
afterEach(() => vi.unstubAllGlobals())

const SITE = stepIndex('site')
const wizard = (site?: object) =>
  render(
    <ToastProvider>
      <OnboardWizard
        owner={{ email: 'owner@example.com', name: null }}
        plans={[{ slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499' }]}
        yearlyMonths={10}
        initialDraft={{ current_step: SITE, data: { stepId: 'site', planSlug: 'grow', interval: 'monthly', displayName: 'Asha Silks', ...(site ? { site } : {}) } }}
      />
    </ToastProvider>
  )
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
})
