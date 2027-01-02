'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Inbox, Bot, UserCheck, CircleCheck, Globe, MessageCircle, Mail, StickyNote } from 'lucide-react'
import { type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, Press, Rise, Typed, useFilm } from './motion-b'

export default function SupportDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'inbox', label: t('apps.demos.support.stepInbox'), icon: Inbox },
    { id: 'assistant', label: t('apps.demos.support.stepAssistant'), icon: Bot },
    { id: 'takeover', label: t('apps.demos.support.stepTakeOver'), icon: UserCheck },
    { id: 'close', label: t('apps.demos.support.stepClose'), icon: CircleCheck },
  ]
  const film = useFilm(STEPS, [4, 3, 4, 3])
  const b = film.beat
  const needs = t('apps.demos.support.needsPerson')
  const assistant = t('apps.demos.support.assistant')
  const filters = [needs, assistant, t('apps.demos.support.mine'), t('apps.demos.support.allOpen')]
  const chats = [
    { name: 'Ananya Iyer', icon: Globe, text: t('apps.demos.support.askWhere', { id: '#1043' }), tag: needs, tone: 'warn' as const },
    { name: 'Rahul K', icon: MessageCircle, text: t('apps.demos.support.askBlack'), tag: assistant, tone: 'neutral' as const },
    { name: 'Meera N', icon: Mail, text: t('apps.demos.support.askInvoice'), tag: assistant, tone: 'neutral' as const },
  ]
  const quick = [t('apps.demos.support.quickGreeting'), t('apps.demos.support.quickOrder'), t('apps.demos.support.quickPayment'), t('apps.demos.support.quickClosing')]
  const reply = t('apps.demos.support.replyText', { id: '#1043' })
  return (
    <Film film={film} caption={t('apps.demos.support.caption')}>
      {film.step === 'inbox' && (
        <>
          <Rise show={b >= 1} y={-8} className="flex flex-wrap gap-1.5">
            {filters.map((f, i) => (
              <span key={f} className={clsx('max-w-full truncate rounded-full px-3 py-1 text-xs font-medium', i === 0 ? 'org-accent-bg' : 'bg-surface-elevated text-foreground-secondary')}>{f}</span>
            ))}
          </Rise>
          {chats.map((c, i) => (
            <Rise key={c.name} show={b >= i + 2} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <Avatar name={c.name} tone={i} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-semibold"><c.icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-foreground-muted" />{c.name}</p>
                <p className="truncate text-xs text-foreground-muted">{c.text}</p>
              </div>
              <Chip side tone={c.tone}>{c.tag}</Chip>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'assistant' && (
        <>
          <Rise show={b >= 1} x={-24} y={0} className="max-w-[85%] self-start rounded-2xl rounded-es-sm p-3 text-sm bg-surface-elevated">{t('apps.demos.support.askWhere', { id: '#1043' })}</Rise>
          <Rise show={b >= 2} x={24} y={0} className="max-w-[85%] self-end rounded-2xl rounded-ee-sm p-3 text-sm org-blush">
            <p className="mb-0.5 text-[11px] font-semibold ecom-accent-text">{t('apps.demos.support.assistantAuto')}</p>
            {t('apps.demos.support.assistantAnswer')}
          </Rise>
          <Rise show={b >= 3} y={6}><Chip tone="warn">{t('apps.demos.support.handedOver', { reason: t('apps.demos.support.reason') })}</Chip></Rise>
        </>
      )}

      {film.step === 'takeover' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.support.takeOver')} doneLabel={t('apps.demos.support.youHandling')} onClick={film.finish} />
          </div>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.support.reply')}</p>
            <p className="min-h-10 break-words text-sm"><Typed text={reply} on={b >= 3} /></p>
          </div>
          <Rise show={b >= 4}>
            <p className="mb-1 text-[11px] text-foreground-muted">{t('apps.demos.support.quickReplies')}</p>
            <div className="flex flex-wrap gap-1.5">
              {quick.map(q => <span key={q} className="rounded-full px-2.5 py-1 text-xs font-semibold org-amber-soft">{q}</span>)}
            </div>
          </Rise>
        </>
      )}

      {film.step === 'close' && (
        <>
          <Rise show={b >= 1} className={clsx(CARD, 'space-y-1.5')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.support.customerInfo')}</p>
            <p className="text-sm font-semibold">Ananya Iyer</p>
            <p className="flex items-center justify-between gap-3 text-sm"><span>{t('apps.words.orderRef', { id: '#1043' })}</span><Chip side tone="ok">{t('apps.words.shipped')}</Chip></p>
          </Rise>
          <Rise show={b >= 2} className="flex items-start gap-2 rounded-2xl p-3 text-sm org-amber-soft">
            <StickyNote aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{t('apps.demos.support.noteText')}</span>
          </Rise>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.support.closeChat')} doneLabel={t('apps.demos.support.closed')} onClick={film.finish} />
        </>
      )}
    </Film>
  )
}
