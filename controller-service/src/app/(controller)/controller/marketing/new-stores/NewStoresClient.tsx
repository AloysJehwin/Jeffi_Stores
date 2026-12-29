'use client'

import { useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Settings } from 'lucide-react'
import { btnGhost, count, Kpi, Tabs } from '@/components/admin/kit/core'
import { PageHeader } from '@/components/admin/kit/layout'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { useOverviewData } from '@/components/admin/kit/period'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { isSpan, NEW_STORES_API, SPANS, totalOf, type Cost, type NewStoresView, type Span } from '@controller/lib/marketing/new-stores/model'
import { rupees } from '@controller/lib/marketing/new-stores/words'
import Evenings from './_components/Evenings'
import GoalCard from './_components/GoalCard'
import NewStoresLoading from './_components/NewStoresLoading'
import SettingsDialog from './_components/SettingsDialog'
import WaysTable from './_components/WaysTable'

/** Counts only: no names of shops or people, and nothing a store sold. */
export default function NewStoresClient({ hasGoal }: { hasGoal: boolean }) {
  const t = useTranslations('controller.marketing.newStores')
  const toast = useActionToast()
  const pathname = usePathname()
  const sp = useSearchParams()
  const { push, pending } = useListNav()
  const canWrite = useCanWrite('marketing:write')
  const [setting, setSetting] = useState(false)
  const asked = sp.get('span')
  const span: Span = isSpan(asked) ? asked : 'today'
  const { data, error, loading, reload } = useOverviewData<NewStoresView>(`${NEW_STORES_API}?span=${span}`)
  const goal = data ? !!data.goal : hasGoal

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={canWrite && (
          <button type="button" onClick={() => setSetting(true)} disabled={!data} aria-label={t('settings.title')} className={`${btnGhost} ${phoneIcon}`}>
            <Settings aria-hidden className="h-4 w-4 md:hidden" />
            {t('settings.title')}
          </button>
        )}
      />
      {/* i18n-keys: controller.marketing.newStores.spans.* */}
      <Tabs<Span>
        tabs={SPANS.map(id => ({ id, label: t(`spans.${id === 'all' && !goal ? 'month' : id}`) }))}
        value={span}
        onChange={next => push(`${pathname}?span=${next}`, { scroll: false })}
      />
      <ListBusy nav={false} busy={pending || loading} dim={!!data}>
        {error ? (
          <ErrorState body={error} actionNode={<button type="button" onClick={reload} className={btnGhost}>{t('tryAgain')}</button>} />
        ) : !data ? (
          <NewStoresLoading />
        ) : (
          <div className="space-y-5 max-md:space-y-4">
            <GoalCard view={data} onSet={canWrite ? () => setSetting(true) : undefined} />
            <Totals view={data} />
            <WaysTable numbers={data.numbers} />
            <Evenings />
          </div>
        )}
      </ListBusy>
      {setting && data && (
        <SettingsDialog
          view={data}
          onClose={() => setSetting(false)}
          onSaved={() => {
            toast.success(t('settings.saved'))
            reload()
          }}
        />
      )}
    </>
  )
}

function Totals({ view }: { view: NewStoresView }) {
  const t = useTranslations('controller.marketing.newStores')
  const n = totalOf(view.numbers)
  const known = (c: Cost) => (c.gaps.length && !c.paise ? t('cost.unknown') : rupees(c.paise))
  return (
    <WidgetArea area="console.marketing.new_stores.kpis">
      <Kpi key="signups" label={t('counts.signups')} value={count(n.signups)} />
      <Kpi key="live" label={t('counts.live')} value={count(n.live)} />
      <Kpi key="paid" label={t('counts.paid')} value={count(n.paid)} />
      <Kpi key="cost" label={t('counts.cost')} value={known(n.cost)} sub={n.cost.gaps.length ? t('cost.incomplete') : undefined} />
    </WidgetArea>
  )
}
