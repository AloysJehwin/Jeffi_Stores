'use client'

import { useTranslations } from 'next-intl'
import { CalendarClock, ReceiptText, AlertTriangle, PauseCircle } from 'lucide-react'
import { rs, useSampleDate, type DemoStep } from './kit'
import { Alarm, Chip, Figure, Film, Head, Press, Row, Show, Status, Tile, useSample, type Tone } from './motion-a'

export default function SubscriptionsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'due', label: t('apps.demos.subscriptions.stepDue'), icon: CalendarClock },
    { id: 'billed', label: t('apps.demos.subscriptions.stepBilled'), icon: ReceiptText },
    { id: 'failed', label: t('apps.demos.subscriptions.stepFailed'), icon: AlertTriangle },
    { id: 'manage', label: t('apps.demos.subscriptions.stepManage'), icon: PauseCircle },
  ]
  const subs: { who: string; plan: string; amount: number; tone: Tone; status: string }[] = [
    { who: 'Ananya Iyer', plan: t('apps.demos.subscriptions.monthly'), amount: 899, tone: 'ok', status: t('apps.demos.subscriptions.dueIn', { count: 2 }) },
    { who: 'Rahul Menon', plan: t('apps.demos.subscriptions.weekly'), amount: 249, tone: 'ok', status: t('apps.demos.subscriptions.dueIn', { count: 4 }) },
    { who: 'Priya Sharma', plan: t('apps.demos.subscriptions.quarterly'), amount: 2400, tone: 'ok', status: t('apps.demos.subscriptions.dueIn', { count: 6 }) },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.subscriptions.caption')}>
      {(step, beat) => (
        <>
          {step === 'due' && (
            <>
              <div className="mb-3 grid grid-cols-3 gap-2">
                <Figure label={t('apps.demos.subscriptions.active')} value={beat >= 1 ? 38 : 0} accent />
                <Figure label={t('apps.demos.subscriptions.mrr')} value={beat >= 1 ? 31800 : 0} format="inr" />
                <Figure label={t('apps.demos.subscriptions.renewals')} value={beat >= 1 ? 3 : 0} />
              </div>
              <div className="space-y-2">
                {subs.map((s, i) => (
                  <Show key={s.who} when={beat > i + 1} x={-14} y={0}><Row title={s.who} sub={`${s.plan} · ${rs(s.amount)}`} right={<Chip tone={s.tone}>{s.status}</Chip>} /></Show>
                ))}
              </div>
            </>
          )}

          {step === 'billed' && (
            <>
              <Head title={t('apps.demos.subscriptions.cycleTitle', { current: 3, total: 12 })} />
              <Row lead={<Tile kind="tray" />} title={item('tray')} sub={`Ananya Iyer · ${t('apps.demos.subscriptions.monthly')} · ${rs(899)}`} right={<Status tone={beat >= 2 ? 'ok' : 'warn'} label={beat >= 2 ? t('apps.words.paid') : t('apps.demos.subscriptions.charging')} />} />
              <Show when={beat >= 3} className="mt-3"><Row title={`${t('apps.words.order')} #1046`} sub={t('apps.demos.subscriptions.orderMade')} right={<Chip tone="ok">{t('apps.demos.subscriptions.cycleDone', { current: 3, total: 12 })}</Chip>} /></Show>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.subscriptions.nextCharge', { date: sampleDate(1, 5) })}</p></Show>
            </>
          )}

          {step === 'failed' && (
            <>
              <Head title={t('apps.demos.subscriptions.attention')} />
              <Alarm on={beat >= 1} className="bg-surface-elevated p-3">
                <div className="flex items-center justify-between gap-2"><p className="min-w-0 truncate font-semibold">Rahul Menon</p><Status tone={beat >= 3 ? 'neutral' : 'bad'} label={beat >= 3 ? t('apps.demos.subscriptions.retrying') : t('apps.demos.subscriptions.failedPayment')} /></div>
                <p className="mt-1 text-sm text-foreground-secondary">{t('apps.demos.subscriptions.failedNote', { amount: rs(249) })}</p>
              </Alarm>
              <Show when={beat >= 2} className="mt-3"><Press label={t('apps.demos.subscriptions.retry')} done={beat >= 3} doneLabel={t('apps.demos.subscriptions.retryQueued')} /></Show>
              <Show when={beat >= 4} className="mt-3"><Chip>{t('apps.demos.subscriptions.failedCount', { count: 1 })}</Chip></Show>
            </>
          )}

          {step === 'manage' && (
            <>
              <Row title="Priya Sharma" sub={`${t('apps.demos.subscriptions.quarterly')} · ${rs(2400)}`} right={<Status tone={beat >= 2 ? 'warn' : 'ok'} label={beat >= 2 ? t('apps.demos.subscriptions.paused') : t('apps.demos.subscriptions.active')} />} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Show when={beat >= 1}><Press label={t('apps.demos.subscriptions.pause')} done={beat >= 2} doneLabel={t('apps.demos.subscriptions.paused')} /></Show>
                <Show when={beat >= 3}><Press label={t('apps.demos.subscriptions.cancelAtEnd')} done={beat >= 4} doneLabel={t('apps.demos.subscriptions.endsAtCycle')} /></Show>
              </div>
              <Show when={beat >= 3} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.subscriptions.cancelNowNote')}</p></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
