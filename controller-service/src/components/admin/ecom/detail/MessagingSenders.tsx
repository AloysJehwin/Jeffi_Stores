'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import SenderCard, { CHANNEL_LABEL } from '@/components/admin/messaging/SenderCard'
import NumberBuyPanel from '@/components/admin/messaging/NumberBuyPanel'
import { AUDIENCE_CHANNELS, type SenderAudience } from '@/lib/messaging/audiences'
import type { TenantSenderMeta } from '@/lib/messaging/tenant-senders'
import type { EntitlementState, MessagingAddonStatus } from '@/lib/billing/messaging-addon'
import { dateIN } from '../cells'

// A store's numbers, set by the platform administrator: customer-facing (shoppers: orders, OTPs, support, the
// shopper assistant) and admin-facing (staff: the admin assistant, staff OTPs). The store's own Settings → Numbers
// shows them read-only. An admin-facing number left empty falls back to the customer-facing one.

type Channel = 'sms' | 'whatsapp'

// title and blurb are keys. i18n-keys: controller.console.tenantDetail.messaging.*
const GROUPS: { audience: SenderAudience; title: string; blurb: string }[] = [
  { audience: 'customer', title: 'customerTitle', blurb: 'customerBlurb' },
  { audience: 'admin', title: 'adminTitle', blurb: 'adminBlurb' },
]

export default function MessagingSenders({
  tenantId,
  storeName,
  addon,
  senders,
  entitlement: initial,
  dltHeaders = [],
  platformDefault,
}: {
  /** Jeffi Stores only: what its customer-facing messages go out from with no number saved (the platform's env). */
  platformDefault?: Partial<Record<Channel, { provider: string; from: string } | null>>
  /** The platform's registered DLT headers, for an India SMS (DLT) sender. */
  dltHeaders?: string[]
  tenantId: string
  storeName: string
  addon: MessagingAddonStatus
  senders: TenantSenderMeta[]
  entitlement: Record<Channel, EntitlementState>
}) {
  const [entitlement, setEntitlement] = useState(initial)
  const t = useTranslations('controller.console')
  const locale = useLocale()
  // SMS and WhatsApp are product names.
  const tierName = (tier: MessagingAddonStatus['tier']) =>
    tier === 'sms' ? 'SMS' : tier === 'whatsapp' ? 'WhatsApp' : t(`tenantDetail.messaging.tier.${tier}`)
  const find = (channel: Channel, audience: SenderAudience) => senders.find(s => s.channel === channel && s.audience === audience) ?? null
  const url = (channel: Channel, audience: SenderAudience) => `/api/admin/ecom/${tenantId}/messaging-senders/${channel}?audience=${audience}`

  return (
    <div className="space-y-5 max-md:space-y-4 min-w-0">
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-foreground-muted font-medium">{t('tenantDetail.messaging.addon')}</dt>
          <dd className="font-semibold text-foreground mt-0.5">{addon.active || addon.tier === 'none' ? tierName(addon.tier) : t('tenantDetail.messaging.lapsed', { tier: tierName(addon.tier) })}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-foreground-muted font-medium">{addon.active ? t('tenantDetail.messaging.paidUntil') : t('tenantDetail.messaging.ended')}</dt>
          <dd className="font-semibold text-foreground mt-0.5">{addon.until ? dateIN(addon.until, locale) : '—'}</dd>
        </div>
      </dl>

      {GROUPS.map((g, i) => (
        <section key={g.audience} className={`space-y-3 min-w-0 ${i > 0 ? 'border-t border-border-default pt-5' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">{t(`tenantDetail.messaging.${g.title}`)}</h3>
              <p className="mt-0.5 text-xs text-foreground-muted">{t(`tenantDetail.messaging.${g.blurb}`)}</p>
            </div>
            <NumberBuyPanel tenantId={tenantId} audience={g.audience} storeName={storeName} rows={senders.filter(s => s.audience === g.audience)} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {AUDIENCE_CHANNELS[g.audience].map(ch => (
              <SenderCard
                key={`${g.audience}-${ch}-${find(ch, g.audience)?.updatedAt ?? 'none'}`}
                url={url(ch, g.audience)}
                dltHeaders={dltHeaders}
                checkUrl={`/api/admin/ecom/${tenantId}/messaging-senders/check-sender-id`}
                channel={ch}
                audience={g.audience}
                initial={find(ch, g.audience)}
                onChange={d => d.entitlement && setEntitlement(e => ({ ...e, [ch]: d.entitlement as EntitlementState }))}
                empty={
                  g.audience === 'customer' && platformDefault?.[ch]
                    ? t('tenantDetail.messaging.platformDefault', { channel: CHANNEL_LABEL[ch], number: platformDefault[ch]!.from })
                    : g.audience === 'customer'
                    ? t('tenantDetail.messaging.noNumberAssigned', { channel: CHANNEL_LABEL[ch] })
                    : t('tenantDetail.messaging.notSet', { channel: CHANNEL_LABEL[ch] })
                }
                badge={sender => {
                  const state = entitlement[ch]
                  if (state === 'addon') return sender ? { tone: 'amber', label: t('tenantDetail.messaging.addonMissing') } : { tone: 'muted', label: t('tenantDetail.messaging.noNumber') }
                  if (!sender && g.audience === 'customer' && platformDefault?.[ch]) return { tone: 'green', label: t('tenantDetail.messaging.platformDefaultBadge') }
                  if (!sender) return g.audience === 'customer' ? { tone: 'muted', label: t('tenantDetail.messaging.noNumber') } : { tone: 'muted', label: t('tenantDetail.messaging.usesCustomer') }
                  if (sender.status === 'pending') return { tone: 'amber', label: t('tenantDetail.messaging.waitingWhatsApp') }
                  return { tone: 'green', label: t('tenantDetail.messaging.live') }
                }}
                note={sender =>
                  entitlement[ch] === 'addon' ? (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      {t(sender ? 'tenantDetail.messaging.notCoveredAssigned' : 'tenantDetail.messaging.notCoveredUnassigned', { channel: CHANNEL_LABEL[ch] })}
                    </p>
                  ) : null
                }
              />
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs text-foreground-muted">
        {t.rich('tenantDetail.messaging.footer', { code: c => <code dir="ltr" className="text-[11px]">{c}</code> })}
      </p>
    </div>
  )
}
