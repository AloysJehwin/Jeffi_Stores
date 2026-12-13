'use client'

import { useTranslations } from 'next-intl'
import { Warehouse, PackagePlus, Route, ShoppingBag } from 'lucide-react'
import { type DemoStep } from './kit'
import { Chip, Film, Head, Press, Row, Show, Status, Tick, Tile, useSample } from './motion-a'

export default function WarehousesDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'add', label: t('apps.demos.warehouses.stepAdd'), icon: Warehouse },
    { id: 'assign', label: t('apps.demos.warehouses.stepAssign'), icon: PackagePlus },
    { id: 'route', label: t('apps.demos.warehouses.stepRoute'), icon: Route },
    { id: 'orders', label: t('apps.demos.warehouses.stepOrders'), icon: ShoppingBag },
  ]
  const stock = [
    { item: 'headphones', chn: 30, blr: 12 },
    { item: 'lamp', chn: 8, blr: 0 },
    { item: 'mugSet', chn: 0, blr: 24 },
  ] as const
  const rules = [t('apps.demos.warehouses.ruleStock'), t('apps.demos.warehouses.rulePincode'), t('apps.demos.warehouses.ruleDefault')]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.warehouses.caption')}>
      {(step, beat) => (
        <>
          {step === 'add' && (
            <>
              <Head title={t('apps.demos.warehouses.title')} />
              <div className="space-y-2">
                <Row title="Nova Chennai" sub={`CHN · Chennai 600017 · ${t('apps.demos.warehouses.counts', { products: 42, bins: 18 })}`} right={<Chip tone="ok">{t('apps.demos.warehouses.default')}</Chip>} />
                <Show when={beat >= 2} y={-14}><Row title="Nova Bengaluru" sub={`BLR · Bengaluru 560001 · ${t('apps.demos.warehouses.counts', { products: 0, bins: 0 })}`} right={<Status tone={beat >= 3 ? 'ok' : 'warn'} label={beat >= 3 ? t('apps.demos.warehouses.synced') : t('apps.demos.warehouses.pending')} />} /></Show>
              </div>
              <Show when={beat >= 1} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.warehouses.cutoff')}</p></Show>
              <Show when={beat >= 4} className="mt-3"><Chip>{t('apps.demos.warehouses.workingDays')}</Chip></Show>
            </>
          )}

          {step === 'assign' && (
            <>
              <Head title={t('apps.demos.warehouses.stockTitle')} />
              <div className="mb-1 grid grid-cols-[1fr_3.5rem_3.5rem] gap-2 px-3 text-[11px] font-semibold text-foreground-muted"><span>{t('apps.words.product')}</span><span className="text-right">CHN</span><span className="text-right">BLR</span></div>
              <div className="space-y-2">
                {stock.map((r, i) => (
                  <Show key={r.item} when={beat > i} x={-16} y={0}>
                    <div className="grid grid-cols-[1fr_3.5rem_3.5rem] items-center gap-2 rounded-2xl bg-surface-elevated px-3 py-2 text-sm">
                      <span className="min-w-0 truncate font-semibold text-foreground">{item(r.item)}</span>
                      <b className="text-right tabular-nums">{r.chn || '—'}</b>
                      <b className="text-right tabular-nums">{r.blr || '—'}</b>
                    </div>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="ok">{t('apps.demos.warehouses.unrouted', { count: 0 })}</Chip></Show>
            </>
          )}

          {step === 'route' && (
            <>
              <Head title={t('apps.demos.warehouses.routingTitle')} />
              <Show when={beat >= 1}><Row title={t('apps.demos.warehouses.autoAssign')} right={<Tick on={beat >= 2} />} /></Show>
              <Show when={beat >= 2} className="mt-2"><Row title={t('apps.demos.warehouses.majority')} sub={t('apps.demos.warehouses.majorityHint')} /></Show>
              <div className="mt-3 space-y-1.5">
                {rules.map((r, i) => (
                  <Show key={r} when={beat >= 3} delay={i * 0.12} x={-12} y={0}><span className="flex items-center gap-2 text-sm"><b className="grid h-6 w-6 place-items-center rounded-full org-sand text-xs">{i + 1}</b>{r}</span></Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="ok">{t('apps.demos.warehouses.fallback')}</Chip></Show>
            </>
          )}

          {step === 'orders' && (
            <>
              <Row lead={<Tile kind="parcel" />} title={`${t('apps.words.order')} #1044`} sub={t('apps.demos.warehouses.items', { count: 3, total: 3 })} right={<Status tone={beat >= 2 ? 'ok' : 'bad'} label={beat >= 2 ? t('apps.demos.warehouses.assigned', { code: 'CHN' }) : t('apps.demos.warehouses.unassigned')} />} />
              <Show when={beat >= 1} className="mt-3"><Chip tone="warn">{t('apps.demos.warehouses.suggested', { code: 'CHN' })}</Chip></Show>
              <Show when={beat >= 3} className="mt-3"><Row lead={<Tile kind="parcel" />} title={`${t('apps.words.order')} #1045`} sub={t('apps.demos.warehouses.differs', { code: 'BLR' })} right={<Press label={t('apps.demos.warehouses.useSuggested')} done={beat >= 4} doneLabel={t('apps.demos.warehouses.assigned', { code: 'BLR' })} />} /></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
