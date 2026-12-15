'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { FlaskConical, ListChecks, UserCheck, ScanBarcode } from 'lucide-react'
import { type DemoStep } from './kit'
import { Barcode, Laser, Tile, useSample } from './motion-a'
import { CARD, Chip, Film, Mini, Num, Press, Rise, useFilm } from './motion-b'

export default function BarcodesDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'dry', label: t('apps.demos.barcodes.stepDryRun'), icon: FlaskConical },
    { id: 'matches', label: t('apps.demos.barcodes.stepMatches'), icon: ListChecks },
    { id: 'review', label: t('apps.demos.barcodes.stepReview'), icon: UserCheck },
    { id: 'bench', label: t('apps.demos.barcodes.stepBench'), icon: ScanBarcode },
  ]
  const film = useFilm(STEPS, [3, 3, 3, 3])
  const b = film.beat
  const matches = [
    { kind: 'headphones' as const, ean: '8906012345671', how: t('apps.demos.barcodes.exact') },
    { kind: 'earbuds' as const, ean: '8906012345688', how: t('apps.demos.barcodes.brandPart') },
    { kind: 'lamp' as const, ean: '8906012345695', how: t('apps.demos.barcodes.exact') },
  ]
  return (
    <Film film={film} caption={t('apps.demos.barcodes.caption')}>
      {film.step === 'dry' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.barcodes.intro')}</p>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.barcodes.dryRun')} doneLabel={t('apps.demos.barcodes.dryRunDone')} onClick={film.finish} />
          <Rise show={b >= 2} className="grid grid-cols-3 gap-2">
            <Mini label={t('apps.demos.barcodes.checked')} value={<Num on={b >= 2} value={120} format="number" />} />
            <Mini label={t('apps.demos.barcodes.safe')} value={<Num on={b >= 2} value={96} format="number" />} accent />
            <Mini label={t('apps.demos.barcodes.toReview')} value={<Num on={b >= 2} value={18} format="number" />} />
          </Rise>
          <Rise show={b >= 3} y={6}><Chip tone="neutral">{t('apps.demos.barcodes.resumes')}</Chip></Rise>
        </>
      )}

      {film.step === 'matches' && (
        <>
          {matches.map((m, i) => (
            <Rise key={m.ean} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <Tile kind={m.kind} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{item(m.kind)}</p>
                <p className="truncate font-mono text-xs text-foreground-muted">EAN {m.ean}</p>
              </div>
              <Chip side tone="ok">{m.how}</Chip>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'review' && (
        <>
          <div className={clsx(CARD, 'space-y-1')}>
            <Chip tone="warn">{t('apps.demos.barcodes.doubtful')}</Chip>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.barcodes.yours')}</p>
            <p className="break-words text-sm font-semibold">{item('monitors')} · NS-SPK-02</p>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.barcodes.onAmazon')}</p>
            <p className="break-words text-sm">Nova Studio Monitor Speakers, Pair</p>
          </div>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.barcodes.accept')} doneLabel={t('apps.demos.barcodes.accepted')} onClick={film.finish} />
          <Rise show={b >= 3} y={6}><Chip tone="neutral">{t('apps.demos.barcodes.neverOver')}</Chip></Rise>
        </>
      )}

      {film.step === 'bench' && (
        <>
          <div className="relative overflow-hidden rounded-2xl org-sand px-4 py-5">
            <Laser on={b >= 1 && b < 3} />
            <Barcode className="h-14" />
            <p className="mt-2 text-center font-mono text-xs text-foreground-muted">8906012345701</p>
          </div>
          <Rise show={b >= 2} className={clsx(CARD, 'flex items-center gap-3')}>
            <Tile kind="mugSet" />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{item('mugSet')}</p>
            <Chip side tone="ok">{t('apps.demos.barcodes.savedTo', { sku: 'NS-MG-04' })}</Chip>
          </Rise>
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.barcodes.benchCopy')}</p></Rise>
        </>
      )}
    </Film>
  )
}
