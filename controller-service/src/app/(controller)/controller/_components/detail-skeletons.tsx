import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { headerActions, headerRow, headerSide, headerStates } from '@/components/admin/kit/header-layout'
import type { DetailSection } from '@controller/components/admin/ecom/detail/labels'
import type { Translate } from '@controller/components/controller/infrastructure/format'

// Loading screens for the four tenant detail pages (Store, Instance, Status, Billing): the shared header with
// that page's KPI labels, then section bodies with their real titles and field labels. Server-safe.

const kpiLabels = (t: Translate): Record<DetailSection, string[]> => ({
  store: [t('skeletons.detail.fields.status'), t('skeletons.detail.fields.plan'), t('skeletons.detail.fields.priceMo'), t('skeletons.detail.fields.thisMonth')],
  instance: [t('skeletons.detail.fields.servers'), t('skeletons.detail.fields.pods'), t('skeletons.detail.fields.awsMo'), t('skeletons.detail.fields.infraRate')],
  status: [t('skeletons.detail.fields.status'), t('skeletons.detail.fields.serving'), t('skeletons.detail.fields.provisioning'), t('skeletons.detail.fields.review')],
  billing: [t('skeletons.detail.fields.priceMo'), t('skeletons.detail.fields.awsMo'), t('skeletons.detail.fields.marginMo'), t('skeletons.detail.fields.wallet')],
})

/** TenantObjectHeader: back link, the store's name, host, ids, actions with the status below them, then the page's KPI tiles. */
export function TenantDetailLoading({ back, section, children }: { back: string; section: DetailSection; children: ReactNode }) {
  const t = useTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4 w-full max-w-full min-w-0 overflow-x-hidden" role="status" aria-busy="true" aria-label={t('skeletons.detail.loading')}>
      <div className="space-y-4 min-w-0">
        <header className="space-y-1.5">
          <span className="inline-flex items-center gap-1 text-xs text-foreground-muted">
            <span aria-hidden>&lsaquo;</span> {back}
          </span>
          <div className={headerRow}>
            <div className="min-w-0 max-md:flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Sk className="my-1 h-7 w-56 max-w-full" />
              </div>
              <Sk className="mt-1.5 h-3.5 w-48 max-w-full" />
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
                <span className="inline-flex items-center gap-1">
                  {t('skeletons.detail.slug')} <Sk className="h-3 w-20" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t('skeletons.detail.id')} <Sk className="h-3 w-48" />
                </span>
              </div>
            </div>
            {/* Actions, then the status below them (DetailHeader's states). On a phone the actions are one "…". */}
            <div className={headerSide}>
              <div className={headerActions(true)}>
                <Sk className="h-control w-24 rounded-lg max-md:w-control" />
                <Sk className="h-control w-28 rounded-lg max-md:hidden" />
              </div>
              <div className={headerStates}>
                <Sk className="h-5 w-16 rounded-full" />
              </div>
            </div>
          </div>
        </header>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {kpiLabels(t)[section].map(l => (
            <div key={l} className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium truncate">{l}</p>
              <Sk className="mt-1.5 h-5 w-20" />
            </div>
          ))}
        </div>
      </div>
      {children}
    </div>
  )
}

export function DetailGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">{children}</div>
}

