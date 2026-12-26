import Link from 'next/link'
import type { ReactNode } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { Globe, Headset, MessageCircle, MessageSquareText, MessagesSquare, Phone, ShoppingBag, Store, Users, Webhook } from 'lucide-react'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getHost } from '@/lib/tenancy/get-host'
import { ap } from '@/lib/shared/admin-path'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { CHANNEL_LABEL, PLATFORM_TENANT_ID, type MessagingChannel, type SenderAudience } from '@/lib/messaging/audiences'
import { numberMap, reachesAdmin, showNumber, usesAbroad, type NumberSource, type NumberUse } from '@/lib/messaging/number-map'
import { listTenantSenders, reachOf } from '@/lib/messaging/tenant-senders'
import { isEuMember } from '@/lib/legals/europe'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { countryNames } from '@/lib/shared/address-formats'
import { platformDefaultSenders } from '@/lib/shared/messaging'
import { CopyValue } from '@/components/admin/kit/actions'
import { Card } from '@/components/admin/kit/layout'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'

// Settings → Numbers, read-only: who gets a message, the number it goes out from and what it is used for, then the
// numbers printed on the site and papers. A store's senders and their credentials are set in the controller.

const GROUP_ICON: Record<SenderAudience, typeof Store> = { customer: ShoppingBag, admin: Headset, inbox: MessagesSquare, ecom: Store, api: Webhook, team: Users }
const CHANNEL_ICON: Record<MessagingChannel, typeof Store> = { whatsapp: MessageCircle, sms: MessageSquareText }
const SOURCE_TONE: Record<NumberSource, Tone> = { own: 'green', platform: 'green', customer: 'blue', none: 'muted' }
const linkCls = 'text-xs font-medium text-primary-600 hover:underline dark:text-primary-400 max-md:relative max-md:hit-44'

function Group({ icon: Icon, title, hint, children }: { icon: typeof Store; title: string; hint: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-3 border-t border-border-default py-4 first:border-t-0 first:pt-0 last:pb-0 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="flex min-w-0 gap-2.5">
        <Icon size={18} className="mt-0.5 shrink-0 text-foreground-muted" aria-hidden />
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>
        </div>
      </div>
      <ul className="min-w-0 space-y-4">{children}</ul>
    </div>
  )
}

function Row({ icon: Icon, label, number, empty, use, badge, note, action }: {
  icon: typeof Store
  label: string
  number: string | null
  empty: string
  use: string
  badge?: { tone: Tone; label: string }
  note?: string
  action?: ReactNode
}) {
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto]">
      <p className="col-span-2 flex items-center gap-1.5 text-xs font-medium text-foreground-muted sm:col-span-1 sm:h-6">
        <Icon size={14} className="shrink-0" aria-hidden /> {label}
      </p>
      <div className="min-w-0">
        {number ? (
          <p className="flex min-h-6 min-w-0 items-center gap-1 text-base font-semibold tabular-nums text-foreground">
            <span dir="ltr" className="min-w-0 break-words">{showNumber(number)}</span>
            <CopyValue value={number} />
          </p>
        ) : (
          <p className="flex min-h-6 items-center text-sm text-foreground-muted">{empty}</p>
        )}
        <p className="text-xs text-foreground-muted">{use}</p>
        {note && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{note}</p>}
      </div>
      <div className="flex h-6 shrink-0 items-center gap-2">
        {badge && <span className={badgeCls(badge.tone)}>{badge.label}</span>}
        {action}
      </div>
    </li>
  )
}

