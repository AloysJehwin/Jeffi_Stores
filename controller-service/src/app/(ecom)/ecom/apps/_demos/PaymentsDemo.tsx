'use client'

import { useTranslations } from 'next-intl'
import { motion, AnimatePresence } from 'motion/react'
import clsx from 'clsx'
import { CreditCard, CheckCircle2, Split, Landmark, Check } from 'lucide-react'
import { useSampleDate, Tag, rs, type DemoStep } from './kit'
import { CARD, Film, Mini, Num, Press, Rise, SplitBar, useFilm } from './motion-b'

export default function PaymentsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const month = sampleDate(10, 7, { month: 'short' })
  const STEPS: DemoStep[] = [
    { id: 'checkout', label: t('apps.demos.payments.stepCheckout'), icon: CreditCard },
    { id: 'captured', label: t('apps.demos.payments.captured'), icon: CheckCircle2 },
    { id: 'split', label: t('apps.demos.payments.stepSplit'), icon: Split },
    { id: 'settled', label: t('apps.demos.payments.stepSettled'), icon: Landmark },
  ]
  const film = useFilm(STEPS, [4, 3, 3, 3])
  const b = film.beat
  const state = b >= 4 ? 'paid' : b >= 2 ? 'pending' : 'idle'
  const methods = ['UPI', t('apps.words.card'), t('apps.demos.payments.netbanking'), t('apps.demos.payments.cashOnDelivery')]
  const settlements = [
    { id: 'setl_01', from: '7', to: '9', amount: 18240, tone: 'ok' as const, tag: t('apps.words.paid') },
    { id: 'setl_02', from: '10', to: '12', amount: 9310, tone: 'warn' as const, tag: 'T+2' },
  ]
  return (
    <Film film={film} caption={film.step === 'checkout' ? 'novastore.jeffistores.in' : t('apps.demos.payments.caption')}>
      {film.step === 'checkout' && (
        <div className="grid h-full place-items-center">
          <div className="w-full max-w-sm space-y-3 rounded-[2rem] org-sand p-4 sm:p-6">
            <p className="font-display text-xl font-black">{t('apps.demos.payments.pay', { amount: rs(2499) })}</p>
            <div className="grid grid-cols-2 gap-2">
              {methods.map((m, i) => (
                <span key={m} className={clsx('rounded-full px-3 py-2 text-center text-sm transition-colors duration-500', i === 0 && b >= 1 ? 'org-burgundy-bg' : 'bg-surface-elevated')}>{m}</span>
              ))}
            </div>
            <div className="flex h-28 items-center">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={state} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }} className="w-full min-w-0">
                  {state === 'idle' && <Press pressed={b >= 1} done={false} label={t('apps.demos.payments.payWithUpi')} doneLabel={t('apps.words.paid')} onClick={film.finish} />}
                  {state === 'pending' && (
                    <div className={clsx(CARD, 'flex items-center gap-3')}>
                      <span aria-hidden className="ecom-live-dot shrink-0" />
                      <span className="min-w-0 flex-1 text-sm">{t('apps.demos.payments.waiting')}</span>
                      <Tag tone="warn">{t('apps.words.pending')}</Tag>
                    </div>
                  )}
                  {state === 'paid' && (
                    <div className={clsx(CARD, 'flex items-center gap-3')}>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full org-sage org-sage-text"><Check aria-hidden className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{t('apps.demos.payments.received')}</span>
                        <span className="block truncate text-xs text-foreground-muted">pay_Nx82… · #1043</span>
                      </span>
                      <Tag tone="ok">{t('apps.words.paid')}</Tag>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      )}

      {film.step === 'captured' && (
        <>
          <Rise show={b >= 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">#1043 · UPI</p>
              <p className="truncate text-xs text-foreground-muted">{t('apps.demos.payments.payment')} pay_Nx82…</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-bold tabular-nums">{rs(2499)}</p>
              <Tag tone={b >= 2 ? 'ok' : 'warn'}>{b >= 2 ? t('apps.demos.payments.captured') : t('apps.words.pending')}</Tag>
            </div>
          </Rise>
          <Rise show={b >= 3} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">#1042 · COD</p>
              <p className="truncate text-xs text-foreground-muted">{t('apps.demos.payments.cashOnDelivery')}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-bold tabular-nums">{rs(1198)}</p>
              <Tag tone="warn">{t('apps.demos.payments.onDelivery')}</Tag>
            </div>
          </Rise>
        </>
      )}

      {film.step === 'split' && (
        <>
          <Mini label={t('apps.demos.payments.gross')} value={<Num on={b >= 1} value={2499} />} />
          <SplitBar on={b >= 2} parts={[{ pct: 92, tone: 'burgundy' }, { pct: 8, tone: 'gold' }]} />
          <div className="grid grid-cols-2 gap-2">
            <Rise show={b >= 2}><Mini label={t('apps.demos.payments.yourShare')} value={<Num on={b >= 2} value={2450} />} accent /></Rise>
            <Rise show={b >= 3}><Mini label={t('apps.demos.payments.gatewayFee')} value={<Num on={b >= 3} value={49} />} /></Rise>
          </div>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.payments.splitNote')}</p>
        </>
      )}

      {film.step === 'settled' && settlements.map((s, i) => (
        <Rise key={s.id} show={b >= i + 1} y={20} className={CARD}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-foreground-muted">{t('apps.demos.payments.settlement')} {s.id}</p>
              <p className="font-display text-2xl font-black"><Num on={b >= i + 1} value={s.amount} /></p>
            </div>
            <Tag tone={s.tone}>{s.tag}</Tag>
          </div>
          <p className="mt-1 text-xs text-foreground-secondary">{t('apps.words.dayRange', { from: s.from, to: s.to, month })} · {t('apps.demos.payments.to')}: Teak Bank ••4421</p>
        </Rise>
      ))}
    </Film>
  )
}
