'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import Popover from '@/components/ui/Popover'
import { Badge, Kpi, api, btnGhost, inputCls } from '@/components/admin/kit/core'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { ErrorState } from '@/components/admin/kit/states'
import { ap } from '@/lib/shared/admin-path'
import type { ProductPreview, Readiness } from '@/lib/channel-standard/report'
import type { StandardChannel, StandardIssue } from '@/lib/channel-standard/types'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

type T = ReturnType<typeof useTranslations<'admin.customers'>>
export interface PickedProduct {
  id: string
  name: string
  sku: string | null
}

const conversionsUrl = (channel: StandardChannel) => `/api/admin/channels/${channel}/conversions`

/** A product search with its results in a dropdown under the field. */
export function ProductSearch({ channel, onPick, placeholder }: { channel: StandardChannel; onPick: (p: PickedProduct) => void; placeholder: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<PickedProduct[]>([])
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setResults([])
      return
    }
    let gone = false
    const id = setTimeout(async () => {
      const r = await api<{ products: PickedProduct[] }>(`${conversionsUrl(channel)}?search=${encodeURIComponent(term)}`)
      if (!gone) setResults(r.ok ? r.data.products ?? [] : [])
    }, 250)
    return () => {
      gone = true
      clearTimeout(id)
    }
  }, [q, channel])
  return (
    <div ref={box} className="w-full sm:w-80">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} className={inputCls} aria-label={placeholder} />
      <Popover as="ul" open={results.length > 0} anchor={box} placement="bottom-start" sameWidth onDismiss={() => setResults([])} className="max-h-64 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
        {results.map(p => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => {
                onPick(p)
                setQ('')
                setResults([])
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-sm hover:bg-surface-secondary max-md:min-h-11"
            >
              <span className="min-w-0 flex-1 truncate text-foreground" title={p.name}>{p.name}</span>
              {p.sku && <span className="shrink-0 font-mono text-xs text-foreground-muted">{p.sku}</span>}
            </button>
          </li>
        ))}
      </Popover>
    </div>
  )
}

// i18n-keys: admin.customers.channels.conversions.place.*
const placeLabel = (t: T, place: string) => (t.has(`channels.conversions.place.${place}`) ? t(`channels.conversions.place.${place}`) : place)

function IssueList({ issues, t }: { issues: StandardIssue[]; t: T }) {
  if (!issues.length) return <p className="text-sm text-green-700 dark:text-green-400">{t('channels.conversions.preview.noIssues')}</p>
  const sorted = [...issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))
  return (
    <ul className="space-y-1">
      {sorted.map((x, i) => (
        <li key={`${x.code}-${x.unitKey ?? ''}-${i}`} className="flex items-start gap-2 text-sm">
          <Badge tone={x.severity === 'error' ? 'red' : 'amber'}>{x.severity === 'error' ? t('channels.conversions.preview.fix') : t('channels.conversions.preview.check')}</Badge>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-foreground-secondary">{x.message}</span>
          <span className="shrink-0 text-xs text-foreground-muted">{placeLabel(t, x.place)}</span>
        </li>
      ))}
    </ul>
  )
}

