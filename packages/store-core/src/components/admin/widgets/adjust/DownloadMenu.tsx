'use client'

import { Download } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { WidgetConfig } from '@/lib/dashboards/types'
import { buildQuery, type WidgetContext } from '@/lib/dashboards/widget-query'
import { istToday } from '@/lib/overview/period'
import { elementPng, fileName, resultCsv, saveFile } from '../download'
import { shape } from '../shape'
import { runQuery } from '../stores'
import { useSeriesName } from '../value-text'
import { Menu } from './Menu'

interface Props {
  /** The card's settings with its values (a page card with a definition: drawn from it). */
  cfg: WidgetConfig
  name: string
  /** The card as it stands on the page. */
  el: () => HTMLElement | null
  ctx: WidgetContext
  /** Values whose parts add up (catalog); the rest past the top ones is then a row of its own. */
  adds?: (measure: string) => boolean
  onError: (message: string) => void
}

/** The card as a picture, and its numbers as a table where it has values of the catalog. */
export function DownloadMenu({ cfg, name, el, ctx, adds = () => false, onError }: Props) {
  // i18n-keys: admin.adjust.cardKit.derived.*
  const t = useTranslations('admin.adjust.cardKit')
  const seriesName = useSeriesName()
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  const q = buildQuery(cfg, { ...ctx, today, fyStartMonth: region?.fyStartMonth })
  const failed = () => onError(t('download.failed'))
  const picture = async () => {
    const node = el()
    const png = node && (await elementPng(node))
    if (png) saveFile(png, fileName(name, q?.from, q?.to, 'png'))
    else failed()
  }
  const table = async () => {
    if (!q) return
    const { result, error } = await runQuery(q)
    if (!result) return onError(error ?? t('download.failed'))
    const r = shape(cfg, result, { adds, others: t('others'), derived: (d, a, b) => t(`derived.${d}`, { a: seriesName(a), b: seriesName(b) }) })
    const words = { name: t('download.name'), value: t('download.value'), comparison: (n: string) => t('download.comparison', { name: n }) }
    saveFile(resultCsv(r, seriesName, words), fileName(name, r.from, r.to, 'csv'))
  }
  const items = [
    { label: t('download.picture'), onClick: () => picture().catch(failed) },
    ...(q ? [{ label: t('download.table'), onClick: () => table().catch(failed) }] : []),
  ]
  return <Menu label={t('download.label')} icon={<Download className="h-4 w-4" aria-hidden />} items={items} />
}
