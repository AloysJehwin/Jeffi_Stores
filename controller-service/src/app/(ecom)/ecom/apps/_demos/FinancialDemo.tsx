'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Wallet, Hourglass, LineChart as ChartIcon, Download, FileSpreadsheet, Check } from 'lucide-react'
import { useSampleDate, rs, type DemoStep } from './kit'
import { CARD, Chip, Film, Legend, LineChart, Meter, Mini, Num, Press, Rise, Row, useFilm } from './motion-b'

export default function FinancialDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const october = sampleDate(10, 1, { month: 'long' })
  const STEPS: DemoStep[] = [
    { id: 'recv', label: t('apps.demos.financial.stepReceivables'), icon: Wallet },
    { id: 'ageing', label: t('apps.demos.financial.stepAgeing'), icon: Hourglass },
    { id: 'pl', label: t('apps.demos.financial.stepPl'), icon: ChartIcon },
    { id: 'export', label: t('apps.demos.financial.stepExport'), icon: Download },
  ]
  const film = useFilm(STEPS, [3, 2, 4, 4])
  const b = film.beat
  const receivables = [
    { name: 'Meridian Cafés', invoice: 'INV-0177', due: sampleDate(10, 28), amount: 47082, tone: 'warn' as const, tag: t('apps.demos.financial.dueIn', { count: 16 }) },
    { name: 'Blue Door Studio', invoice: 'INV-0171', due: sampleDate(10, 2), amount: 12400, tone: 'bad' as const, tag: t('apps.demos.financial.overdue', { count: 10 }) },
  ]
  const ageing: [string, number, number][] = [[t('apps.demos.financial.current'), 47082, 100], [t('apps.demos.financial.days1to30'), 12400, 26], ['31–60', 0, 0], ['60+', 0, 0]]
  return (
    <Film film={film} caption={t('apps.demos.financial.caption')}>
      {film.step === 'recv' && (
        <>
          <Mini label={t('apps.demos.financial.outstanding')} value={<Num on={b >= 1} value={59482} />} accent />
          {receivables.map((r, i) => (
            <Rise key={r.invoice} show={b >= i + 2} x={-24} y={0} className={CARD}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <b className="min-w-0 truncate" title={r.name}>{r.name}</b>
                <b className="shrink-0 tabular-nums">{rs(r.amount)}</b>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-foreground-muted">{r.invoice} · {t('apps.demos.financial.due')} {r.due}</span>
                <Chip tone={r.tone}>{r.tag}</Chip>
              </div>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'ageing' && (
        <div className={clsx(CARD, 'space-y-4 !py-4')}>
          {ageing.map(([label, amount, pct], i) => (
            <Meter key={label} label={label} value={<Num on={b >= 1} value={amount} />} pct={pct} on={b >= 1} delay={i * 0.12} gold={i > 0} />
          ))}
        </div>
      )}

      {film.step === 'pl' && (
        <>
          <LineChart
            on={b >= 1}
            labels={[5, 6, 7, 8, 9, 10].map(m => sampleDate(m, 1, { month: 'short' }))}
            series={[{ values: [112, 128, 121, 149, 166, 184], tone: 'burgundy' }, { values: [71, 80, 78, 90, 97, 104], tone: 'gold' }]}
          />
          <Legend items={[{ label: t('apps.demos.financial.sales'), tone: 'burgundy' }, { label: t('apps.demos.financial.costs'), tone: 'gold' }]} />
          <div className={clsx(CARD, 'space-y-1')}>
            <p className="text-xs font-semibold text-foreground-muted">{october}</p>
            <Rise show={b >= 2} y={6} className="space-y-1">
              <Row label={t('apps.demos.financial.sales')} value={rs(184200)} />
              <Row label={t('apps.demos.financial.cogs')} value={'−' + rs(91300)} />
            </Rise>
            <Rise show={b >= 3} y={6} className="space-y-1">
              <Row label={t('apps.demos.financial.fees')} value={'−' + rs(4120)} />
              <Row label={t('apps.demos.financial.shipping')} value={'−' + rs(8900)} />
            </Rise>
            <Rise show={b >= 4} y={6}><Row label={t('apps.demos.financial.net')} value={<Num on={b >= 4} value={79880} />} strong /></Rise>
          </div>
        </>
      )}

      {film.step === 'export' && (
        <>
          <h3 className="font-display text-xl font-black">{t('apps.demos.financial.exportTitle')}</h3>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.financial.exportCopy')}</p>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.financial.exportMonth', { month: october })} doneLabel={t('apps.words.exported')} onClick={film.finish} />
          {['october-2024.csv', 'october-2024.xml'].map((file, i) => (
            <Rise key={file} show={b >= i + 3} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <FileSpreadsheet aria-hidden className="h-5 w-5 shrink-0 ecom-accent-text" />
              <span className="min-w-0 flex-1 truncate font-mono text-sm" title={file}>{file}</span>
              <Check aria-hidden className="h-4 w-4 shrink-0 org-sage-text" />
            </Rise>
          ))}
        </>
      )}
    </Film>
  )
}