/** FieldGrid with real labels; `wide` labels span both columns. */
export function FieldsLoading({ labels, wide = [] }: { labels: string[]; wide?: string[] }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
      {labels.map((l, i) => (
        <div key={i} className={wide.includes(l) ? 'col-span-full sm:col-span-2' : undefined}>
          <dt className="text-xs text-foreground-muted">{l}</dt>
          <dd className="mt-1">
            <Sk className={`h-3.5 ${wide.includes(l) ? 'w-64 max-w-full' : i % 2 ? 'w-24' : 'w-32'}`} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function FieldsSection({ title, labels, wide }: { title: string; labels: string[]; wide?: string[] }) {
  return (
    <LoadingSection title={title}>
      <FieldsLoading labels={labels} wide={wide} />
    </LoadingSection>
  )
}

/** The status banner above a store's overview and health. */
export function BannerLoading() {
  return (
    <div className="rounded-xl border border-border-default p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <Sk className="h-5 w-16 rounded-full" />
        <Sk className="h-3.5 w-64 max-w-full" />
      </div>
    </div>
  )
}

function ListRows({ widths, right = 'w-16' }: { widths: string[]; right?: string }) {
  return (
    <ul className="divide-y divide-border-default rounded-lg border border-border-default">
      {widths.map(w => (
        <li key={w} className="flex items-center justify-between gap-3 px-3 py-2.5">
          <Sk className={`h-3 ${w}`} />
          <Sk className={`h-3 ${right}`} />
        </li>
      ))}
    </ul>
  )
}

export function RunningNowLoading() {
  const t = useTranslations('controller.console')
  return (
    <LoadingSection title={t('skeletons.detail.sections.runningNow')}>
      <div className="space-y-4 min-w-0">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          {[t('skeletons.detail.fields.now'), t('skeletons.detail.fields.placement'), t('skeletons.detail.fields.servers')].map(l => (
            <div key={l} className="min-w-0">
              <dt className="text-xs text-foreground-muted">{l}</dt>
              <dd className="mt-1">
                <Sk className="h-3.5 w-24" />
              </dd>
            </div>
          ))}
        </dl>
        <ListRows widths={['w-40', 'w-32', 'w-36']} />
      </div>
    </LoadingSection>
  )
}

export function SurfacesLoading() {
  const t = useTranslations('controller.console')
  return (
    <LoadingSection title={t('skeletons.detail.sections.surfaces')}>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {['w-44', 'w-52', 'w-56', 'w-48'].map(w => (
          <li key={w} className="flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-foreground-muted" />
            <Sk className={`h-3 ${w} max-w-full`} />
          </li>
        ))}
      </ul>
    </LoadingSection>
  )
}

function OwnersLoading() {
  const t = useTranslations('controller.console')
  return (
    <LoadingSection title={t('skeletons.detail.sections.owners')}>
      <ul className="space-y-3">
        {['w-48', 'w-40'].map(w => (
          <li key={w} className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <Sk className={`h-3.5 ${w}`} />
              <Sk className="h-3 w-36" />
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <Sk className="h-3 w-12" />
              <Sk className="h-3 w-20" />
            </div>
          </li>
        ))}
      </ul>
    </LoadingSection>
  )
}

/** The Store page's Overview tab. */
export function OverviewTabLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <BannerLoading />
      <DetailGrid>
        <RunningNowLoading />
        <FieldsSection title={t('skeletons.detail.sections.cost')} labels={[t('skeletons.detail.fields.priceMonth'), t('skeletons.detail.fields.infraRate'), t('skeletons.detail.fields.awsMonth'), t('skeletons.detail.fields.marginMonth'), t('skeletons.detail.fields.thisMonthSoFar'), t('skeletons.detail.fields.compute')]} />
      </DetailGrid>
      <DetailGrid>
        <FieldsSection title={t('skeletons.detail.sections.store')} labels={[t('skeletons.detail.fields.subdomain'), t('skeletons.detail.fields.customDomain'), t('skeletons.detail.fields.plan'), t('skeletons.detail.fields.planFee'), t('skeletons.detail.fields.billing'), t('skeletons.detail.fields.payout'), t('skeletons.detail.fields.subscription'), t('skeletons.detail.fields.created')]} />
        <FieldsSection
          title={t('skeletons.detail.sections.health')}
          labels={[t('skeletons.detail.fields.instanceState'), t('skeletons.detail.fields.database'), t('skeletons.detail.fields.server'), t('skeletons.detail.fields.ec2Target'), t('skeletons.detail.fields.cloud'), t('skeletons.detail.fields.region'), t('skeletons.detail.fields.lastJob'), t('skeletons.detail.fields.lastChange'), t('skeletons.detail.fields.notificationEmail')]}
          wide={[t('skeletons.detail.fields.notificationEmail')]}
        />
      </DetailGrid>
      <OwnersLoading />
      <SurfacesLoading />
    </div>
  )
}

/** HealthSummary: its banner and the Health fields. */
export function HealthLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <BannerLoading />
      <FieldsSection title={t('skeletons.detail.sections.health')} labels={[t('skeletons.detail.fields.serving'), t('skeletons.detail.fields.pods'), t('skeletons.detail.fields.database'), t('skeletons.detail.fields.compute'), t('skeletons.detail.fields.instanceState'), t('skeletons.detail.fields.lastJob'), t('skeletons.detail.fields.lastChange'), t('skeletons.detail.fields.workerTicks')]} />
    </div>
  )
}

