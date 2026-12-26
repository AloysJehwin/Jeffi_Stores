import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { asAdmin } from '../_support'

const sp = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/x', useSearchParams: () => sp }))

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

const totals = { messages: 9, broadcasts: 1, emails: 9, whatsapp: 0, sms: 0, failed: 0, failure_rate: 0, wa_cap: 0, spend: 0, priced: 0 }
const channel = (name: string) => ({ channel: name, sent: 1, delivered: 1, failed: 0, spend: 0, total: 1 })
let loading = false
vi.mock('@/components/admin/overview/kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/admin/overview/kit')>()),
  usePeriod: () => [{ from: '2026-11-01', to: '2026-11-30' }, vi.fn()],
  useOverviewData: () => ({
    data: loading ? null : {
      bucket: 'day', current: totals, previous_totals: totals, channels: [channel('email'), channel('whatsapp'), channel('sms')], failures: [], series: [],
      broadcasts: [], templates: [], state: { scheduled: 0, drafts: 0, next_scheduled: null }, attention: [],
    },
    error: null, loading, reload: vi.fn(),
  }),
}))
vi.mock('@/components/admin/dashboard/Charts', () => ({ TrendChart: ({ series }: { series: { label: string }[] }) => <p>{series.map(s => s.label).join('|')}</p> }))

import MessagingOverview from '@admin/app/(admin)/admin/marketing/messaging/_components/MessagingOverview'
import { ReachCard } from '@admin/app/(admin)/admin/crm/_board/Engagement'

const reach = { customers: 4, emailSent: 3, emailFailed: 0, whatsappSent: 2, whatsappFailed: 0, smsSent: 1, smsFailed: 0, hasEmail: 4, hasPhone: 2, marketingOptIn: 1 }

describe('the channels a store can write on', () => {
  beforeEach(() => {
    region = undefined
    loading = false
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
  })
  const page = () => render(asAdmin(<ConfirmProvider><MessagingOverview /><ReachCard reach={reach as never} /></ConfirmProvider>)).container.textContent ?? ''

  it('counts WhatsApp and SMS, their price and their templates in India', () => {
    const text = page()
    for (const word of ['WhatsApp', 'SMS', 'Spend', 'Templates used']) expect(text).toContain(word)
    expect(screen.getByText('Email|WhatsApp|SMS|App push|Failed')).toBeInTheDocument()
  })

  it('leaves them out abroad, while loading too', () => {
    region = GERMANY
    const text = page()
    for (const word of ['WhatsApp', 'SMS', 'Spend', 'Templates used']) expect(text).not.toContain(word)
    expect(screen.getByText('Email|App push|Failed')).toBeInTheDocument()
    loading = true
    for (const word of ['WhatsApp', 'SMS', 'Spend', 'Templates used']) expect(page()).not.toContain(word)
  })
})
