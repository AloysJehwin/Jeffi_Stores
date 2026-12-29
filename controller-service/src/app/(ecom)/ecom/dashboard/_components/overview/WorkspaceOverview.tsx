import Link from 'next/link'
import type { ReactNode } from 'react'
import { BadgeCheck, KeyRound, PanelsTopLeft, Wallet } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { hasService, type TenantRow } from '@/lib/tenant-registry'
import { SHOWCASE_FREE_DAYS } from '@/lib/showcase/types'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import { secondaryBtn } from '../../../onboard/ui'
import AddStoreClient from '../../add-store/AddStoreClient'
import { Card, Row, StaggerStat } from '../Card'
import { Money, fmtIn } from '../finance'
import { CountUp, Reveal, Stagger } from '../../../_ui/motion'
import GetStarted, { API_SERVICES, type Step } from './GetStarted'
import QuickActions, { type QuickAction } from './QuickActions'
import ServiceCards, { type ServiceCardsProps } from './ServiceCards'
import { fmtDay } from './StoreOverview'
import type { WorkspaceData } from './data'

// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.shared.serviceStatus.*
const linkCls = 'ecom-accent-text mt-4 inline-block text-sm font-semibold hover:underline max-sm:py-3'

export default function WorkspaceOverview({
  tenant,
  services,
  data,
  steps,
  showcaseOnly,
  balance,
  currency,
  cards,
  addOns,
  showcasePrice,
  locale,
  zone,
}: {
  tenant: TenantRow
  services: Record<ApiService, ServiceState>
  data: WorkspaceData
  steps: Step[]
  showcaseOnly: boolean
  /** The wallet's balance as the Wallet page shows it, and its currency. */
  balance: number
  currency: string
  cards: ServiceCardsProps
  addOns: ReactNode
  /** What a Showcase site costs this workspace a month; null without the service. */
  showcasePrice: string | null
  locale: string
  /** The workspace's IANA time zone. */
  zone: string
}) {
  const t = useTranslations('controller.ecom')
  const hasShowcase = hasService(tenant, 'showcase')
  const { usage } = data
  const ready = steps.every(s => s.done)

  const tiles = [
    { key: 'wallet_balance', label: t('overview.walletBalance'), value: <Money value={balance} currency={currency} locale={locale} />, accent: true },
    { key: 'messages', label: t('overview.tiles.messages'), value: usage ? <CountUp value={usage.messages} /> : '—' },
    { key: 'documents', label: t('overview.tiles.documents'), value: usage ? <CountUp value={usage.documents} /> : '—' },
    { key: 'spent', label: t('overview.tiles.spent'), value: usage ? <Money value={Number(usage.spend_paise) / 100} /> : '—' },
  ]
  const actions: QuickAction[] = [
    ...(hasShowcase ? [{ href: '/dashboard/showcase', label: t('overview.links.showcaseSites'), hint: t('overview.actions.hint.showcaseSites'), icon: PanelsTopLeft }] : []),
    ...(showcaseOnly ? [] : [{ href: '/dashboard/api-keys', label: t('overview.links.apiKeys'), hint: t('overview.actions.hint.apiKeys'), icon: KeyRound }]),
    { href: '/dashboard/wallet', label: t('overview.links.walletTopUp'), hint: t('overview.actions.hint.walletTopUp'), icon: Wallet },
    { href: '/dashboard/business', label: t('overview.links.verification'), hint: t('overview.actions.hint.verification'), icon: BadgeCheck },
  ]

  return (
    <>
      {!ready && <GetStarted steps={steps} />}
      {/* A store application in progress: where it stands. */}
      {tenant.store_request && <AddStoreClient tenant={tenant} india={cards.india} />}
      {!ready && addOns}

      {!showcaseOnly && (
        <Stagger>
          <WidgetArea area="portal.overview.workspace.kpis" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {tiles.map(tile => (
              <StaggerStat key={tile.key} label={tile.label} value={tile.value} accent={tile.accent} />
            ))}
          </WidgetArea>
        </Stagger>
      )}

      <QuickActions title={t('overview.quickLinks')} items={actions} />

      <ServiceCards {...cards} />

      {ready && addOns}

      <Reveal>
        <WidgetArea area="portal.overview.workspace.summary" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card key="workspace" title={t('overview.workspace.title')}>
            <div className="space-y-2.5">
              {API_SERVICES.map(s => (
                <Row key={s} label={t(`shared.serviceName.${s}`)} value={t(`shared.serviceStatus.${services[s].status}`)} />
              ))}
              {hasShowcase && <Row label="Showcase" value={t('overview.workspace.added')} />}
              <Row label={t('overview.created')} value={fmtDay(new Date(tenant.created_at), locale, zone)} />
            </div>
            <Link href="/dashboard/services" className={linkCls}>
              {t('overview.workspace.manage')}
            </Link>
          </Card>

          <Card key="billing" title={t('overview.billing.title')}>
            <div className="space-y-2.5">
              <Row label={t('overview.plan')} value={<span className="font-semibold">{t('overview.billing.payAsYouGo')}</span>} />
              {showcaseOnly && <Row label={t('overview.walletBalance')} value={(balance < 0 ? '−' : '') + fmtIn(balance, currency, locale)} />}
              {showcasePrice && <Row label={t('overview.billing.showcaseSite')} value={t('overview.priceMonth', { amount: showcasePrice })} />}
            </div>
            <p className="mt-3 text-sm text-foreground-secondary">
              {hasShowcase ? t('overview.billing.noSubscriptionShowcase', { count: SHOWCASE_FREE_DAYS }) : t('overview.billing.noSubscription')}
            </p>
            <Link href="/dashboard/wallet" className={linkCls}>
              {t('overview.billing.topUp')}
            </Link>
          </Card>
        </WidgetArea>
      </Reveal>

      {!tenant.store_request && (
        <Reveal>
          <Card zari title={t('overview.addStore.title')}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="max-w-xl text-sm text-foreground-secondary">
                {t('overview.addStore.body', { time: t('shared.reviewTime') })}
              </p>
              <Link href="/dashboard/add-store" title={t('overview.addStore.cta')} className={`${secondaryBtn} max-w-full max-md:min-h-control`}>
                <span className="min-w-0 truncate">{t('overview.addStore.cta')}</span>
              </Link>
            </div>
          </Card>
        </Reveal>
      )}
    </>
  )
}
