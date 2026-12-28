'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Copy, ExternalLink, Plus, Store, Trash2 } from 'lucide-react'
import { countryName, LOCALE_INFO } from '@jeffi/i18n'
import type { FilterField } from '@jeffi/list-filters/client'
import { api, Badge, btnGhost, btnPrimary, ButtonRow, DataTable, Field, Fields, ListFilters, TabAction, useFilterQuery, type DataCol, type Tone } from '@/components/admin/kit'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { useActionToast } from '@/components/admin/kit/toast'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobilePickCard from '@/components/admin/mobile/MobilePickCard'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { TRADES } from '@controller/lib/outreach/shops/model'
import { SIGNUP_ALLOWLIST } from '@controller/lib/region/signup-countries'
import { PREVIEW_STATES, PREVIEWS_API, PREVIEWS_PAGE_SIZE, STAFF_VISIT, type PreviewLink, type PreviewList, type PreviewState } from '@controller/lib/store-preview/model'
import { useCopyLink } from './copy-link'
import MakePreview from './MakePreview'

const TONE: Record<PreviewState, Tone> = { made: 'muted', opened: 'blue', taken: 'green', ended: 'amber', removed: 'red' }
/** Its link still opens. */
const live = (p: PreviewLink) => p.state !== 'ended' && p.state !== 'removed'

