'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { OverviewPanel, useTab } from '../../orders/_components/overview-shared'
import { LABELS_KPIS } from './overview-kpis'

type View = 'overview' | 'labels'

// The generator owns ?tab (product / batch / serial), so the page switch uses ?view.
export default function LabelsTabs({ generator }: { generator: React.ReactNode }) {
  const t = useTranslations('admin.commerce')
  const [view, setView] = useTab<View>(['overview', 'labels'], 'overview', {
    param: 'view',
    legacy: sp => (sp.get('tab') ? 'labels' : null),
  })
  const tabs: { id: View; label: string }[] = [
    { id: 'overview', label: t('labels.overview.tab') },
    { id: 'labels', label: t('labels.overview.generatorTab') },
  ]
  // i18n-keys: admin.commerce.labels.kpi.*
  const kpis = LABELS_KPIS.map(k => t(`labels.kpi.${k}`))
  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="labels.tabs">
          <Tabs tabs={tabs} value={view} onChange={setView} />
        </div>
        {view === 'overview' ? <div data-tour="labels.overview"><OverviewPanel endpoint="/api/admin/labels/overview" kpis={kpis} /></div> : generator}
      </div>
    </TabActionsHost>
  )
}
