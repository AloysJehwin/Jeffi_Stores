'use client'

import { useTranslations } from 'next-intl'
import { ScanLine, ClipboardCheck, Truck, Tag as TagIcon } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Barcode, Cell, Chip, Film, Laser, Press, Row, Show, Stamp, Status, Typed, Tile, useSample } from './motion-a'

export default function QuickscanDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'scan', label: t('apps.demos.quickscan.stepScan'), icon: ScanLine },
    { id: 'order', label: t('apps.demos.quickscan.stepOrder'), icon: ClipboardCheck },
    { id: 'ship', label: t('apps.demos.quickscan.stepShip'), icon: Truck },
    { id: 'product', label: t('apps.demos.quickscan.stepProduct'), icon: TagIcon },
  ]
  return (
    <Film steps={STEPS} beats={[3, 3, 4, 4]} caption={t('apps.demos.quickscan.caption')}>
      {(step, beat) => (
        <>
          {step === 'scan' && (
            <div className="flex h-full flex-col items-center justify-center gap-3">
              <div className="relative w-full max-w-64 rounded-2xl bg-surface-elevated p-4">
                <p className="mb-1 text-xs font-semibold text-foreground-secondary">{t('apps.demos.quickscan.slip', { id: '#1043' })}</p>
                <div className="relative py-2"><Laser on={beat < 2} /><Barcode className="h-16" /></div>
                <Stamp when={beat >= 2} className="absolute -right-2 -top-3"><span className="grid h-12 w-12 place-items-center rounded-full org-burgundy-bg"><ScanLine className="h-6 w-6" /></span></Stamp>
              </div>
              <p className="text-xs text-foreground-muted">{t('apps.demos.quickscan.hint')}</p>
              <Show when={beat >= 3}><Chip tone="ok">{t('apps.demos.quickscan.found')}</Chip></Show>
            </div>
          )}

          {step === 'order' && (
            <div className="space-y-2">
              <Row lead={<Tile kind="parcel" />} title={`${t('apps.words.order')} #1043`} sub={`${t('apps.words.customer')}: Ananya Iyer`} right={<Status tone="warn" label={t('apps.demos.quickscan.processing')} />} />
              <Show when={beat >= 1}><Row lead={<Tile kind="headphones" />} title={item('headphones')} sub={`${t('apps.words.qty')} 1`} right={<b className="text-sm tabular-nums">{rs(2499)}</b>} /></Show>
              <Show when={beat >= 2}><p className="pt-1 text-sm text-foreground-secondary">{t('apps.demos.quickscan.updateTo')}</p></Show>
              <Show when={beat >= 3}><div className="flex flex-wrap gap-2"><Chip>{t('apps.demos.quickscan.markShipped')}</Chip><Chip>{t('apps.demos.quickscan.markDelivered')}</Chip></div></Show>
            </div>
          )}

          {step === 'ship' && (
            <div className="space-y-3">
              <Row title={`${t('apps.words.order')} #1043`} right={<Status tone={beat >= 4 ? 'ok' : 'warn'} label={beat >= 4 ? t('apps.words.shipped') : t('apps.demos.quickscan.processing')} />} />
              <Show when={beat >= 1}><Cell label={t('apps.demos.quickscan.tracking')}><Typed text="track.example/1349221100" run={beat >= 1} /></Cell></Show>
              <Show when={beat >= 3}><Press label={t('apps.demos.quickscan.confirmShipped')} done={beat >= 4} doneLabel={t('apps.demos.quickscan.marked', { id: '#1043' })} /></Show>
            </div>
          )}

          {step === 'product' && (
            <div className="space-y-2">
              <Row lead={<Tile kind="lamp" />} title={item('lamp')} sub="NS-LP-02" right={<Chip tone="ok">{t('apps.words.inStock')}</Chip>} />
              <div className="grid grid-cols-2 gap-2">
                <Show when={beat >= 1}><Cell label={t('apps.demos.quickscan.stock')}>17</Cell></Show>
                <Show when={beat >= 2}><Cell label={t('apps.demos.quickscan.price')} hint={t('apps.demos.quickscan.gst', { rate: 18 })}>{rs(3199)}</Cell></Show>
              </div>
              <Show when={beat >= 3}><Cell label={t('apps.demos.quickscan.shelf')}>A-02-3-B</Cell></Show>
              <Show when={beat >= 4}><Cell label={t('apps.demos.quickscan.gtin')}>8901234567890</Cell></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
