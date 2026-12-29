'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { count } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { Field, Fields } from '@/components/admin/kit/layout'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import { COUNTS, isCounted, WAYS, type CountKey, type Numbers, type Way } from '@controller/lib/marketing/new-stores/model'
import { costWords, wayWords, type T } from '@controller/lib/marketing/new-stores/words'

/** One row a way; a tap says what its numbers mean and which costs are missing. */
export default function WaysTable({ numbers }: { numbers: Numbers }) {
  const t = useTranslations('controller.marketing.newStores')
  const [open, setOpen] = useState<Way | null>(null)
  // i18n-keys: controller.marketing.newStores.ways.*, controller.marketing.newStores.counts.*
  const col = (k: CountKey, hideBelow?: 'lg' | 'xl'): DataCol<Way> => ({
    key: k, label: t(`counts.${k}`), num: true, hideBelow,
    render: w => (isCounted(w, k) ? count(numbers[w][k]) : <span className="text-foreground-muted"><span aria-hidden>-</span><span className="sr-only">{t('notCounted')}</span></span>),
  })
  const cols: DataCol<Way>[] = [
    { key: 'way', label: t('counts.way'), wrap: true, render: w => <span className="font-medium text-foreground">{t(`ways.${w}`)}</span> },
    col('contacts'), col('answers', 'lg'), col('previews', 'lg'), col('opened', 'xl'), col('signups'), col('live'), col('paid'),
    { key: 'cost', label: t('counts.cost'), num: true, render: w => costWords(t as T, numbers[w].cost) },
  ]
  return (
    <>
      <DataTable
        rows={[...WAYS]}
        cols={cols}
        rowKey={w => w}
        onRowClick={setOpen}
        mobileCard={w => (
          <MobileListCard onTap={() => setOpen(w)}>
            <span className="block text-sm font-semibold text-foreground">{t(`ways.${w}`)}</span>
            <span className="mt-0.5 block text-sm text-foreground-secondary">{wayWords(t as T, w, numbers[w]) ?? t('nothing')}</span>
          </MobileListCard>
        )}
      />
      {open && <WayDialog way={open} numbers={numbers} onClose={() => setOpen(null)} />}
    </>
  )
}

function WayDialog({ way, numbers, onClose }: { way: Way; numbers: Numbers; onClose: () => void }) {
  const t = useTranslations('controller.marketing.newStores')
  const n = numbers[way]
  // i18n-keys: controller.marketing.newStores.about.*, controller.marketing.newStores.cost.gaps.*
  return (
    <Dialog open onClose={onClose} title={t(`ways.${way}`)}>
      <div className="space-y-4">
        <Fields>
          {COUNTS.filter(k => isCounted(way, k)).map(k => <Field key={k} label={t(`counts.${k}`)} value={count(n[k])} />)}
          <Field label={t('counts.cost')} value={costWords(t as T, n.cost)} />
        </Fields>
        {n.cost.gaps.map(g => <p key={g} className="text-sm text-foreground">{t(`cost.gaps.${g}`)}</p>)}
        <p className="text-sm text-foreground-muted">{t(`about.${way}`)}</p>
      </div>
    </Dialog>
  )
}
