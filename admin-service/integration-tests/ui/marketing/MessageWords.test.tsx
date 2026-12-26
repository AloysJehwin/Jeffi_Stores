import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asAdmin } from '../_support'

const ID = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
const message = (over: Record<string, unknown> = {}): any => ({
  id: ID, title: 'Your order', template_key: 'custom', channels: null, subject: 'Your order', template_data: {}, audience_type: 'specific_user', audience_filter: {},
  recipient_count: 1, status: 'sent', scheduled_at: null, sent_at: '2026-12-26T04:30:00Z', created_at: '2026-12-26T04:30:00Z', ...over,
})
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  usePathname: () => '/admin/marketing/messaging',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/hooks/useSendMessage', () => ({ useSendMessage: () => ({ send: vi.fn(), sendingId: null, dialog: null }) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: async (sql: string) => (sql.includes('FROM email_campaigns') ? message() : null), queryMany: async () => [], queryCount: async () => 0 }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'admin.shop.test' }))
vi.mock('@/lib/push/broadcast', () => ({ campaignPushReport: async () => null }))
vi.mock('@/lib/push/send', () => ({ pushReady: () => true }))
vi.mock('@/lib/i18n/store-formatters', async orig => {
  const { regionFormatters } = await orig<typeof import('@/lib/i18n/store-formatters')>()
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreFormatters: async () => regionFormatters('en', INDIA_REGION) }
})
vi.mock('@/components/admin/AutoRefresh', () => ({ default: () => null }))
vi.mock('@/components/admin/DispatchCampaignButton', () => ({ default: () => null }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: () => null }))
vi.mock('@/components/admin/share/ShareMenu', () => ({ default: () => null }))
vi.mock('@/components/admin/translations/RecordTabs', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/admin/translations/TranslationsPanel', () => ({ default: () => null }))
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: any) => <div>{children}</div> }))

import MailerMobileList from '@admin/app/(admin)/admin/marketing/messaging/_components/MailerMobileList'
import MessagePage from '@admin/app/(admin)/admin/marketing/messaging/[id]/view/page'

describe('a message to one customer', () => {
  it('reads "1 recipient" in the list on phones', () => {
    const rows = [message(), message({ id: 'm2', title: 'Diwali', audience_type: 'all', recipient_count: 1234 })]
    render(asAdmin(<MailerMobileList campaigns={rows} templateLabels={{ custom: 'Custom' }} statusStyles={{}} currentListUrl="/admin/marketing/messaging" />))
    expect(screen.getByText('1 recipient')).toBeInTheDocument()
    expect(screen.getByText('1234 recipients')).toBeInTheDocument()
    expect(screen.getByText('Custom · one customer')).toBeInTheDocument()
  })

  it("names its audience in words on the message's page", async () => {
    render(asAdmin(await MessagePage({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) })))
    expect(screen.getByText('One customer')).toBeInTheDocument()
    expect(screen.queryByText('specific user')).toBeNull()
  })
})
