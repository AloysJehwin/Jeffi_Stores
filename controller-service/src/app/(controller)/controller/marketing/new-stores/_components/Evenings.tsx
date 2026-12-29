'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import CollapsibleSection from '@/components/admin/CollapsibleSection'
import { api, count } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { usePagedList } from '@/components/admin/kit/pager'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import { DAYS_PAGE_SIZE, NEW_STORES_API, totalOf, WAYS, type KeptDay, type KeptDays } from '@controller/lib/marketing/new-stores/model'
import { costWords, dayWords, wayWords, type T } from '@controller/lib/marketing/new-stores/words'

/** The days as they were kept; read only once somebody opens the list. */
export default function Evenings() {
  const t = useTranslations('controller.marketing.newStores')
  return (
    <CollapsibleSection title={t('evenings.title')}>
      <DayList />
    </CollapsibleSection>
  )
}

function DayList() {
  const t = useTranslations('controller.marketing.newStores')
  const locale = useLocale()
  const [open, setOpen] = useState<KeptDay | null>(null)
  const list = usePagedList<KeptDay>({
    key: 'days',
    pageSize: DAYS_PAGE_SIZE,
    fetchPage: async (page, signal) => {
      const { ok, data } = await api<KeptDays>(`${NEW_STORES_API}?days=${page}`, { signal })
      if (!ok || !data) throw new Error(t('evenings.failed'))
      return data
    },
  })
  const num = (key: 'signups' | 'live' | 'paid'): DataCol<KeptDay> => ({ key, label: t(`counts.${key}`), num: true, render: d => count(totalOf(d.numbers)[key]) })
  const cols: DataCol<KeptDay>[] = [
    {
      key: 'day', label: t('settings.markDay'),
      render: d => <span className="font-medium text-foreground">{dayWords(d.day, locale)}{!d.closed && <span className="ms-2 text-xs font-normal text-foreground-muted">{t('evenings.open')}</span>}</span>,
    },
    num('signups'), num('live'), num('paid'),
    { key: 'cost', label: t('counts.cost'), num: true, render: d => costWords(t as T, totalOf(d.numbers).cost) },
  ]
  return (
    <>
      <p className="mb-3 text-xs text-foreground-muted">{t('evenings.hint')}</p>
      <DataTable
        bare
        rows={list.rows}
        cols={cols}
        rowKey={d => d.day}
        loading={list.loading && !list.rows.length}
        error={list.error}
        pager={list.pager}
        noun={t('evenings.noun')}
        empty={t('evenings.empty')}
        onRowClick={setOpen}
        mobileCard={d => (
          <MobileListCard onTap={() => setOpen(d)}>
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-sm font-semibold text-foreground">{dayWords(d.day, locale)}</span>
              {!d.closed && <span className="text-xs text-foreground-muted">{t('evenings.open')}</span>}
            </span>
            <span className="mt-0.5 block text-sm text-foreground-secondary">{wayWords(t as T, null, totalOf(d.numbers)) ?? t('quiet')}</span>
          </MobileListCard>
        )}
      />
      {open && <DayDialog day={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function DayDialog({ day, onClose }: { day: KeptDay; onClose: () => void }) {
  const t = useTranslations('controller.marketing.newStores')
  const locale = useLocale()
  // i18n-keys: controller.marketing.newStores.ways.*
  const ways = WAYS.flatMap(w => {
    const words = wayWords(t as T, w, day.numbers[w])
    return words ? [{ way: w, words }] : []
  })
  return (
    <Dialog open onClose={onClose} title={dayWords(day.day, locale)} description={day.closed ? undefined : t('evenings.open')}>
      {ways.length ? (
        <dl className="space-y-3">
          {ways.map(({ way, words }) => (
            <div key={way}>
              <dt className="text-sm font-semibold text-foreground">{t(`ways.${way}`)}</dt>
              <dd className="mt-0.5 text-sm text-foreground-secondary">{words}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-foreground-muted">{t('quiet')}</p>
      )}
    </Dialog>
  )
}
