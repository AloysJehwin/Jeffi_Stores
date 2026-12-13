'use client'

import { useTranslations } from 'next-intl'
import { FileSpreadsheet, Upload, Sheet, History } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Alarm, Bar, Chip, Figure, Film, Head, Press, Row, Show, Status, useSample } from './motion-a'

const SKUS = [
  { sku: 'NS-HD-01', item: 'headphones', price: 2499 },
  { sku: 'NS-LP-02', item: 'lamp', price: 3199 },
  { sku: 'NS-MG-04', item: 'mugSet', price: 1240 },
] as const

export default function DataSourceDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'template', label: t('apps.demos.dataSource.stepTemplate'), icon: FileSpreadsheet },
    { id: 'upload', label: t('apps.demos.dataSource.stepUpload'), icon: Upload },
    { id: 'sheet', label: t('apps.demos.dataSource.stepSheet'), icon: Sheet },
    { id: 'history', label: t('apps.demos.dataSource.stepHistory'), icon: History },
  ]
  const imports = [
    { when: t('apps.words.justNow'), src: t('apps.demos.dataSource.sheetSync'), rows: 118, tone: 'ok' as const, state: t('apps.demos.dataSource.clean') },
    { when: t('apps.words.daysAgo', { count: 2 }), src: 'nova-products.xlsx', rows: 120, tone: 'warn' as const, state: t('apps.demos.dataSource.skippedCount', { count: 5 }) },
    { when: t('apps.words.daysAgo', { count: 9 }), src: 'nova-march.csv', rows: 64, tone: 'ok' as const, state: t('apps.demos.dataSource.clean') },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 3]} caption={t('apps.demos.dataSource.caption')}>
      {(step, beat) => (
        <>
          {step === 'template' && (
            <>
              <Head title={t('apps.demos.dataSource.templateTitle')} />
              <div className="mb-3 flex flex-wrap gap-2">
                <Press icon={FileSpreadsheet} label={t('apps.demos.dataSource.excel')} done={beat >= 1} doneLabel={t('apps.demos.dataSource.downloaded')} />
                <Chip>{t('apps.demos.dataSource.sheetsHint')}</Chip>
              </div>
              <div className="space-y-2">
                {SKUS.map((r, i) => (
                  <Show key={r.sku} when={beat >= i + 2} x={-16} y={0}>
                    <Row title={r.sku} sub={item(r.item)} right={<b className="text-sm tabular-nums text-foreground">{rs(r.price)}</b>} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.dataSource.skuKey')}</p></Show>
            </>
          )}

          {step === 'upload' && (
            <>
              <Row title="nova-products.xlsx" sub={t('apps.demos.dataSource.limits')} right={<Chip tone={beat >= 2 ? 'ok' : 'neutral'}>{beat >= 2 ? t('apps.demos.dataSource.checked', { count: 120 }) : t('apps.demos.dataSource.uploading')}</Chip>} />
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Figure label={t('apps.demos.dataSource.created')} value={beat >= 3 ? 84 : 0} accent />
                <Figure label={t('apps.demos.dataSource.updated')} value={beat >= 3 ? 31 : 0} />
                <Figure label={t('apps.demos.dataSource.skipped')} value={beat >= 3 ? 5 : 0} />
              </div>
              <Show when={beat >= 4} className="mt-3">
                <Alarm on className="bg-surface-elevated px-3 py-2"><p className="text-sm font-semibold text-foreground">{t('apps.demos.dataSource.problemRows', { count: 5 })}</p><p className="text-xs text-foreground-muted">{t('apps.demos.dataSource.fixAndUpload')}</p></Alarm>
              </Show>
            </>
          )}

          {step === 'sheet' && (
            <>
              <Head title={t('apps.demos.dataSource.sheetTitle')} />
              <div className="space-y-2">
                <Row title={t('apps.demos.dataSource.googleAccount')} sub="admin@novashop.example" right={<Chip tone="ok">{t('apps.demos.dataSource.connected')}</Chip>} />
                <Show when={beat >= 1}><Row title={t('apps.demos.dataSource.sheetName')} sub={t('apps.demos.dataSource.schedule')} right={<Chip tone="ok">{t('apps.demos.dataSource.linked')}</Chip>} /></Show>
              </div>
              <div className="mt-4 flex flex-col items-center gap-3">
                <Show when={beat >= 2}><Press icon={Sheet} label={t('apps.demos.dataSource.syncNow')} done={beat >= 4} doneLabel={t('apps.demos.dataSource.syncDone', { count: 118 })} /></Show>
                <Bar pct={beat >= 3 ? 100 : 0} className="w-full max-w-xs" />
              </div>
            </>
          )}

          {step === 'history' && (
            <>
              <Head title={t('apps.demos.dataSource.historyTitle')} />
              <div className="space-y-2">
                {imports.map((r, i) => (
                  <Show key={r.src} when={beat > i} x={16} y={0}>
                    <Row title={r.src} sub={`${r.when} · ${t('apps.demos.dataSource.rows', { count: r.rows })}`} right={<Status tone={r.tone} label={r.state} />} />
                  </Show>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Film>
  )
}
