'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Layers, Copy, PenLine, ShieldCheck, Mail, MessageSquare, MessageCircle } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, Press, Rise, TickRow, Typed, useFilm } from './motion-b'
import Ltr from '@/components/ui/Ltr'

const SLUG = 'order/confirmed'
const VARS = ['customer_name', 'order_id']

export default function TemplatesDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'channels', label: t('apps.demos.templates.stepChannels'), icon: Layers },
    { id: 'copy', label: t('apps.demos.templates.stepCopy'), icon: Copy },
    { id: 'edit', label: t('apps.demos.templates.stepEdit'), icon: PenLine },
    { id: 'approval', label: t('apps.demos.templates.stepApproval'), icon: ShieldCheck },
  ]
  const film = useFilm(STEPS, [3, 3, 4, 3])
  const b = film.beat
  const channels = [
    { name: t('apps.words.email'), icon: Mail, yours: 2, standard: 18 },
    { name: 'SMS', icon: MessageSquare, yours: 1, standard: 12 },
    { name: 'WhatsApp', icon: MessageCircle, yours: 3, standard: 26 },
  ]
  const list = [
    { slug: SLUG, own: b >= 3 },
    { slug: 'order/shipped', own: false },
    { slug: 'payment/reminder', own: false },
  ]
  const approval = [t('apps.demos.templates.published'), t('apps.demos.templates.sentToMeta'), t('apps.demos.templates.approved')]
  return (
    <Film film={film} caption={t('apps.demos.templates.caption')}>
      {film.step === 'channels' && (
        <>
          {channels.map((c, i) => (
            <Rise key={c.name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full org-blush"><c.icon aria-hidden className="h-4 w-4 ecom-accent-text" /></span>
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name}</p>
              <span className="shrink-0 text-xs text-foreground-muted">{t('apps.demos.templates.counts', { yours: c.yours, standard: c.standard })}</span>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.templates.standardCopy')}</p></Rise>
        </>
      )}

      {film.step === 'copy' && (
        <>
          {list.map((row, i) => (
            <Rise key={row.slug} show={b >= 1} delay={i * 0.1} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate font-mono text-sm" title={row.slug}><Ltr>{row.slug}</Ltr></span>
              <Chip side tone={row.own ? 'ok' : 'neutral'}>{row.own ? t('apps.demos.templates.yours') : t('apps.demos.templates.standard')}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 2} className="rounded-2xl p-3 text-sm org-mist">{t('apps.demos.templates.managed')}</Rise>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.templates.makeCopy')} doneLabel={t('apps.demos.templates.copyMade')} onClick={film.finish} />
        </>
      )}

      {film.step === 'edit' && (
        <>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.templates.slug')}</p>
            <p className="font-mono text-sm">{SLUG}</p>
          </div>
          <div className={clsx(CARD, 'space-y-1')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.templates.body')}</p>
            <p className="break-words text-sm"><Typed text={t('apps.demos.templates.bodyText', { name: '{{customer_name}}', id: '{{order_id}}' })} on={b >= 1} /></p>
          </div>
          <Rise show={b >= 2} y={6} className="flex flex-wrap gap-1.5">
            {VARS.map(v => <span key={v} className="rounded-full px-2.5 py-1 font-mono text-[11px] org-amber-soft">{`{{${v}}}`}</span>)}
          </Rise>
          <Rise show={b >= 3} className="max-w-xs self-end rounded-2xl rounded-ee-sm p-3 text-sm org-mint org-mint-text">{t('apps.demos.templates.bodyText', { name: 'Ananya', id: '#1043' })}</Rise>
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.templates.draftSaved')}</Chip></Rise>
        </>
      )}

      {film.step === 'approval' && (
        <>
          <div className="flex items-center gap-2"><Chip tone="ok">WhatsApp</Chip><span className="truncate font-mono text-xs text-foreground-muted">{SLUG}</span></div>
          {approval.map((line, i) => (
            <TickRow key={line} state={b > i ? 'done' : b === i ? 'busy' : 'todo'}>{line}</TickRow>
          ))}
          <Rise show={b >= 1}><p className="text-sm text-foreground-secondary">{t('apps.demos.templates.metaNote')}</p></Rise>
        </>
      )}
    </Film>
  )
}
