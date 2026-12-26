import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/marketing/messaging/new',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }), useToastOptional: () => null }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/hooks/useStoreFlags', async orig => ({ ...(await orig<any>()), useMessagingChannels: () => ({ sms: true, whatsapp: true, push: true }) }))
vi.mock('@/hooks/useDraftLock', async orig => ({
  ...(await orig<any>()),
  useDraftLock: () => ({ lock: null, loaded: true, isMine: true, claimable: false, readOnly: false, closed: false, viewers: [], markLocked: vi.fn(), setUnsaved: vi.fn(), release: vi.fn() }),
}))
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => ({ sessionId: null, save: vi.fn(), cancel: vi.fn() }) }))

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import NewMessagePage from '@admin/app/(admin)/admin/marketing/messaging/new/page'

const campaign = {
  status: 'draft', title: 'News', subject: '', template_key: 'library', wizard_step: 2, audience_type: 'all', audience_filter: {},
  channels: { push: { title: 'Hi {firstName}, new in store', body: 'Have a look' } },
}

describe('new message page', () => {
  beforeEach(() => {
    region = undefined
    window.history.replaceState(null, '', '/admin/marketing/messaging/new?draftId=d1')
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url === '/api/admin/mailer/d1' ? { campaign } : {}) })))
  })

  it("greets a neutral customer in the preview of a store abroad, India's as it was", async () => {
    render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
    expect(await screen.findAllByText('Hi Priya, new in store')).not.toHaveLength(0)
    cleanup()
    region = GERMANY
    render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
    expect(await screen.findAllByText('Hi Alex, new in store')).not.toHaveLength(0)
    expect(screen.queryByText(/Priya/)).not.toBeInTheDocument()
  })
})
