'use client'

import { useTranslations } from 'next-intl'
import { ShoppingBag, Tag as TagIcon, Printer, ScanLine } from 'lucide-react'
import { type DemoStep } from './kit'
import { Alarm, Barcode, Chip, Film, Laser, Press, Printout, Row, Show, Stamp, Tile } from './motion-a'

const AWB = '1349 2211 0087'

export default function LabelsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.words.order'), icon: ShoppingBag },
    { id: 'label', label: t('apps.demos.labels.stepLabel'), icon: TagIcon },
    { id: 'print', label: t('apps.words.print'), icon: Printer },
    { id: 'scan', label: t('apps.demos.labels.stepScan'), icon: ScanLine },
  ]
  const courier = t('apps.demos.motionA.courier')
  const to = t('apps.demos.labels.to', { address: 'Ananya Iyer · Chennai 600001' })
  const from = t('apps.demos.labels.from', { address: 'Nova Shop · Chennai 600017' })
  const label = [
    <p key="courier" className="font-sans text-sm font-bold">{courier} · AWB</p>,
    <hr key="a" className="border-foreground" />,
    <Barcode key="code" className="h-14" />,
    <p key="awb" className="text-center text-sm font-bold">{AWB}</p>,
    <hr key="b" className="border-foreground" />,
    <p key="to" className="font-sans text-xs font-semibold">{to}</p>,
    <p key="from" className="font-sans text-xs text-foreground-secondary">{from}</p>,
    <p key="sort" className="text-right text-lg font-black">MAA / 01</p>,
  ]
  return (
    <Film steps={STEPS} beats={[3, 5, label.length, 4]} caption={t('apps.demos.labels.caption')}>
      {(step, beat) => (
        <>
          {step === 'order' && (
            <div className="mx-auto max-w-sm space-y-3">
              <Show when={beat >= 1}>
                <Row lead={<Tile kind="parcel" />} title={`${t('apps.words.order')} #1043`} sub={`${t('apps.demos.labels.courier')}: ${courier}`} />
              </Show>
              <Show when={beat >= 2}><Row title={AWB} sub="AWB" /></Show>
              <Show when={beat >= 3}>
                <Alarm on={beat >= 3} className="flex items-center justify-between gap-3 bg-surface-elevated px-4 py-3">
                  <span className="min-w-0 truncate text-sm font-semibold text-foreground">{t('apps.demos.labels.label')}</span>
                  <Chip tone="rose">{t('apps.demos.labels.notPrinted')}</Chip>
                </Alarm>
              </Show>
            </div>
          )}

          {step === 'label' && (
            <div className="mx-auto max-w-xs text-center">
              <h3 className="font-display text-xl font-black text-foreground">{t('apps.demos.labels.shippingTitle')}</h3>
              <p className="mt-1 text-xs text-foreground-secondary">{t('apps.demos.labels.shippingCopy')}</p>
              <div className="mt-3 space-y-2 rounded-2xl border-2 border-dashed border-border-secondary p-3 text-left text-xs">
                <Show when={beat >= 1} y={6}><p className="font-bold text-foreground">{courier}</p></Show>
                <Show when={beat >= 2} x={-30} y={0}><Barcode className="h-12" /><p className="mt-1 text-center font-mono text-foreground">{AWB}</p></Show>
                <Show when={beat >= 3} y={6}><p className="text-foreground">{to}</p><p className="text-foreground-muted">{from}</p></Show>
              </div>
              <div className="mt-3 flex flex-col items-center gap-2">
                <Press icon={TagIcon} label={t('apps.demos.labels.stepLabel')} done={beat >= 4} doneLabel={t('apps.words.labelReady')} />
                <Show when={beat >= 5}><Chip tone="ok">LB-1043.pdf</Chip></Show>
              </div>
            </div>
          )}

          {step === 'print' && <Printout lines={label} shown={beat} />}

          {step === 'scan' && (
            <div className="flex h-full flex-col items-center justify-center">
              <div className="relative w-full max-w-72 space-y-2 rounded-2xl bg-surface-elevated p-4 shadow-lg">
                <p className="text-sm font-bold text-foreground">{courier}</p>
                <div className="relative py-2">
                  <Laser on={beat < 2} />
                  <Barcode className="h-16" />
                </div>
                <p className="text-center font-mono text-sm text-foreground">{AWB}</p>
                <p className="text-xs text-foreground-secondary">{to}</p>
                <Stamp when={beat >= 2} className="absolute -top-3 right-0">
                  <span className="grid h-14 w-14 place-items-center rounded-full org-burgundy-bg"><ScanLine className="h-7 w-7" /></span>
                </Stamp>
              </div>
              <Show when={beat >= 3} className="mt-4"><Chip tone="ok">{t('apps.demos.labels.scanned', { time: '15:40' })}</Chip></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
