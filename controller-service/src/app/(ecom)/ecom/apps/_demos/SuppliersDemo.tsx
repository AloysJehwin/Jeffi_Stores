'use client'

import { useTranslations } from 'next-intl'
import { Truck, ClipboardList, PackageCheck, Boxes } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Cell, Chip, Figure, Film, Head, Press, Row, Show, Status, Tick, Tile, Typed, useSample } from './motion-a'

const LINES = [
  { item: 'mugSet', qty: 24, cost: 310 },
  { item: 'plate', qty: 12, cost: 220 },
] as const

export default function SuppliersDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'add', label: t('apps.demos.suppliers.stepAdd'), icon: Truck },
    { id: 'po', label: t('apps.demos.suppliers.stepPo'), icon: ClipboardList },
    { id: 'grn', label: t('apps.demos.suppliers.stepGrn'), icon: PackageCheck },
    { id: 'stock', label: t('apps.demos.suppliers.stepStock'), icon: Boxes },
  ]
  const total = LINES.reduce((sum, l) => sum + l.qty * l.cost, 0)
  const moves = [
    { when: t('apps.words.justNow'), what: `+24 ${item('mugSet')}`, ref: 'GRN-0022' },
    { when: t('apps.words.justNow'), what: `+12 ${item('plate')}`, ref: 'GRN-0022' },
    { when: t('apps.words.daysAgo', { count: 3 }), what: `−5 ${item('mugSet')}`, ref: t('apps.words.orderRef', { id: '#1042' }) },
  ]
  return (
    <Film steps={STEPS} beats={[5, 5, 5, 4]} caption={t('apps.demos.suppliers.caption')}>
      {(step, beat) => (
        <>
          {step === 'add' && (
            <div className="mx-auto max-w-md">
              <div className="mb-3 flex items-center gap-3 rounded-3xl org-rose p-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl org-burgundy-bg font-display text-sm font-black">K&amp;C</span>
                <div className="min-w-0">
                  <p className="text-[11px] text-foreground-muted">{t('apps.demos.suppliers.supplier')}</p>
                  <p className="break-words font-display text-lg font-black leading-tight text-foreground"><Typed text="Kiln & Co. Ceramics" run={beat >= 1} ms={40} /></p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Show when={beat >= 2} className="col-span-2"><Cell label="GSTIN"><Typed text="33AABCK1234F1Z5" run={beat >= 2} /></Cell></Show>
                <Show when={beat >= 3}><Cell label={t('apps.demos.suppliers.paymentTerms')}>{t('apps.words.net30')}</Cell></Show>
                <Show when={beat >= 4}><Cell label={t('apps.demos.suppliers.leadTime')}>{t('apps.words.days', { count: 7 })}</Cell></Show>
                <Show when={beat >= 5} className="col-span-2"><Cell label={t('apps.words.contact')}>orders@kilnco.in</Cell></Show>
              </div>
            </div>
          )}

          {step === 'po' && (
            <>
              <Head title="PO-0031 · Kiln & Co." right={<Status tone={beat >= 5 ? 'warn' : 'neutral'} label={beat >= 5 ? t('apps.words.sent') : t('apps.demos.quotations.draft')} />} />
              <div className="space-y-2">
                {LINES.map((l, i) => (
                  <Show key={l.item} when={beat > i} x={28} y={0}>
                    <Row lead={<Tile kind={l.item} />} title={item(l.item)} sub={`${l.qty} × ${rs(l.cost)}`} right={<b className="text-sm tabular-nums text-foreground">{rs(l.qty * l.cost)}</b>} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 3} className="mt-3 flex items-baseline justify-between gap-3 rounded-2xl org-sand px-4 py-3">
                <span className="min-w-0 truncate text-sm font-semibold text-foreground-secondary">{t('apps.words.total')}</span>
                <CountUp value={beat >= 3 ? total : 0} format="inr" className="shrink-0 font-display text-2xl font-black ecom-accent-text" />
              </Show>
            </>
          )}

          {step === 'grn' && (
            <>
              <Show when={beat >= 1} x={-60} y={0} className="mb-3 flex items-start gap-3 rounded-3xl org-sand p-3">
                <Tile kind="parcel" />
                <div className="min-w-0">
                  <p className="font-display text-lg font-black leading-tight text-foreground">{t('apps.demos.suppliers.arrived')}</p>
                  <p className="mt-0.5 text-xs text-foreground-secondary">{t('apps.demos.suppliers.arrivedCopy', { po: 'PO-0031' })}</p>
                </div>
              </Show>
              <div className="space-y-2">
                {LINES.map((l, i) => {
                  const counted = beat >= 2 + i
                  return (
                    <Row
                      key={l.item}
                      lead={<Tick on={counted} />}
                      title={item(l.item)}
                      right={<span className="text-sm tabular-nums text-foreground-muted"><CountUp value={counted ? l.qty : 0} duration={0.5} className="font-bold text-foreground" /> / {l.qty}</span>}
                    />
                  )
                })}
              </div>
              <div className="mt-4 flex flex-col items-center gap-2">
                <Press icon={PackageCheck} label={t('apps.demos.suppliers.postReceipt')} done={beat >= 4} doneLabel={t('apps.demos.suppliers.posted', { id: 'GRN-0022' })} />
                <Show when={beat >= 5}><Chip tone="ok">{t('apps.demos.suppliers.unitsReceived', { count: 36 })}</Chip></Show>
              </div>
            </>
          )}

          {step === 'stock' && (
            <>
              <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3">
                <Figure label={item('mugSet')} value={beat >= 1 ? 27 : 3} accent />
                <Figure label={item('plate')} value={beat >= 1 ? 12 : 0} />
              </div>
              <Head title={t('apps.demos.suppliers.movement')} />
              <div className="space-y-2">
                {moves.map((m, i) => (
                  <Show key={m.what} when={beat >= 2 + i}>
                    <Row title={m.what} sub={`${m.when} · ${t('apps.demos.suppliers.ref')} ${m.ref}`} />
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
