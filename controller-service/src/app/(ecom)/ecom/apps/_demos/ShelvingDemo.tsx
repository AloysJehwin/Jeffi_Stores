'use client'

import { useTranslations } from 'next-intl'
import { LayoutGrid, PackagePlus, MoveRight, Printer } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { type DemoStep } from './kit'
import { Barcode, Bar, Chip, Film, Head, Press, Row, Show, Stamp, Tile, useSample } from './motion-a'

const PATH = ['A', '02', '3', 'B']

export default function ShelvingDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'map', label: t('apps.demos.shelving.stepMap'), icon: LayoutGrid },
    { id: 'assign', label: t('apps.demos.shelving.stepAssign'), icon: PackagePlus },
    { id: 'move', label: t('apps.demos.shelving.stepMove'), icon: MoveRight },
    { id: 'labels', label: t('apps.demos.shelving.stepLabels'), icon: Printer },
  ]
  const levels = [t('apps.demos.shelving.aisle'), t('apps.demos.shelving.rack'), t('apps.demos.shelving.shelf'), t('apps.demos.shelving.bin')]
  const lamp = item('lamp')
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.shelving.caption')}>
      {(step, beat) => (
        <>
          {step === 'map' && (
            <>
              <Head title={t('apps.demos.shelving.newLocation')} right={<Chip>Nova Chennai</Chip>} />
              <p className="mb-2 text-xs text-foreground-muted">{t('apps.demos.shelving.openShelf', { code: 'NC-OPEN' })}</p>
              <div className="grid grid-cols-2 gap-2">
                {levels.map((l, i) => (
                  <Show key={l} when={beat > i} y={8}>
                    <div className="rounded-xl bg-surface-elevated px-3 py-2"><span className="text-[11px] font-medium text-foreground-muted">{l}</span><b className="block font-display text-xl font-black text-foreground">{PATH[i]}</b></div>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="ok">{t('apps.demos.shelving.code', { code: 'A-02-3-B' })}</Chip></Show>
            </>
          )}

          {step === 'assign' && (
            <>
              <Head title={t('apps.demos.shelving.assignTitle', { code: 'A-02-3-B' })} />
              <Row lead={<Tile kind="lamp" />} title={lamp} sub="NS-LP-02" right={<Chip>{t('apps.demos.shelving.onShelves', { count: 6 })}</Chip>} />
              <Show when={beat >= 2} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.shelving.unallocated', { count: 11 })}</p></Show>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Show when={beat >= 1}><span className="rounded-xl bg-surface-elevated px-4 py-2 font-display text-2xl font-black tabular-nums"><CountUp value={beat >= 3 ? 11 : 0} /></span></Show>
                <Show when={beat >= 3}><Press label={t('apps.demos.shelving.assign')} done={beat >= 4} doneLabel={t('apps.demos.shelving.assigned', { count: 11 })} /></Show>
              </div>
            </>
          )}

          {step === 'move' && (
            <>
              <Head title={t('apps.demos.shelving.moveTitle', { product: lamp })} />
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="min-w-0 rounded-2xl bg-surface-elevated p-3 text-center"><span className="text-[11px] text-foreground-muted">{t('apps.demos.shelving.from')}</span><b className="block font-display text-lg font-black">A-02-3-B</b><b className="tabular-nums"><CountUp value={beat >= 3 ? 5 : 11} /></b></div>
                <MoveRight className="h-5 w-5 ecom-accent-text" aria-hidden />
                <div className="min-w-0 rounded-2xl bg-surface-elevated p-3 text-center"><span className="text-[11px] text-foreground-muted">{t('apps.demos.shelving.to')}</span><b className="block font-display text-lg font-black">B-01-1-A</b><b className="tabular-nums"><CountUp value={beat >= 3 ? 6 : 0} /></b></div>
              </div>
              <Show when={beat >= 1} className="mt-3"><Press tick={beat} label={t('apps.demos.shelving.move', { count: 6 })} done={beat >= 4} doneLabel={t('apps.demos.shelving.moved')} /></Show>
              <Bar pct={beat >= 3 ? 100 : 0} className="mt-3" />
            </>
          )}

          {step === 'labels' && (
            <div className="flex h-full flex-col items-center justify-center gap-3">
              <div className="relative w-full max-w-60 rounded-2xl bg-surface-elevated p-4 text-center shadow-lg">
                <b className="font-display text-2xl font-black">A-02-3-B</b>
                <Barcode className="mt-2 h-12" />
                <Stamp when={beat >= 3} className="absolute -right-2 -top-3"><span className="rounded-full org-burgundy-bg px-3 py-1 text-xs font-bold">QR</span></Stamp>
              </div>
              <Show when={beat >= 1}><Chip>{t('apps.demos.shelving.labelCount', { count: 4 })}</Chip></Show>
              <Show when={beat >= 2}><Press icon={Printer} label={t('apps.demos.shelving.download')} done={beat >= 4} doneLabel={t('apps.demos.shelving.downloaded')} /></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
