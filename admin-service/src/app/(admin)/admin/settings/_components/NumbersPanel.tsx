import { getTranslations } from 'next-intl/server'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { AUDIENCE_CHANNELS, PLATFORM_TENANT_ID, audiencesFor, type SenderAudience } from '@/lib/messaging/audiences'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { AUDIENCE_LABEL, CHANNEL_LABEL } from '@/components/admin/messaging/SenderCard'
import { Card } from '@/components/admin/kit/layout'

// Settings → Numbers: the numbers in use, read-only. A store's numbers and their credentials, and the flagship's,
// are set in the controller.

export default async function NumbersPanel() {
  const t = await getTranslations('admin.core')
  const tenantId = await billingTenantId()
  const flagship = tenantId === PLATFORM_TENANT_ID
  // Uncached read: Get a number's router.refresh() shows the bought number at once.
  const senders = await listTenantSenders(tenantId)

  const number = (a: SenderAudience, ch: 'whatsapp' | 'sms') => senders.find(s => s.audience === a && s.channel === ch && s.status === 'active')?.sender ?? null
  return (
    <div className="p-4 sm:p-6 space-y-5">
      <p className="text-sm text-foreground-muted">
        {flagship ? t('settings.numbers.flagshipIntro') : t('settings.numbers.storeIntro')}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* i18n-keys: admin.core.settings.numbers.use.* */}
        {audiencesFor(tenantId).map(a => (
          <Card key={a} title={AUDIENCE_LABEL[a]} hint={t(`settings.numbers.use.${a}`)}>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {AUDIENCE_CHANNELS[a].map(ch => {
                const n = number(a, ch)
                return (
                  <div key={ch} className="min-w-0">
                    <dt className="text-xs text-foreground-muted">{CHANNEL_LABEL[ch]}</dt>
                    <dd className="mt-0.5 font-medium text-foreground break-all">
                      {n ?? (a === 'customer' ? (flagship ? t('settings.numbers.platformDefault') : t('settings.numbers.notAssigned')) : t('settings.numbers.sameAsCustomer'))}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </Card>
        ))}
      </div>
    </div>
  )
}
