'use client'

import { useTranslations } from 'next-intl'
import { Filter, CheckSquare, SlidersHorizontal, Undo2 } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Chip, Film, Head, Press, Row, Show, Status, Tick, Typed, useSample } from './motion-a'

const ROWS = [
  { item: 'headphones', sku: 'NS-HD-01', was: 2499 },
  { item: 'lamp', sku: 'NS-LP-02', was: 3199 },
  { item: 'mugSet', sku: 'NS-MG-04', was: 1240 },
] as const

export default function ControlsDemo() {
  const t = useTranslations('controller.ecom')
  const { item, cat } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'filter', label: t('apps.demos.controls.stepFilter'), icon: Filter },
    { id: 'select', label: t('apps.demos.controls.stepSelect'), icon: CheckSquare },
    { id: 'apply', label: t('apps.demos.controls.stepApply'), icon: SlidersHorizontal },
    { id: 'undo', label: t('apps.demos.controls.stepUndo'), icon: Undo2 },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 5, 4]} caption={t('apps.demos.controls.caption')}>
      {(step, beat) => (
        <>
          {step === 'filter' && (
            <>
              <Head title={t('apps.demos.controls.filterTitle')} />
              <div className="flex flex-wrap gap-2">
                <Show when={beat >= 1}><Chip>{t('apps.demos.controls.category')}: {cat('audio')}</Chip></Show>
                <Show when={beat >= 2}><Chip>{t('apps.demos.controls.brand')}: Halo Audio</Chip></Show>
                <Show when={beat >= 3}><Chip>{t('apps.demos.controls.status')}: {t('apps.demos.controls.active')}</Chip></Show>
              </div>
              <Show when={beat >= 4} className="mt-4"><p className="text-sm text-foreground-secondary">{t('apps.demos.controls.matches', { count: 14 })}</p></Show>
            </>
          )}

          {step === 'select' && (
            <>
              <Head title={t('apps.demos.controls.selectTitle')} right={<Chip tone="ok">{t('apps.demos.controls.selected', { selected: beat >= 4 ? 3 : Math.min(beat, 2), total: 3 })}</Chip>} />
              <div className="space-y-2">
                {ROWS.map((r, i) => (
                  <Row key={r.sku} lead={<Tick on={beat >= (i === 0 ? 1 : i === 1 ? 2 : 4)} />} title={item(r.item)} sub={`${r.sku} · ${t('apps.demos.controls.exGst', { price: rs(r.was) })}`} />
                ))}
              </div>
              <Show when={beat >= 3} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.controls.selectAll')}</p></Show>
            </>
          )}

          {step === 'apply' && (
            <>
              <Head title={t('apps.demos.controls.operation')} right={<Chip>{t('apps.demos.controls.groupPricing')}</Chip>} />
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Chip tone="ok">{t('apps.demos.controls.inflate')}</Chip>
                <span className="rounded-full bg-surface-elevated px-3 py-1 text-sm font-semibold tabular-nums"><Typed text="+ 5 %" run={beat >= 1} /></span>
              </div>
              <div className="space-y-2">
                {ROWS.map((r, i) => (
                  <Show key={r.sku} when={beat >= 2} y={6} delay={i * 0.08}>
                    <Row title={item(r.item)} sub={r.sku} right={<b className="text-sm tabular-nums text-foreground">{rs(beat >= 4 ? Math.round(r.was * 1.05) : r.was)}</b>} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 3} className="mt-3"><Press label={t('apps.demos.controls.applyTo', { count: 3 })} done={beat >= 5} doneLabel={t('apps.demos.controls.applied')} /></Show>
            </>
          )}

          {step === 'undo' && (
            <>
              <Head title={t('apps.demos.controls.historyTitle')} />
              <Row title={t('apps.demos.controls.inflate')} sub={`${t('apps.demos.controls.products', { count: 3 })} · ${t('apps.words.justNow')}`} right={<Status tone={beat >= 3 ? 'neutral' : 'ok'} label={beat >= 3 ? t('apps.demos.controls.rolledBack') : t('apps.demos.controls.applied')} />} />
              <Show when={beat >= 1} className="mt-3"><Press icon={Undo2} label={t('apps.demos.controls.rollback')} done={beat >= 3} doneLabel={t('apps.demos.controls.restored', { count: 3 })} /></Show>
              <Show when={beat >= 4} className="mt-3 text-sm text-foreground-secondary"><CountUp value={2499} format="inr" /> · {t('apps.demos.controls.priceBack')}</Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
