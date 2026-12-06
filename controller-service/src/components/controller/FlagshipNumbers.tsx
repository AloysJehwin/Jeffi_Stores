'use client'

import { useTranslations } from 'next-intl'
import SenderCard, { AUDIENCE_LABEL, CHANNEL_LABEL } from '@/components/admin/messaging/SenderCard'
import NumberBuyPanel from '@/components/admin/messaging/NumberBuyPanel'
import { Card } from '@/components/admin/kit/layout'
import { AUDIENCE_CHANNELS, PLATFORM_TENANT_ID, type SenderAudience } from '@/lib/messaging/audiences'
import type { TenantSenderMeta } from '@/lib/messaging/tenant-senders'

// The flagship's three numbers, edited by its administrator. Empty customer-facing = the platform default
// (the messaging env); empty admin-facing or ecom = the customer-facing number. Admin-facing and ecom can also be
// bought in one step; customer-facing can't: a bought one would take live shopper messages before WhatsApp approves it.

type Channel = 'sms' | 'whatsapp'

// i18n-keys: controller.console.numbers.blurbs.*
// i18n-keys: controller.console.numbers.audiences.*
const GROUPS: { audience: SenderAudience; blurb: string }[] = [
  { audience: 'customer', blurb: 'numbers.blurbs.customer' },
  { audience: 'admin', blurb: 'numbers.blurbs.admin' },
  { audience: 'ecom', blurb: 'numbers.blurbs.ecom' },
]

export default function FlagshipNumbers({ senders, storeName, dltHeaders = [] }: { senders: TenantSenderMeta[]; storeName: string; dltHeaders?: string[] }) {
  const t = useTranslations('controller.console')
  const find = (ch: Channel, a: SenderAudience) => senders.find(s => s.channel === ch && s.audience === a) ?? null
  const audienceName = (a: SenderAudience) => (t.has(`numbers.audiences.${a}`) ? t(`numbers.audiences.${a}`) : AUDIENCE_LABEL[a])
  return (
    <div className="space-y-5">
      <p className="text-sm text-foreground-muted">
        {t.rich('numbers.intro', {
          url: 'https://jeffistores.in/api/webhooks/twilio',
          code: chunks => <code className="font-mono text-xs">{chunks}</code>,
        })}
      </p>
      {GROUPS.map(g => (
        <Card
          key={g.audience}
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
                empty={
                  g.audience === 'customer'
                    ? t('numbers.emptyCustomer', { channel: CHANNEL_LABEL[ch] })
                    : t('numbers.emptyOther', { channel: CHANNEL_LABEL[ch] })
                }
                badge={sender =>
                  sender?.status === 'pending'
                    ? { tone: 'amber', label: t('numbers.badge.waiting') }
                    : sender
                      ? { tone: 'green', label: t('numbers.badge.own') }
                      : { tone: 'muted', label: g.audience === 'customer' ? t('numbers.badge.platformDefault') : t('numbers.badge.usesCustomer') }
                }
              />
            ))}
          </div>
        </Card>
      ))}
      <p className="text-xs text-foreground-muted">{t('numbers.keysNote')}</p>
    </div>
  )
}