export default async function NumbersPanel({ canOpenInbox = false }: { canOpenInbox?: boolean }) {
  const t = await getTranslations('admin.core')
  const [tenantId, host, region, locale] = await Promise.all([billingTenantId(), getHost(), getStoreRegion(), getLocale()])
  const flagship = tenantId === PLATFORM_TENANT_ID
  // Uncached read: Get a number's router.refresh() shows the bought number at once.
  const [senders, platform, controls] = await Promise.all([
    listTenantSenders(tenantId),
    flagship ? platformDefaultSenders().catch(() => null) : null,
    getSiteControls(),
  ])
  const all = numberMap(tenantId, senders, platform)
  // Outside India only the store's own numbers send, and only the order updates a shopper asked for.
  const reach = region.isIndia ? null : reachOf(senders)
  const uses = reach ? usesAbroad(all) : all
  const wordsFor = (u: NumberUse) => {
    if (!reach) return t(`settings.numbers.use.${u.audience}_${u.channel}`)
    if (u.channel === 'whatsapp') return t('settings.numbers.use.abroad_whatsapp')
    return reach.sms.length ? t('settings.numbers.use.abroad_sms', { countries: countryNames(reach.sms, locale) }) : t('settings.numbers.notSending')
  }
  const groups = [...new Set(uses.map(u => u.audience))]
  const { phone, whatsapp } = controls.identity
  const change = (
    <Link href={ap('/admin/settings/site-controls?tab=store', host)} className={linkCls}>
      {t('settings.numbers.change')}
    </Link>
  )
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <p className="text-sm text-foreground-muted">
        {flagship ? t('settings.numbers.flagshipIntro') : t('settings.numbers.storeIntro')}
      </p>
      <Card title={t('settings.numbers.sendTitle')} hint={t('settings.numbers.sendHint')}>
        {/* i18n-keys: admin.core.settings.numbers.groups.* */}
        {/* i18n-keys: admin.core.settings.numbers.groupHints.* */}
        {!uses.length && <p className="text-sm text-foreground-muted">{t('siteControls.region.messaging')}</p>}
        {groups.map(a => (
          <Group key={a} icon={GROUP_ICON[a]} title={t(`settings.numbers.groups.${a}`)} hint={t(`settings.numbers.groupHints.${a}`)}>
            {/* i18n-keys: admin.core.settings.numbers.use.* */}
            {/* i18n-keys: admin.core.settings.numbers.source.* */}
            {uses.filter(u => u.audience === a).map(u => (
              <Row
                key={u.channel}
                icon={CHANNEL_ICON[u.channel]}
                label={CHANNEL_LABEL[u.channel]}
                number={u.number}
                empty={u.source === 'none' ? t('settings.numbers.notSending') : t('settings.numbers.platformDefault')}
                use={wordsFor(u)}
                badge={{ tone: SOURCE_TONE[u.source], label: t(`settings.numbers.source.${u.source}`) }}
                note={u.pending ? t('settings.numbers.pending', { number: showNumber(u.pending) }) : undefined}
                action={a === 'inbox' && canOpenInbox ? <Link href={ap('/admin/whatsapp', host)} className={linkCls}>{t('settings.numbers.openInbox')}</Link> : undefined}
              />
            ))}
          </Group>
        ))}
      </Card>
      <Card title={t('settings.numbers.shownTitle')} hint={t('settings.numbers.shownHint')}>
        <Group icon={Globe} title={t('settings.numbers.shown.title')} hint={t('settings.numbers.shown.hint')}>
          <Row icon={Phone} label={t('settings.numbers.shown.phone')} number={phone || null} empty={t('settings.numbers.notSet')} use={isEuMember(region.country) ? t('settings.numbers.shown.phoneUseEu') : t('settings.numbers.shown.phoneUse')} action={change} />
          <Row
            icon={MessageCircle}
            label={t('settings.numbers.shown.whatsapp')}
            number={whatsapp ? `+${whatsapp}` : null}
            empty={t('settings.numbers.notSet')}
            use={t('settings.numbers.shown.whatsappUse')}
            note={region.isIndia && whatsapp && !reachesAdmin(uses, whatsapp) ? t('settings.numbers.shown.unlinked') : undefined}
            action={change}
          />
        </Group>
      </Card>
    </div>
  )
}