function Preview({ channel, product, t }: { channel: StandardChannel; product: PickedProduct; t: T }) {
  const [data, setData] = useState<ProductPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    setData(null)
    setError(null)
    api<{ preview: ProductPreview }>(`${conversionsUrl(channel)}?productId=${product.id}`).then(r => {
      if (gone) return
      if (r.ok) setData(r.data.preview)
      else setError(r.data.error || t('channels.conversions.preview.failed'))
    })
    return () => {
      gone = true
    }
  }, [channel, product.id, t])
  if (error) return <ErrorState body={error} />
  if (!data) return <LoadingLines lines={4} />
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <a href={ap(`/admin/products/edit/${data.productId}`)} className="font-medium text-foreground hover:underline">{data.name}</a>
        <span className="font-mono text-xs text-foreground-muted">{data.sku}</span>
        {data.categoryPath.length > 0 && <span className="text-xs text-foreground-muted">{data.categoryPath.join(' › ')}</span>}
        {data.productType && <Badge>{data.productType}</Badge>}
      </div>
      <p className="text-sm text-foreground-secondary">
        {/* i18n-keys: admin.customers.channels.conversions.preview.listsAs.* */}
        {t(`channels.conversions.preview.listsAs.${data.mode}`, { count: data.groups.length, n: formatNumber(data.groups.length) })}
        {data.axes.length > 0 && ` ${t('channels.conversions.preview.axes', { axes: data.axes.map(a => a.label).join(', ') })}`}
      </p>
      {data.notes.length > 0 && (
        <ul className="list-disc space-y-0.5 ps-5 text-xs text-foreground-muted">
          {data.notes.map(n => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        {data.groups.map(g => (
          <div key={g.id} className="rounded-lg border border-border-default p-3">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-foreground">{g.id}</span>
              <Badge tone={g.standalone ? 'muted' : 'green'}>{g.standalone ? t('channels.conversions.preview.standalone') : t('channels.conversions.preview.family')}</Badge>
              {g.theme && <Badge>{g.theme}</Badge>}
              {g.axes.length > 0 && <span className="text-foreground-muted">{g.axes.join(' / ')}</span>}
              {g.fixed.length > 0 && <span className="text-foreground-muted">{g.fixed.join(', ')}</span>}
            </div>
            <ul className="space-y-0.5">
              {g.units.map(u => (
                <li key={u.key} className="flex items-center gap-2 text-xs">
                  <span className="w-28 shrink-0 truncate font-mono text-foreground-muted" title={u.sku ?? ''}>{u.sku ?? '-'}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground-secondary" title={u.title}>{u.title}</span>
                  {u.price != null && <span className="shrink-0 tabular-nums text-foreground-muted">{formatNumber(u.price)}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <IssueList issues={data.issues} t={t} />
    </div>
  )
}

function ReadinessView({ r, t }: { r: Readiness; t: T }) {
  return (
    <div className="space-y-3">
      <WidgetArea area="channels.conversions.readiness.kpis">
        <Kpi label={t('channels.conversions.readiness.ready')} value={formatNumber(r.ready)} sub={t('channels.conversions.readiness.ofProducts', { total: formatNumber(r.products) })} />
        <Kpi label={t('channels.conversions.readiness.warnings')} value={formatNumber(r.withWarnings)} />
        <Kpi label={t('channels.conversions.readiness.blocked')} value={formatNumber(r.blocked)} highlight={r.blocked > 0} sub={t('channels.conversions.readiness.unitsBlocked', { count: formatNumber(r.unitsBlocked) })} />
        <Kpi label={t('channels.conversions.readiness.excluded')} value={formatNumber(r.excluded)} />
      </WidgetArea>
      {r.gaps.length > 0 && (
        <div className="md:overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted">
                <th className="py-1 pe-3 font-medium">{t('channels.conversions.readiness.col.gap')}</th>
                <th className="py-1 pe-3 font-medium">{t('channels.conversions.readiness.col.where')}</th>
                <th className="py-1 text-end font-medium">{t('channels.conversions.readiness.col.products')}</th>
              </tr>
            </thead>
            <tbody>
              {r.gaps.map(g => (
                <tr key={`${g.severity}-${g.code}-${g.field}`} className="border-t border-border-default align-top">
                  <td className="py-1.5 pe-3">
                    <span className="me-2 inline-block">
                      <Badge tone={g.severity === 'error' ? 'red' : 'amber'}>{g.severity === 'error' ? t('channels.conversions.preview.fix') : t('channels.conversions.preview.check')}</Badge>
                    </span>
                    <span className="[overflow-wrap:anywhere] text-foreground-secondary">{g.example}</span>
                  </td>
                  <td data-label={t('channels.conversions.readiness.col.where')} className="py-1.5 pe-3 text-xs text-foreground-muted">{placeLabel(t, g.place)}</td>
                  <td data-label={t('channels.conversions.readiness.col.products')} className="py-1.5 text-end tabular-nums">{formatNumber(g.products)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.blockedProducts.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-foreground-secondary">{t('channels.conversions.readiness.blockedList', { count: formatNumber(r.blockedProducts.length) })}</summary>
          <ul className="mt-2 space-y-1">
            {r.blockedProducts.map(p => (
              <li key={p.productId} className="text-xs">
                <a href={ap(`/admin/products/edit/${p.productId}`)} className="font-medium text-foreground hover:underline">{p.name}</a>
                <span className="ms-2 font-mono text-foreground-muted"><Ltr>{p.sku}</Ltr></span>
                <span className="ms-2 [overflow-wrap:anywhere] text-foreground-secondary">{p.errors.join(' ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** One product's conversion, and the whole catalogue's readiness, for a channel. */
export default function ConversionsPreview({ channel }: { channel: StandardChannel }) {
  const t = useTranslations('admin.customers')
  const [product, setProduct] = useState<PickedProduct | null>(null)
  const [readiness, setReadiness] = useState<Readiness | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function check() {
    setChecking(true)
    setError(null)
    const r = await api<{ readiness: Readiness }>(`${conversionsUrl(channel)}?readiness=1`)
    setChecking(false)
    if (r.ok) setReadiness(r.data.readiness)
    else setError(r.data.error || t('channels.conversions.readiness.failed'))
  }

  return (
    <div className="space-y-6 max-md:space-y-4">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('channels.conversions.preview.title')}</h3>
        <ProductSearch channel={channel} onPick={setProduct} placeholder={t('channels.conversions.preview.search')} />
        {product && <Preview channel={channel} product={product} t={t} />}
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{t('channels.conversions.readiness.title')}</h3>
          <button type="button" className={btnGhost} disabled={checking} onClick={check}>
            {checking ? t('channels.conversions.readiness.checking') : t('channels.conversions.readiness.check')}
          </button>
        </div>
        <p className="text-xs text-foreground-muted">{t('channels.conversions.readiness.hint')}</p>
        {error && <ErrorState body={error} />}
        {checking && !readiness && <LoadingLines lines={4} />}
        {readiness && <ReadinessView r={readiness} t={t} />}
      </div>
    </div>
  )
}
