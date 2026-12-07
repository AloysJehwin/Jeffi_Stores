'use client'

import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { Undo2, ThumbsUp, PackageCheck, Wallet, Warehouse, UserRound } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Art, Cell, Chip, EASE, Film, Press, Row, Show, Status, Tile, useSample } from './motion-a'

const REFUND = 3199

/** The item sliding back: 1 is at the customer, 0 is on the warehouse shelf. */
function Lane({ from, at, warehouse, customer }: { from: number; at: number; warehouse: string; customer: string }) {
  const reduce = useReducedMotion()
  const place = (v: number) => ({ left: `${v * 100}%` })
  return (
    <div className="mb-3 rounded-3xl org-sand px-3 py-3">
      <div aria-hidden className="relative mx-5 h-10">
        <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-border-secondary" />
        <motion.span className="absolute top-0 -ml-5 block h-10 w-10" initial={reduce ? false : place(from)} animate={place(at)} transition={{ duration: reduce ? 0 : 0.8, ease: EASE }}>
          <Art kind="parcel" className="h-full w-full" />
        </motion.span>
      </div>
      <div className="mt-1 flex justify-between gap-3 text-[11px] font-semibold text-foreground-secondary">
        <span className="flex min-w-0 items-center gap-1" title={warehouse}><Warehouse className="h-3.5 w-3.5 shrink-0 org-burgundy-text" /><span className="truncate">{warehouse}</span></span>
        <span className="flex min-w-0 items-center gap-1" title={customer}><UserRound className="h-3.5 w-3.5 shrink-0 org-burgundy-text" /><span className="truncate">{customer}</span></span>
      </div>
    </div>
  )
}

export default function ReturnsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'request', label: t('apps.demos.returns.stepRequest'), icon: Undo2 },
    { id: 'approve', label: t('apps.words.approve'), icon: ThumbsUp },
    { id: 'receive', label: t('apps.demos.returns.stepReceive'), icon: PackageCheck },
    { id: 'refund', label: t('apps.demos.returns.stepRefund'), icon: Wallet },
  ]
  const warehouse = t('apps.demos.returns.warehouse')
  const lane = { warehouse, customer: 'Rahul Menon' }
  const product = item('headphones')
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.returns.caption')}>
      {(step, beat) => (
        <>
          {step === 'request' && (
            <>
              <Lane from={1} at={1} {...lane} />
              <div className="space-y-2">
                <Show when={beat >= 1}><Cell label={t('apps.words.order')}>#1041 · Rahul Menon</Cell></Show>
                <Show when={beat >= 2}><Cell label={t('apps.words.item')}>{product}</Cell></Show>
                <Show when={beat >= 3}><Cell label={t('apps.words.reason')}>{t('apps.demos.returns.wrongColour')}</Cell></Show>
                <Show when={beat >= 4} className="text-center"><Chip tone="warn">{t('apps.words.pendingApproval')}</Chip></Show>
              </div>
            </>
          )}

          {step === 'approve' && (
            <>
              <Lane from={1} at={beat >= 3 ? 0.65 : 1} {...lane} />
              <div className="text-center">
                <h3 className="font-display text-xl font-black text-foreground">{t('apps.demos.returns.approveTitle')}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.returns.approveCopy')}</p>
                <div className="mt-4"><Press icon={ThumbsUp} label={t('apps.words.approve')} done={beat >= 2} doneLabel={t('apps.words.approved')} /></div>
                <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.demos.returns.reverseBooked')}</Chip></Show>
              </div>
            </>
          )}

          {step === 'receive' && (
            <>
              <Lane from={0.65} at={beat >= 1 ? 0 : 0.65} {...lane} />
              <h3 className="font-display text-xl font-black leading-tight text-foreground">{t('apps.demos.returns.receiveTitle')}</h3>
              <p className="mb-3 mt-1 text-sm text-foreground-secondary">{t('apps.demos.returns.receiveCopy')}</p>
              <Row
                lead={<Tile kind="headphones" />}
                title={product}
                sub="NS-HD-01-BLK"
                right={<><CountUp value={beat >= 3 ? 42 : 41} duration={0.5} className="font-display text-xl font-black ecom-accent-text" />{beat >= 3 && <Chip tone="ok">+1</Chip>}</>}
              />
              <div className="mt-3 text-center">
                <Press icon={PackageCheck} label={t('apps.demos.returns.markReceived')} done={beat >= 2} doneLabel={t('apps.demos.returns.restocked')} />
              </div>
            </>
          )}

          {step === 'refund' && (
            <>
              <Lane from={0} at={0} {...lane} />
              <div className="text-center">
                <h3 className="font-display text-xl font-black text-foreground">{t('apps.demos.returns.refundTitle', { amount: rs(REFUND) })}</h3>
                <CountUp value={beat >= 1 ? REFUND : 0} format="inr" className="mt-1 block font-display text-4xl font-black ecom-accent-text" />
                <p className="mx-auto mt-2 max-w-xs text-xs text-foreground-secondary">{t('apps.demos.returns.refundCopy')}</p>
                <div className="mt-3"><Press icon={Wallet} label={t('apps.demos.returns.issueRefund')} done={beat >= 2} doneLabel={t('apps.demos.returns.refunded')} /></div>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Status tone={beat >= 2 ? 'ok' : 'warn'} label={beat >= 2 ? t('apps.demos.returns.refunded') : t('apps.words.pending')} />
                  <Show when={beat >= 3}><Chip tone="ok">{t('apps.demos.returns.ledgerPosted')}</Chip></Show>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </Film>
  )
}
