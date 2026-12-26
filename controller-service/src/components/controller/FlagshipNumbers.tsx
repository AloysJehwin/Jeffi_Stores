'use client'

import { useTranslations } from 'next-intl'
import SenderCard, { AUDIENCE_LABEL, CHANNEL_LABEL } from '@/components/admin/messaging/SenderCard'
import NumberBuyPanel from '@/components/admin/messaging/NumberBuyPanel'
import { Card } from '@/components/admin/kit/layout'
import { AUDIENCE_CHANNELS, PLATFORM_TENANT_ID, type SenderAudience } from '@/lib/messaging/audiences'
import type { TenantSenderMeta } from '@/lib/messaging/tenant-senders'

// The platform's own numbers: the ecom portal's (store owners), the WhatsApp API and SMS service's (dedicated: nothing
// else may use it) and Team WhatsApp (hand-off chats). Jeffi Stores' customer- and admin-facing numbers are on its store
// page (Stores > Jeffi Stores > Numbers), like any store's. Empty ecom = the customer number; empty API service = the
// ecom number (flagged as a crossing above); empty Team WhatsApp = no team chats. A save that crosses roles is refused.

type Channel = 'sms' | 'whatsapp'

// i18n-keys: controller.console.numbers.blurbs.*
// i18n-keys: controller.console.numbers.audiences.*
// i18n-keys: controller.console.numbers.badge.*
// i18n-keys: controller.console.numbers.emptyApi
// i18n-keys: controller.console.numbers.emptyTeam
const GROUPS: { audience: SenderAudience; blurb: string }[] = [
  { audience: 'ecom', blurb: 'numbers.blurbs.ecom' },
  { audience: 'api', blurb: 'numbers.blurbs.api' },
  { audience: 'team', blurb: 'numbers.blurbs.team' },
]
const EMPTY_KEY: Partial<Record<SenderAudience, string>> = { customer: 'numbers.emptyCustomer', api: 'numbers.emptyApi', team: 'numbers.emptyTeam' }
const FALLBACK_BADGE: Partial<Record<SenderAudience, string>> = { customer: 'numbers.badge.platformDefault', api: 'numbers.badge.usesEcom', team: 'numbers.badge.noNumber' }

export default function FlagshipNumbers({ senders, storeName, dltHeaders = [] }: { senders: TenantSenderMeta[]; storeName: string; dltHeaders?: string[] }) {
  const t = useTranslations('controller.console')
  const find = (ch: Channel, a: SenderAudience) => senders.find(s => s.channel === ch && s.audience === a) ?? null
  const audienceName = (a: SenderAudience) => (t.has(`numbers.audiences.${a}`) ? t(`numbers.audiences.${a}`) : AUDIENCE_LABEL[a])
  return (
    <div className="space-y-5 max-md:space-y-4">
      <p className="text-sm text-foreground-muted">
        {t.rich('numbers.intro', {
          url: 'https://jeffistores.in/api/webhooks/twilio',
          code: chunks => <code dir="ltr" className="font-mono text-xs">{chunks}</code>,
        })}
      </p>
      {GROUPS.map(g => (
        <div key={g.audience} id={g.audience} className="scroll-mt-20">
        <Card
          title={audienceName(g.audience)}
          hint={t(g.blurb)}
          action={
            g.audience === 'customer' ? undefined : (
              <NumberBuyPanel tenantId={PLATFORM_TENANT_ID} audience={g.audience} storeName={storeName} rows={senders.filter(s => s.audience === g.audience)} />
            )
          }
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {AUDIENCE_CHANNELS[g.audience].map(ch => (
              <SenderCard
                key={`${g.audience}-${ch}-${find(ch, g.audience)?.updatedAt ?? 'none'}`}
                url={`/api/admin/settings/messaging-numbers/${ch}?audience=${g.audience}`}
                dltHeaders={dltHeaders}
                checkUrl="/api/admin/settings/messaging-numbers/check-sender-id"
                channel={ch}
                audience={g.audience}
                initial={find(ch, g.audience)}
                empty={t(EMPTY_KEY[g.audience] ?? 'numbers.emptyOther', { channel: CHANNEL_LABEL[ch] })}
                badge={sender =>
                  sender?.status === 'pending'
                    ? { tone: 'amber', label: t('numbers.badge.waiting') }
                    : sender
                      ? { tone: 'green', label: t('numbers.badge.own') }
                      : { tone: g.audience === 'team' ? 'amber' : 'muted', label: t(FALLBACK_BADGE[g.audience] ?? 'numbers.badge.usesCustomer') }
                }
              />
            ))}
          </div>
        </Card>
        </div>
      ))}
      <p className="text-xs text-foreground-muted">{t('numbers.keysNote')}</p>
    </div>
  )
}