/** InfrastructureTab: the Instance page's body and the Store page's Infrastructure tab. */
export function InfrastructureLoading() {
  const t = useTranslations('controller.console')
  const compute = t('skeletons.detail.fields.compute')
  const endpoint = t('skeletons.detail.fields.endpoint')
  const s3Bucket = t('skeletons.detail.fields.s3Bucket')
  const cloudFront = t('skeletons.detail.fields.cloudFront')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <LoadingSection title={t('skeletons.detail.sections.servers')}>
        <LoadingTable columns={[t('skeletons.detail.fields.instance'), t('skeletons.detail.fields.name'), t('skeletons.detail.fields.type'), t('skeletons.detail.fields.state'), t('skeletons.detail.fields.zone'), t('skeletons.detail.fields.launched')]} rows={2} bare />
        <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          {['', t('skeletons.detail.fields.instanceIdInfra'), t('skeletons.detail.fields.instanceState')].map((l, i) => (
            <div key={i}>
              {i === 0 ? <Sk className="h-3 w-20" /> : <dt className="text-xs text-foreground-muted">{l}</dt>}
              <dd className="mt-1">
                <Sk className="h-3.5 w-32" />
              </dd>
            </div>
          ))}
        </dl>
      </LoadingSection>
      <LoadingSection title={t('skeletons.detail.sections.workloads')}>
        <FieldsLoading labels={[t('skeletons.detail.fields.namespace'), t('skeletons.detail.fields.placement'), t('skeletons.detail.fields.podSize'), t('skeletons.detail.fields.replicas'), compute, t('skeletons.detail.fields.image')]} wide={[compute, t('skeletons.detail.fields.image')]} />
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{t('skeletons.detail.sections.deployments')}</h3>
          <ListRows widths={['w-40', 'w-32', 'w-36']} />
        </div>
      </LoadingSection>
      <DetailGrid>
        <FieldsSection
          title={t('skeletons.detail.sections.database')}
          labels={[t('skeletons.detail.fields.mode'), t('skeletons.detail.fields.size'), t('skeletons.detail.fields.backups'), endpoint, t('skeletons.detail.fields.database'), t('skeletons.detail.fields.port'), t('skeletons.detail.fields.auth'), t('skeletons.detail.fields.user'), t('skeletons.detail.fields.instanceId'), t('skeletons.detail.fields.paramGroup'), t('skeletons.detail.fields.region')]}
          wide={[endpoint]}
        />
        <FieldsSection title={t('skeletons.detail.sections.storage')} labels={[s3Bucket, t('skeletons.detail.fields.used'), t('skeletons.detail.fields.allowance'), cloudFront, t('skeletons.detail.fields.plan'), t('skeletons.detail.fields.created')]} wide={[s3Bucket, cloudFront]} />
      </DetailGrid>
      <LoadingSection title={t('skeletons.detail.sections.costBreakdown')}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 sm:gap-x-6 text-sm">
          <span className="text-xs text-foreground-muted">{t('skeletons.detail.fields.part')}</span>
          <span className="text-xs text-foreground-muted text-end">{t('skeletons.detail.fields.awsPerMo')}</span>
          <span className="text-xs text-foreground-muted text-end">{t('skeletons.detail.fields.pricePerMo')}</span>
          {['w-32', 'w-24', 'w-28', 'w-20'].map(w => (
            <div key={w} className="contents">
              <div className="border-t border-border-default py-2.5">
                <Sk className={`h-3.5 ${w}`} />
              </div>
              <div className="border-t border-border-default py-2.5">
                <Sk className="ms-auto h-3.5 w-16" />
              </div>
              <div className="border-t border-border-default py-2.5">
                <Sk className="ms-auto h-3.5 w-16" />
              </div>
            </div>
          ))}
        </div>
      </LoadingSection>
      <LoadingSection title={t('skeletons.detail.sections.dns')}>
        <p className="text-xs text-foreground-muted mb-3">{t('skeletons.detail.dnsNote')}</p>
        <div className="space-y-2.5">
          {['w-48', 'w-56', 'w-52'].map(w => (
            <div key={w} className="flex items-center justify-between gap-3">
              <Sk className={`h-3 ${w}`} />
              <Sk className="h-3 w-28" />
            </div>
          ))}
        </div>
      </LoadingSection>
      <FieldsSection title={t('skeletons.detail.sections.schemaVersion')} labels={[t('skeletons.detail.fields.storeIsOn'), t('skeletons.detail.fields.platformIsOn'), t('skeletons.detail.fields.lastRun'), t('skeletons.detail.fields.result')]} />
      <LoadingSection title={t('skeletons.detail.sections.customDomains')} lines={2} />
    </div>
  )
}

function Tile({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 sm:p-4 min-w-0">
      <div className="text-[11px] sm:text-xs text-foreground-muted uppercase tracking-wide font-medium truncate">{label}</div>
      <Sk className="mt-1.5 h-5 sm:h-6 w-20" />
    </div>
  )
}

