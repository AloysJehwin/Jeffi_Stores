'use client'

import { useTranslations } from 'next-intl'
import { AlertTriangle, ClipboardList, Truck, PackageCheck } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Alarm, Bar, Chip, Film, Head, Press, Row, Show, Status, Tile, useSample, type Tone } from './motion-a'

export default function PurchaseOrdersDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'reorder', label: t('apps.demos.purchaseOrders.stepReorder'), icon: AlertTriangle },
    { id: 'raise', label: t('apps.demos.purchaseOrders.stepRaise'), icon: ClipboardList },
    { id: 'track', label: t('apps.demos.purchaseOrders.stepTrack'), icon: Truck },
    { id: 'receive', label: t('apps.demos.purchaseOrders.stepReceive'), icon: PackageCheck },
  ]
  const mug = item('mugSet')
  const orders: { id: string; supplier: string; tone: Tone; status: string; sub: string }[] = [
    { id: 'PO-0031', supplier: 'Kiln & Co.', tone: 'warn', status: t('apps.demos.purchaseOrders.sent'), sub: t('apps.demos.purchaseOrders.daysLate', { count: 2 }) },
    { id: 'PO-0030', supplier: 'Loomwell', tone: 'blush', status: t('apps.demos.purchaseOrders.partial'), sub: t('apps.demos.purchaseOrders.pctReceived', { pct: 60 }) },
    { id: 'PO-0029', supplier: 'Halo Audio', tone: 'ok', status: t('apps.demos.purchaseOrders.received'), sub: rs(48200) },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.purchaseOrders.caption')}>
      {(step, beat) => (
        <>
          {step === 'reorder' && (
            <>
              <Head title={t('apps.demos.purchaseOrders.reorderTitle')} />
              <Alarm on={beat >= 2} className="bg-surface-elevated p-3">
                <div className="flex items-start gap-3">
                  <Tile kind="mugSet" />
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{mug}</p>
                    <p className="text-sm text-foreground-secondary">{t('apps.demos.purchaseOrders.cover', { onHand: 3, onOrder: 0, days: 6, lead: 10 })}</p>
                  </div>
                </div>
              </Alarm>
              <Show when={beat >= 3} className="mt-3"><Chip tone="warn">{t('apps.demos.purchaseOrders.supplierLead', { supplier: 'Kiln & Co.', days: 10 })}</Chip></Show>
              <Show when={beat >= 4} className="mt-3"><Press icon={ClipboardList} label={t('apps.demos.purchaseOrders.draftPo')} /></Show>
            </>
          )}

          {step === 'raise' && (
            <>
              <Head title={t('apps.demos.purchaseOrders.newTitle', { id: 'PO-0031' })} right={<Chip tone={beat >= 4 ? 'ok' : 'neutral'}>{beat >= 4 ? t('apps.demos.purchaseOrders.sent') : t('apps.demos.purchaseOrders.draft')}</Chip>} />
              <div className="space-y-2">
                <Show when={beat >= 1}><Row title={t('apps.demos.purchaseOrders.supplier')} sub="Kiln & Co." /></Show>
                <Show when={beat >= 2}><Row title={t('apps.demos.purchaseOrders.expected')} sub={t('apps.demos.purchaseOrders.expectedDate')} /></Show>
                <Show when={beat >= 3}><Row lead={<Tile kind="mugSet" />} title={`24 × ${mug}`} sub={t('apps.demos.purchaseOrders.line')} right={<b className="text-sm tabular-nums text-foreground">{rs(7440)}</b>} /></Show>
              </div>
              <Show when={beat >= 4} className="mt-3"><Press done label={t('apps.demos.purchaseOrders.send')} doneLabel={t('apps.demos.purchaseOrders.poSent')} /></Show>
            </>
          )}

          {step === 'track' && (
            <>
              <Head title={t('apps.demos.purchaseOrders.openTitle')} />
              <div className="space-y-2">
                {orders.map((o, i) => (
                  <Show key={o.id} when={beat > i} x={16} y={0}>
                    <Row title={`${o.id} · ${o.supplier}`} sub={o.sub} right={<Status tone={o.tone} label={o.status} />} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="blush">{t('apps.demos.purchaseOrders.overdue', { count: 1 })}</Chip></Show>
            </>
          )}

          {step === 'receive' && (
            <>
              <Head title={t('apps.demos.purchaseOrders.receiveTitle', { id: 'PO-0031' })} />
              <Row lead={<Tile kind="mugSet" />} title={mug} sub={t('apps.demos.purchaseOrders.ordered', { count: 24 })} right={<span className="text-sm tabular-nums text-foreground"><CountUp value={beat >= 2 ? 24 : 0} /> / 24</span>} />
              <Bar pct={beat >= 2 ? 100 : 0} className="my-3" />
              <Show when={beat >= 3}><Row title={t('apps.demos.purchaseOrders.grn', { id: 'GRN-0022' })} sub={t('apps.demos.purchaseOrders.stockUp', { count: 24 })} right={<Chip tone="ok">{t('apps.demos.purchaseOrders.received')}</Chip>} /></Show>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.purchaseOrders.onHand', { count: 27 })}</p></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