/** The store previews made so far, and where to make one. Filters live in the address. */
export default function PreviewsClient() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const toast = useActionToast()
  const confirm = useConfirm()
  const copy = useCopyLink()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [making, setMaking] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<PreviewLink | null>(null)

  // i18n-keys: controller.console.outreach.previews.states.*, controller.console.outreach.shops.trades.*
  const fields = useMemo<FilterField[]>(
    () => [
      { key: 'state', name: 'state', type: 'multi-select', quick: true, label: t('outreach.previews.cols.state'), options: PREVIEW_STATES.map(v => ({ value: v, label: t(`outreach.previews.states.${v}`) })) },
      { key: 'trade', name: 'trade', type: 'multi-select', label: t('outreach.shops.cols.trade'), options: TRADES.map(v => ({ value: v, label: t(`outreach.shops.trades.${v}`) })) },
      { key: 'country', name: 'country', type: 'multi-select', label: t('outreach.shops.country'), options: SIGNUP_ALLOWLIST.map(v => ({ value: v, label: countryName(v, locale) })) },
    ],
    [t, locale]
  )
  const query = useFilterQuery(fields, { search: 'q' })
  const list = useInfiniteList<PreviewLink>({
    key: query,
    pageSize: PREVIEWS_PAGE_SIZE,
    getKey: p => p.id,
    fetchPage: (page, signal) => fetchJson<PreviewList<PreviewLink>>(`${PREVIEWS_API}?${query ? `${query}&` : ''}page=${page}`, signal),
  })
  // What is ticked is always on the list below.
  useEffect(() => setPicked(new Set()), [query])

  const sure = (count: number) => ({ title: t('outreach.previews.delete'), message: t('outreach.previews.deleteBody', { count }), confirmLabel: t('outreach.previews.delete'), variant: 'danger' as const })
  async function remove(rows: PreviewLink[]) {
    const { ok, data } = await api<{ deleted: number }>(PREVIEWS_API, { method: 'DELETE', json: { ids: rows.map(p => p.id) } })
    if (!ok) return toast.error(data.error || t('outreach.previews.deleteFailed'))
    toast.success(t('outreach.previews.deleted', { count: data.deleted }))
    setPicked(old => new Set([...old].filter(id => !rows.some(p => p.id === id))))
    list.reload()
  }
  // One window at a time: the details close before the question opens.
  async function removeShown(p: PreviewLink) {
    setShown(null)
    if (await confirm(sure(1))) await remove([p])
  }

  const state = (p: PreviewLink) => <Badge tone={TONE[p.state]}>{t(`outreach.previews.states.${p.state}`)}</Badge>
  const about = (p: PreviewLink) => [t(`outreach.shops.trades.${p.trade}`), p.city, countryName(p.country, locale)].filter(Boolean).join(' · ')
  const opened = (p: PreviewLink) => (p.opened ? t('outreach.previews.openedTimes', { count: p.opened, date: dateIN(p.lastOpenedAt, locale) }) : t('outreach.previews.neverOpened'))
  const language = (p: PreviewLink) => LOCALE_INFO[p.language as keyof typeof LOCALE_INFO]?.label ?? p.language

  const cols: DataCol<PreviewLink>[] = [
    {
      key: 'shop', label: t('outreach.shops.cols.shop'), wrap: true,
      render: p => (
        <span className="flex min-w-0 flex-col">
          <span className="break-words font-medium text-foreground">{p.name || '-'}</span>
          <span className="break-words text-xs font-normal text-foreground-muted">{about(p)}</span>
        </span>
      ),
    },
    {
      key: 'state', label: t('outreach.previews.cols.state'),
      render: p => (
        <span className="flex flex-col items-start gap-1">
          {state(p)}
          {p.filling && <span className="text-xs text-foreground-muted">{t('outreach.previews.finding')}</span>}
        </span>
      ),
    },
    { key: 'opened', label: t('outreach.previews.cols.opened'), wrap: true, render: opened },
    { key: 'language', label: t('outreach.shops.cols.language'), hideBelow: 'lg', render: language },
    { key: 'products', label: t('outreach.previews.cols.products'), num: true, hideBelow: 'lg', render: p => p.ownProducts },
    { key: 'until', label: t('outreach.previews.cols.until'), render: p => dateIN(p.expiresAt, locale) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      {canWrite && <TabAction onClick={() => setMaking(true)} icon={<Plus className="h-4 w-4" />} label={t('outreach.previews.make')} />}
      <ListFilters entity="store-previews" fields={fields} search={{ placeholder: t('outreach.previews.search'), param: 'q' }} noun={t('outreach.previews.noun')} views={false} share={false} />
      <DataTable
        rows={list.rows}
        infinite={list}
        cols={cols}
        rowKey={p => p.id}
        noun={t('outreach.previews.noun')}
        selectable={canWrite}
        selection={{ selected: picked, onChange: setPicked }}
        bulkActions={[{ key: 'delete', scope: 'ecom_outreach:write', danger: true, confirm: sure(picked.size).message, onRun: remove, label: t('outreach.previews.delete'), icon: <Trash2 className="h-4 w-4" /> }]}
        rowActions={p => [
          { key: 'copy', hidden: !live(p), onSelect: () => copy(p.url), label: t('outreach.previews.copy'), icon: Copy },
          { key: 'open', hidden: !live(p), href: `${p.url}${STAFF_VISIT}`, target: '_blank', label: t('outreach.previews.open'), icon: ExternalLink },
          { key: 'delete', hidden: !canWrite || p.state === 'removed', confirm: sure(1), onSelect: () => remove([p]), label: t('outreach.previews.delete'), icon: Trash2, variant: 'danger' },
        ]}
        mobileCard={p => (
          <MobilePickCard
            name={p.name || '-'}
            badge={state(p)}
            picked={picked.has(p.id)}
            onPick={canWrite ? () => setPicked(old => new Set(old.has(p.id) ? [...old].filter(k => k !== p.id) : [...old, p.id])) : undefined}
            onOpen={() => setShown(p)}
          >
            <span className="block">{about(p)}</span>
            <span className="block">{opened(p)}</span>
          </MobilePickCard>
        )}
        empty={query ? t('outreach.previews.noneMatch') : {
          icon: <Store className="h-5 w-5" />, title: t('outreach.previews.emptyTitle'), body: t('outreach.previews.emptyBody'),
          actionNode: canWrite && <button type="button" className={btnPrimary} onClick={() => setMaking(true)}>{t('outreach.previews.make')}</button>,
        }}
      />
      {canWrite && <MakePreview open={making} onClose={() => setMaking(false)} onMade={list.reload} />}

      <MobileDetailSheet
        open={!!shown}
        onClose={() => setShown(null)}
        title={shown?.name || '-'}
        subtitle={shown && about(shown)}
        footer={shown && live(shown) && (
          <ButtonRow>
            <a href={`${shown.url}${STAFF_VISIT}`} target="_blank" rel="noopener noreferrer" className={btnGhost}>{t('outreach.previews.open')}</a>
            <button
              type="button" className={btnPrimary}
              onClick={() => {
                setShown(null)
                void copy(shown.url)
              }}
            >
              {t('outreach.previews.copy')}
            </button>
          </ButtonRow>
        )}
      >
        {shown && (
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              {state(shown)}
              {shown.filling && <span className="text-xs text-foreground-muted">{t('outreach.previews.finding')}</span>}
            </div>
            <Fields>
              <Field label={t('outreach.previews.cols.opened')} value={opened(shown)} />
              <Field label={t('outreach.previews.cols.until')} value={dateIN(shown.expiresAt, locale)} />
              <Field label={t('outreach.previews.cols.products')} value={String(shown.ownProducts)} />
              <Field label={t('outreach.shops.cols.language')} value={language(shown)} />
            </Fields>
            {canWrite && shown.state !== 'removed' && (
              <button type="button" onClick={() => removeShown(shown)} className="flex min-h-11 items-center text-sm font-medium text-red-600 dark:text-red-400">{t('outreach.previews.delete')}</button>
            )}
          </div>
        )}
      </MobileDetailSheet>
    </div>
  )
}
