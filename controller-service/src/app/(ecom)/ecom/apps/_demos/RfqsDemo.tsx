'use client'

import { useTranslations } from 'next-intl'
import { Inbox, MessagesSquare, Handshake, ShoppingBag, ArrowDown } from 'lucide-react'
import clsx from 'clsx'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Cell, Chip, Film, Press, Row, Show, Tile, useSample } from './motion-a'

const QTY = 80
const AGREED = 2700

function Dots({ mine }: { mine: boolean }) {
  return (
    <div aria-hidden className={clsx('flex w-14 justify-center gap-1 rounded-2xl py-3', mine ? 'ml-auto org-rose' : 'org-sand')}>
      {[0, 1, 2].map(i => <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: 'var(--org-burgundy)', animationDelay: `${i * 160}ms` }} />)}
    </div>
  )
}

export default function RfqsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'receive', label: t('apps.demos.rfqs.stepReceive'), icon: Inbox },
    { id: 'negotiate', label: t('apps.demos.rfqs.stepNegotiate'), icon: MessagesSquare },
    { id: 'offer', label: t('apps.demos.rfqs.stepOffer'), icon: Handshake },
    { id: 'convert', label: t('apps.words.convert'), icon: ShoppingBag },
  ]
  const thread = [
    { mine: false, at: 1, text: t('apps.demos.rfqs.ask', { count: QTY, price: rs(2600) }) },
    { mine: true, at: 3, text: t('apps.demos.rfqs.reply', { price: rs(2750) }) },
    { mine: false, at: 5, text: t('apps.demos.rfqs.counter', { price: rs(AGREED) }) },
  ]
  const total = AGREED * QTY
  return (
    <Film steps={STEPS} beats={[4, 6, 4, 4]} caption={t('apps.demos.rfqs.caption')}>
      {(step, beat) => (
        <>
          {step === 'receive' && (
            <div className="mx-auto max-w-sm">
              <Show when={beat >= 1} y={-30} className="flex items-center gap-3 rounded-2xl org-burgundy-bg px-4 py-3">
                <Inbox className="h-5 w-5 shrink-0" />
                <span className="min-w-0 break-words text-sm font-semibold">{t('apps.demos.rfqs.newRequest')}</span>
              </Show>
              <Show when={beat >= 2} y={20} className="mt-3 rounded-3xl org-sand p-4">
                <div className="flex items-center gap-3">
                  <Tile kind="lamp" />
                  <div className="min-w-0">
                    <p className="font-display text-lg font-black leading-tight text-foreground">RFQ-012</p>
                    <p className="text-xs text-foreground-muted">Blue Door Studio</p>
                  </div>
                </div>
                <Show when={beat >= 3} className="mt-3 grid grid-cols-2 gap-2">
                  <div className="col-span-2"><Cell label={t('apps.words.item')}>{item('lamp')}</Cell></div>
                  <Cell label={t('apps.words.qty')}>{QTY}</Cell>
                  <Cell label={t('apps.demos.rfqs.target')}>{rs(2600)}</Cell>
                </Show>
              </Show>
              <Show when={beat >= 4} className="mt-3 text-center"><Chip tone="warn">{t('apps.words.new')}</Chip></Show>
            </div>
          )}

          {step === 'negotiate' && (
            <div className="mx-auto max-w-md space-y-3 text-sm">
              {thread.map((m, i) => {
                if (beat === m.at - 1 && i > 0) return <Dots key={m.at} mine={m.mine} />
                return (
                  <Show key={m.at} when={beat >= m.at} x={m.mine ? 24 : -24} y={0}>
                    <div className={clsx('rounded-2xl px-4 py-3 text-foreground', m.mine ? 'ml-8 rounded-br-md org-rose' : 'mr-8 rounded-bl-md org-sand')}>
                      <p className="text-[11px] text-foreground-muted">{m.mine ? t('apps.words.you') : 'Blue Door Studio'}</p>
                      {m.text}
                    </div>
                  </Show>
                )
              })}
            </div>
          )}

          {step === 'offer' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h3 className="max-w-full break-words font-display text-2xl font-black text-foreground">{t('apps.demos.rfqs.offerTitle', { price: rs(AGREED), qty: QTY })}</h3>
              <CountUp value={beat >= 1 ? total : 0} format="inr" className="mt-3 font-display text-4xl font-black ecom-accent-text" />
              <p className="mt-3 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.rfqs.offerCopy')}</p>
              <div className="mt-4 max-w-full"><Press icon={Handshake} label={t('apps.demos.rfqs.sendFinal')} done={beat >= 3} doneLabel={t('apps.words.accepted')} /></div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="ok">{`${rs(total)} · ${t('apps.words.net30')}`}</Chip></Show>
            </div>
          )}

          {step === 'convert' && (
            <div className="flex h-full flex-col justify-center">
              <div className="mx-auto w-full max-w-sm">
                <Row title="RFQ-012 · Blue Door Studio" sub={`${QTY} × ${rs(AGREED)}`} right={<Chip tone="ok">{t('apps.words.accepted')}</Chip>} />
                <Show when={beat >= 1} y={-10} className="my-2 flex justify-center"><ArrowDown aria-hidden className="h-6 w-6 org-gold-text" /></Show>
                <Show when={beat >= 2} y={-20} className="rounded-[1.125rem] border-2 border-border-secondary">
                  <Row lead={<Tile kind="lamp" />} title={t('apps.words.orderRef', { id: '#1061' })} sub="Blue Door Studio" right={<b className="text-sm tabular-nums text-foreground">{rs(total)}</b>} />
                </Show>
                <Show when={beat >= 3} className="mt-3 text-center"><Chip tone="rose">{t('apps.demos.rfqs.convertedFrom', { id: 'RFQ-012' })}</Chip></Show>
              </div>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