function SettingRowLoading({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4 min-w-0">
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-wide text-foreground-muted font-medium">{title}</p>
        <Sk className="mt-1.5 h-3.5 w-48" />
      </div>
      <Sk className="h-control w-28 rounded-lg" />
    </div>
  )
}

function TableSection({ title, columns, children, numeric }: { title: string; columns: string[]; children?: ReactNode; numeric?: string[] }) {
  return (
    <LoadingSection title={title}>
      {children}
      <LoadingTable columns={columns} rows={6} numeric={numeric} bare />
    </LoadingSection>
  )
}

/** The Billing detail page's body below the header. */
export function BillingDetailLoading() {
  const t = useTranslations('controller.console')
  const linked = t('skeletons.detail.fields.linkedAccount')
  const razorpay = t('skeletons.detail.fields.razorpaySubscription')
  const amount = t('skeletons.detail.fields.amount')
  const refunded = t('skeletons.detail.fields.refunded')
  const splits = [t('skeletons.detail.fields.gross'), t('skeletons.detail.fields.tenantShare'), t('skeletons.detail.fields.commission'), t('skeletons.detail.fields.gatewayFee')]
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-3">
        {[t('skeletons.detail.fields.settlementBalance'), t('skeletons.detail.fields.gmv'), t('skeletons.detail.fields.tenantShare'), t('skeletons.detail.fields.yourCommission'), t('skeletons.detail.fields.gatewayFees'), t('skeletons.detail.fields.cod')].map(l => (
          <Tile key={l} label={l} />
        ))}
      </div>
      <DetailGrid>
        <LoadingSection title={t('skeletons.detail.sections.accounts')}>
          <div className="divide-y divide-border-default">
            {[t('skeletons.detail.fields.collectionAccount'), t('skeletons.detail.fields.upiCollection'), t('skeletons.detail.fields.deliveryAccount'), t('skeletons.detail.fields.settlements')].map(l => (
              <SettingRowLoading key={l} title={l} />
            ))}
          </div>
        </LoadingSection>
        <LoadingSection title={t('skeletons.detail.sections.storePlan')}>
          <FieldsLoading
            labels={[t('skeletons.detail.fields.plan'), t('skeletons.detail.fields.storeStatus'), t('skeletons.detail.fields.priceMonth'), t('skeletons.detail.fields.planFee'), t('skeletons.detail.fields.infraRate'), t('skeletons.detail.fields.infraThisMonth'), t('skeletons.detail.fields.payout'), linked]}
            wide={[linked]}
          />
          <p className="mt-3 text-xs text-foreground-muted">{t('skeletons.detail.planNote')}</p>
        </LoadingSection>
      </DetailGrid>
      <FieldsSection
        title={t('skeletons.detail.sections.subscription')}
        labels={[t('skeletons.detail.fields.status'), t('skeletons.detail.fields.billing'), t('skeletons.detail.fields.monthlyTotal'), t('skeletons.detail.fields.nextCharge'), t('skeletons.detail.fields.paymentMethod'), t('skeletons.detail.fields.graceUntil'), razorpay]}
        wide={[razorpay]}
      />
      <TableSection title={t('skeletons.detail.sections.subscriptionCharges')} columns={[t('skeletons.detail.fields.charged'), t('skeletons.detail.fields.for'), t('skeletons.detail.fields.period'), amount, refunded, t('skeletons.detail.fields.payment')]} numeric={[amount, refunded]} />
      <TableSection title={t('skeletons.detail.sections.shippingWallet')} columns={[t('skeletons.detail.fields.type'), t('skeletons.detail.fields.orderAwb'), t('skeletons.detail.fields.note'), amount, t('skeletons.detail.fields.date')]} numeric={[amount]}>
        <div className="space-y-4 mb-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
            {[t('skeletons.detail.fields.balance'), t('skeletons.detail.fields.minimum'), t('skeletons.detail.fields.spent30'), t('skeletons.detail.fields.spentAll'), t('skeletons.detail.fields.shipsOn')].map(l => (
              <Tile key={l} label={l} />
            ))}
          </div>
          <p className="text-xs text-foreground-muted">{t('skeletons.detail.walletNote')}</p>
        </div>
      </TableSection>
      <TableSection title={t('skeletons.detail.sections.transactions')} columns={[t('skeletons.detail.fields.order'), ...splits, t('skeletons.detail.fields.mode'), t('skeletons.detail.fields.status'), t('skeletons.detail.fields.date')]} numeric={splits} />
      <TableSection title={t('skeletons.detail.sections.settlementLedger')} columns={[t('skeletons.detail.fields.entry'), t('skeletons.detail.fields.note'), amount, t('skeletons.detail.fields.date')]} numeric={[amount]} />
    </>
  )
}
