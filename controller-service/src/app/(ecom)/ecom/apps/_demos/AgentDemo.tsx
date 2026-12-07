'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { MessageSquare, ListTree, Play, CheckCircle2 } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, Press, Rise, TickRow, Typed, useFilm } from './motion-b'

const BUBBLE = 'break-words rounded-2xl px-4 py-3 text-sm'

export default function AgentDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'ask', label: t('apps.demos.agent.stepAsk'), icon: MessageSquare },
    { id: 'plan', label: t('apps.demos.agent.stepPlan'), icon: ListTree },
    { id: 'run', label: t('apps.demos.agent.stepExecute'), icon: Play },
    { id: 'result', label: t('apps.demos.agent.stepResult'), icon: CheckCircle2 },
  ]
  const plan = [t('apps.demos.agent.planFind'), t('apps.demos.agent.planGroup'), t('apps.demos.agent.planDraft'), t('apps.demos.agent.planApprove')]
  const drafts = [['PO-0032 · Kiln & Co.', '24 × Clay mug set'], ['PO-0033 · Loom Works', '12 × Linen throw']]
  const film = useFilm(STEPS, [4, 4, 5, 4])
  const b = film.beat
  // the first three plan lines get done one after another; the last waits for the owner
  const state = (i: number): 'todo' | 'busy' | 'done' => (i === 3 ? (b >= 5 ? 'busy' : 'todo') : b >= i + 3 ? 'done' : b >= i + 2 ? 'busy' : 'todo')
  return (
    <Film film={film} caption={t('apps.demos.agent.caption')}>
      {film.step === 'ask' && (
        <div className="flex max-w-lg flex-col gap-3">
          <Rise show={b >= 1} x={24} y={0} className={clsx(BUBBLE, 'ml-8 org-rose sm:ml-16')}>{t('apps.demos.agent.request')}</Rise>
          {b === 2 && (
            <div aria-hidden className={clsx(BUBBLE, 'flex gap-1.5 self-start bg-surface-elevated')}>
              {[0, 1, 2].map(i => (
                <motion.span key={i} className="h-2 w-2 rounded-full org-burgundy-bg" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ duration: 0.9, delay: i * 0.18, repeat: Infinity }} />
              ))}
            </div>
          )}
          {b >= 3 && <Rise className={clsx(BUBBLE, 'mr-8 bg-surface-elevated sm:mr-16')}><Typed text={t('apps.demos.agent.answer')} on /></Rise>}
          {b >= 4 && <Rise className={clsx(BUBBLE, 'mr-8 bg-surface-elevated sm:mr-16')}><Typed text={t('apps.demos.agent.runCopy')} on /></Rise>}
        </div>
      )}

      {film.step === 'plan' && plan.map((p, i) => (
        <Rise key={p} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3 text-sm')}>
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold org-gold-soft">{i + 1}</span>
          <span className="min-w-0 break-words">{p}</span>
        </Rise>
      ))}

      {film.step === 'run' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 break-words font-display text-lg font-black">{t('apps.demos.agent.runTitle')}</h3>
            <Press pressed={b >= 1} done={b >= 5} label={t('apps.demos.agent.run')} doneLabel={t('apps.demos.agent.drafted', { count: 2 })} onClick={film.finish} />
          </div>
          {plan.map((p, i) => <TickRow key={p} state={state(i)}>{p}</TickRow>)}
        </>
      )}

      {film.step === 'result' && (
        <>
          <Rise show={b >= 1} className={clsx(BUBBLE, 'bg-surface-elevated')}><Typed text={t('apps.demos.agent.summary')} on={b >= 1} /></Rise>
          {drafts.map(([po, items], i) => (
            <Rise key={po} show={b >= i + 2} x={24} y={0} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm org-sand">
              <span className="min-w-0 break-words">
                <b className="block">{po}</b>
                <span className="text-foreground-secondary">{items}</span>
              </span>
              <Chip tone={b >= 4 ? 'ok' : 'warn'}>{b >= 4 ? t('apps.words.approved') : t('apps.demos.agent.awaiting')}</Chip>
            </Rise>
          ))}
          <Press pressed={b >= 3} done={b >= 4} label={t('apps.words.approve')} doneLabel={t('apps.words.approved')} onClick={film.finish} />
        </>
      )}
    </Film>
  )
}
