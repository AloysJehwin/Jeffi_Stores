import type { ReactNode } from 'react'
import { FileText, Globe, MessageSquare, PanelsTopLeft, Store, Wallet, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { hasService, type TenantRow } from '@/lib/tenant-registry'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import HostText from '../HostText'
import { Money, fmtIn } from '../finance'
import { CountUp, Stagger } from '../../../_ui/motion'
import type { ShowcaseSummary, Usage } from './data'
import ServiceTile from './ServiceTile'
import { Slash } from '../../../_ui'

// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.shared.serviceStatus.*
// i18n-keys: controller.ecom.overview.service.*
// i18n-keys: controller.ecom.overview.tenantStatus.*
type Tone = 'live' | 'wait' | 'bad' | 'off'
const TONE: Record<Tone, string> = {
  live: 'org-mint org-mint-text',
  wait: 'org-amber-soft org-amber-text',
  bad: 'org-blush text-[var(--org-accent-deep)]',
  off: 'bg-surface-secondary text-foreground-muted',
}
const SERVICE_TONE: Record<ServiceState['status'], Tone> = { live: 'live', pending: 'wait', rejected: 'bad', off: 'off' }

interface ServiceCard {
  key: string
  name: string
  icon: LucideIcon
  state?: { label: string; tone: Tone }
  value?: ReactNode
  detail?: ReactNode
  href: string
  cta: string
}

export interface ServiceCardsProps {
  tenant: TenantRow
  /** A store workspace's own state; null for one without a store. */
  store: { live: boolean; building: boolean; plan: string } | null
  services: Record<ApiService, ServiceState>
  showcase: ShowcaseSummary
  usage: Usage
  /** As the Wallet page shows it, in `currency` (rupees without one). */
  wallet: { balance: number; minBalance: number; currency?: string | null; unlimited?: boolean } | null
  /** False for a store abroad, whose documents carry no GST. */
  india?: boolean
}

/** Every service of the workspace: where it stands now and the way to its pages. */
export default function ServiceCards({ tenant, store, services, showcase, usage, wallet, india = true }: ServiceCardsProps) {
  const t = useTranslations('controller.ecom')
  const open = t('overview.service.open')
  const subdomain = `${tenant.slug}.jeffistores.in`
  const ownDomain = tenant.custom_domain?.split(', ')[0]

  const storeCard: ServiceCard = store
    ? {
        key: 'store',
        name: t('shared.serviceName.store'),
        icon: Store,
        state: store.live
          ? { label: t('shared.serviceStatus.live'), tone: 'live' }
          : store.building
            ? { label: t('overview.service.settingUp'), tone: 'wait' }
            : { label: t('overview.service.offline'), tone: 'bad' },
        detail: store.plan ? t('overview.service.plan', { plan: store.plan }) : undefined,
        href: '/dashboard/billing',
        cta: open,
      }
    : {
        key: 'store',
        name: t('shared.serviceName.store'),
        icon: Store,
        state: !tenant.store_request
          ? { label: t('shared.serviceStatus.off'), tone: 'off' }
          : tenant.store_request === 'provisioning'
            ? { label: t('overview.service.settingUp'), tone: 'wait' }
            : { label: t(`overview.tenantStatus.${tenant.store_request === 'awaiting_payment' ? 'awaitingPayment' : 'pendingApproval'}`), tone: 'wait' },
        detail: t('overview.service.storeLine'),
        href: '/dashboard/add-store',
        cta: tenant.store_request ? open : t('overview.service.add'),
      }

  const domainCard: ServiceCard | null = store && {
    key: 'domains',
    name: t('overview.links.domains'),
    icon: Globe,
    state: { label: ownDomain ? t('overview.service.ownDomain') : t('overview.service.jeffiAddress'), tone: store.live ? 'live' : 'off' },
    value: <HostText className="text-base" host={ownDomain ?? subdomain} />,
    detail: ownDomain ? <HostText host={subdomain} /> : undefined,
    href: '/dashboard/domains',
    cta: open,
  }

  const sites = showcase?.sites ? showcase : null
  const showcaseCard: ServiceCard = {
    key: 'showcase',
    name: t('shared.serviceName.showcase'),
    icon: PanelsTopLeft,
    state: !showcase
      ? undefined
      : showcase.live
        ? { label: t('shared.serviceStatus.live'), tone: 'live' }
        : sites
          ? { label: t('overview.service.notPublished'), tone: 'wait' }
          : { label: t('shared.serviceStatus.off'), tone: 'off' },
    value: sites ? t('overview.service.sitesLive', { live: sites.live, count: sites.sites }) : undefined,
    detail: sites ? t('overview.service.enquiries', { count: sites.unread }) : t('overview.service.websiteLine'),
    href: '/dashboard/showcase',
    cta: open,
  }

  const apiCard = (s: ApiService): ServiceCard => {
    const { status } = services[s]
    const count = status === 'live' && usage ? usage[s === 'messaging' ? 'messages' : 'documents'] : null
    const added = hasService(tenant, s)
    return {
      key: s,
      name: t(`shared.serviceName.${s}`),
      icon: s === 'messaging' ? MessageSquare : FileText,
      state: { label: t(`shared.serviceStatus.${status}`), tone: SERVICE_TONE[status] },
      value: count === null ? undefined : <CountUp value={count} />,
      detail:
        count === null
          ? s === 'documents' && !india
            ? t('overview.service.documentsLineAbroad')
            : t(s === 'messaging' ? 'overview.service.messagingLine' : 'overview.service.documentsLine')
          : t(s === 'messaging' ? 'overview.service.messagesIn30' : 'overview.service.documentsIn30', { count }),
      href: added ? `/dashboard/${s}` : '/dashboard/services',
      cta: added || status !== 'off' ? open : t('overview.service.add'),
    }
  }

  const funded = !!wallet && (!!wallet.unlimited || wallet.balance > wallet.minBalance)
  const walletCard: ServiceCard = {
    key: 'wallet',
    name: t('overview.service.wallet'),
    icon: Wallet,
    state: wallet ? (funded ? { label: t('overview.service.funded'), tone: 'live' } : { label: t('overview.service.topUpNeeded'), tone: 'wait' }) : undefined,
    value: wallet ? <Money value={wallet.balance} currency={wallet.currency} /> : '—',
    detail: wallet && !wallet.unlimited && wallet.minBalance > 0 ? t('overview.service.minimum', { amount: fmtIn(wallet.minBalance, wallet.currency) }) : t('overview.service.walletLine'),
    href: '/dashboard/wallet',
    cta: open,
  }

  const cards = [storeCard, domainCard, showcaseCard, apiCard('messaging'), apiCard('documents'), walletCard].filter((c): c is ServiceCard => !!c)

  return (
    <section>
      <h2 className="font-display text-xl font-black text-foreground sm:text-2xl"><Slash />{t('overview.sections.services')}</h2>
      <p className="mb-4 mt-1 text-sm text-foreground-secondary">{t('overview.sections.servicesHint')}</p>
      <Stagger>
        <WidgetArea area="portal.overview.services" kind="blocks" cols={3} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map(({ key, name, icon: Icon, state, value, detail, href, cta }) => (
            <ServiceTile
              key={key}
              title={name}
              icon={<Icon className="org-accent-text h-5 w-5 shrink-0" aria-hidden />}
              state={state && { label: state.label, className: TONE[state.tone] }}
              value={value}
              detail={detail}
              href={href}
              cta={cta}
            />
          ))}
        </WidgetArea>
      </Stagger>
    </section>
  )
}
