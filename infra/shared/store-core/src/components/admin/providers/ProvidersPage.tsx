'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Store } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, Banner, api, btnGhost } from '@/components/admin/kit/core'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { Sk } from '@/components/admin/kit/skeleton'
import { CAPS, PROVIDERS_URL, type ProvidersData, type TenantRow } from './model'
import ChannelProviders from './ChannelProviders'
import AiRouting from './AiRouting'
import AiEnrichmentCard from './AiEnrichmentCard'
import Integrations from './Integrations'
import SecretsStatus from './SecretsStatus'
import StockImagesCard from './StockImagesCard'

// Settings → Providers in an admin panel (variant 'settings': read-only, the flagship's platform default or a store's
// own routing), and the controller's Providers page ('platform': the platform default or one store; 'overrides': one
// store's own providers), the only place they change. The API's canEdit says the same.

// i18n-keys: admin.kit.providers.caps.*

export default function ProvidersPage({ variant = 'settings' }: { variant?: 'settings' | 'platform' | 'overrides' }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const readOnly = variant === 'settings'
  const canWrite = useCanWrite('settings:write') && !readOnly
  const overrides = variant === 'overrides'
  const [tenant, setTenant] = useState<string | null>(null)
  const [data, setData] = useState<ProvidersData | null>(null)
  const [tenants, setTenants] = useState<TenantRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)

  const load = useCallback(async (id: string | null) => {
    const n = ++seq.current
    setLoading(true)
    const { ok, data: d } = await api<ProvidersData>(id ? `${PROVIDERS_URL}?${new URLSearchParams({ tenant: id })}` : PROVIDERS_URL).catch(() => ({
      ok: false,
      data: { error: t('providers.page.unreachable') } as ProvidersData & { error?: string },
    }))
    if (n !== seq.current) return
    setLoading(false)
    if (!ok) return setError(d.error || t('providers.page.loadFailed'))
    setError(null)
    setData(d)
    if (d.tenants) setTenants(d.tenants)
  }, [t])

  useEffect(() => {
    load(tenant)
  }, [load, tenant])
  const reload = useCallback(() => load(tenant), [load, tenant])

  const flagship = readOnly ? data?.scope.kind === 'platform' : tenants !== null || data?.scope.kind === 'platform'
  const store = data?.scope.kind === 'store'
  const picking = overrides && !tenant

  return (
    <div className="space-y-5 max-md:space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">{overrides ? t('providers.page.overridesTitle') : t('providers.title')}</h2>
          <p className="mt-0.5 text-sm text-foreground-muted">
            {overrides && <>{t('providers.page.overridesIntro')} </>}
            {readOnly ? t('providers.page.readOnly') : t('providers.page.configOnly')}{' '}
            {t('providers.page.keys')}
          </p>
        </div>
        {!readOnly && flagship && tenants ? (
          <div className="w-full sm:w-72">
            <span className="mb-1 block text-xs text-foreground-muted">{overrides ? t('providers.page.store') : t('providers.page.showing')}</span>
            <AdminSelect
              className="w-full"
              sm
              ariaLabel={overrides ? t('providers.page.store') : t('providers.page.scope')}
              value={tenant ?? ''}
              placeholder={t('providers.page.pickStore')}
              onChange={v => setTenant(v || null)}
              options={[
                ...(overrides ? [] : [{ value: '', label: t('providers.platformDefault') }]),
                ...tenants.map(row => ({ value: row.id, label: row.display_name || row.slug, hint: row.slug })),
              ]}
            />
          </div>
        ) : store && data?.scope.tenantName ? (
          <Badge tone="muted">
            <span className="inline-flex max-w-[16rem] items-center gap-1">
              <Store aria-hidden className="h-3 w-3 shrink-0" />
              <span className="truncate">{data.scope.tenantName}</span>
            </span>
          </Badge>
        ) : null}
      </header>

      {error && data && <Banner ok={false}>{error}</Banner>}

      {picking && tenants ? (
        <EmptyState icon={<Store className="h-5 w-5" />} title={t('providers.page.pickStore')} body={t('providers.page.pickStoreBody')} />
      ) : !data ? (
        error ? (
          <ErrorState
            title={t('providers.page.loadFailed')}
            body={error}
            actionNode={
              <button type="button" className={btnGhost} onClick={reload}>
                {tc('actions.retry')}
              </button>
            }
          />
        ) : (
          <ProvidersSkeleton />
        )
      ) : (
        <div key={data.scope.tenantId ?? 'platform'} aria-busy={loading} className={`space-y-5 transition-opacity ${loading ? 'pointer-events-none opacity-60' : ''}`}>
          {store && flagship && (
            <p className="text-xs text-foreground-muted">
              {t.rich('providers.page.showingStore', {
                name: data.scope.tenantName ?? t('providers.page.thisStore'),
                store: chunks => <span className="font-medium text-foreground">{chunks}</span>,
              })}
            </p>
          )}
          {readOnly && <AiEnrichmentCard />}
          <ChannelProviders data={data} flagship={flagship} canWrite={canWrite} onSaved={reload} numbersHref={variant === 'platform' ? '/providers/numbers' : undefined} />
          <AiRouting data={data} canWrite={canWrite} onSaved={reload} />
          {/* Secret status and tests: the controller only. */}
          {flagship && !store && !readOnly && (data.voice || data.secrets) && (
            <div className="grid grid-cols-1 items-start gap-5 max-md:gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="min-w-0 space-y-5 max-md:space-y-4">
                <Integrations data={data} canWrite={canWrite} onSaved={reload} />
                <StockImagesCard canWrite={canWrite} />
              </div>
              {data.secrets && (
                <div className="xl:sticky xl:top-4">
                  <SecretsStatus secrets={data.secrets} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Three channel cards and the six routing rows, with their real labels, while the settings load. */
function ProvidersSkeleton() {
  const t = useTranslations('admin.kit')
  return (
    <div role="status" aria-busy="true" aria-label={t('providers.page.loading')} className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {['SMS', 'WhatsApp', t('providers.channels.calling')].map(l => (
          <div key={l} className="space-y-2.5 rounded-xl border border-border-default bg-surface-elevated p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{l}</p>
            <Sk className="h-control w-full rounded-lg" />
            <Sk className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <p className="mb-4 text-sm font-semibold uppercase tracking-wide text-foreground">{t('providers.routing.title')}</p>
        <div className="divide-y divide-border-default">
          {CAPS.map((c, i) => (
            <div key={c.id} className="grid gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[11.5rem_minmax(0,1fr)] lg:gap-6">
              <p className="text-sm font-medium text-foreground">{t(`providers.caps.${c.id}`)}</p>
              <div className="flex flex-wrap gap-3">
                {Array.from({ length: i % 2 ? 2 : 3 }).map((_, j) => (
                  <Sk key={j} className="h-[6.5rem] w-full rounded-lg sm:w-[15.5rem]" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
