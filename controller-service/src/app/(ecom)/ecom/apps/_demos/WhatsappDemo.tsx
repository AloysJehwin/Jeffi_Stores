'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Link2, MessagesSquare, Send, FileText } from 'lucide-react'
import { type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, Press, Rise, TickRow, Typed, useFilm } from './motion-b'

export default function WhatsappDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'link', label: t('apps.demos.whatsapp.stepLink'), icon: Link2 },
    { id: 'chats', label: t('apps.demos.whatsapp.stepChats'), icon: MessagesSquare },
    { id: 'reply', label: t('apps.demos.whatsapp.stepReply'), icon: Send },
    { id: 'template', label: t('apps.demos.whatsapp.stepTemplate'), icon: FileText },
  ]
  const film = useFilm(STEPS, [3, 4, 4, 3])
  const b = film.beat
  const link = [t('apps.demos.whatsapp.pickNumber'), t('apps.demos.whatsapp.approveMeta'), t('apps.demos.whatsapp.startChatting')]
  const filters = [t('apps.demos.whatsapp.all'), t('apps.demos.whatsapp.unread'), t('apps.demos.whatsapp.mine'), t('apps.demos.whatsapp.unassigned')]
  const chats = [
    { name: 'Ananya Iyer', text: t('apps.demos.whatsapp.askPay'), unread: 2, label: t('apps.words.order') },
    { name: 'Rahul K', text: t('apps.demos.whatsapp.askBlack'), unread: 1, label: '' },
    { name: 'Meera N', text: t('apps.demos.whatsapp.thanks'), unread: 0, label: '' },
  ]
  const actions = [t('apps.demos.whatsapp.sendInvoice'), t('apps.demos.whatsapp.paymentLink'), 'UPI QR']
  return (
    <Film film={film} caption={t('apps.demos.whatsapp.caption')}>
      {film.step === 'link' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.whatsapp.linkIntro')}</p>
          {link.map((line, i) => (
            <TickRow key={line} state={b > i ? 'done' : b === i ? 'busy' : 'todo'}>{line}</TickRow>
          ))}
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.whatsapp.linked', { number: '+91 98xxx xxxx0' })}</Chip></Rise>
        </>
      )}

      {film.step === 'chats' && (
        <>
          <Rise show={b >= 1} y={-8} className="flex flex-wrap gap-1.5">
            {filters.map((f, i) => (
              <span key={f} className={clsx('max-w-full truncate rounded-full px-3 py-1 text-xs font-medium', i === 1 ? 'org-accent-bg' : 'bg-surface-elevated text-foreground-secondary')}>{f}</span>
            ))}
          </Rise>
          {chats.map((c, i) => (
            <Rise key={c.name} show={b >= i + 2} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <Avatar name={c.name} tone={i} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{c.name}</p>
                <p className="truncate text-xs text-foreground-muted">{c.text}</p>
              </div>
              {c.label && <Chip side tone="neutral">{c.label}</Chip>}
              {c.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1 text-[11px] font-bold tabular-nums ecom-accent-bg text-white">{c.unread}</span>}
            </Rise>
          ))}
        </>
      )}

      {film.step === 'reply' && (
        <>
          <div className="flex items-center gap-2">
            <Avatar name="Ananya Iyer" tone={0} />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">Ananya Iyer</p>
            <Chip side tone="ok">{t('apps.demos.whatsapp.windowOpen', { time: '18:40' })}</Chip>
          </div>
          <Rise show={b >= 1} x={-24} y={0} className="max-w-[85%] self-start rounded-2xl rounded-es-sm p-3 text-sm bg-surface-elevated">{t('apps.demos.whatsapp.askPay')}</Rise>
          <div className="max-w-[85%] self-end rounded-2xl rounded-ee-sm p-3 text-sm org-mint org-mint-text">
            <Typed text={t('apps.demos.whatsapp.replyText')} on={b >= 2} />
          </div>
          <Rise show={b >= 3} className="flex flex-wrap gap-1.5">
            {actions.map(a => <span key={a} className="rounded-full px-2.5 py-1 text-xs font-semibold org-amber-soft">{a}</span>)}
          </Rise>
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.whatsapp.paymentSent')}</Chip></Rise>
        </>
      )}

      {film.step === 'template' && (
        <>
          <Rise show={b >= 1} className="rounded-2xl p-3 text-sm org-blush org-ink-soft">{t('apps.demos.whatsapp.windowClosed')}</Rise>
          <Rise show={b >= 2} className={clsx(CARD, 'space-y-1')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.whatsapp.approvedTemplate')}</p>
            <p className="break-words text-sm">{t('apps.demos.whatsapp.templateText', { name: 'Ananya', id: '#1043' })}</p>
          </Rise>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.whatsapp.sendTemplate')} doneLabel={t('apps.words.sent')} onClick={film.finish} />
        </>
      )}
    </Film>
  )
}
