'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { MessageSquare, Users, Video, UserRound } from 'lucide-react'
import { type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, Press, Rise, Typed, useFilm } from './motion-b'

const LINK = 'meet.google.com/abc-defg-hij'

export default function TeamHubDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'chat', label: t('apps.demos.teamHub.stepChat'), icon: MessageSquare },
    { id: 'group', label: t('apps.demos.teamHub.stepGroup'), icon: Users },
    { id: 'meetings', label: t('apps.demos.teamHub.stepMeetings'), icon: Video },
    { id: 'people', label: t('apps.demos.teamHub.stepPeople'), icon: UserRound },
  ]
  const film = useFilm(STEPS, [4, 3, 4, 3])
  const b = film.beat
  const group = t('apps.demos.teamHub.groupName')
  const members = ['Priya S.', 'Dev P.', 'Meera N.']
  const people = [
    { name: 'Priya S.', role: t('apps.demos.teamHub.operations'), seen: t('apps.demos.teamHub.online'), on: true },
    { name: 'Dev P.', role: t('apps.demos.teamHub.support'), seen: t('apps.demos.teamHub.online'), on: true },
    { name: 'Meera N.', role: t('apps.demos.teamHub.support'), seen: t('apps.demos.teamHub.lastSeen', { time: '10:12' }), on: false },
  ]
  return (
    <Film film={film} caption={t('apps.demos.teamHub.caption')}>
      {film.step === 'chat' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[36%_1fr]">
          <div className="hidden min-w-0 space-y-2 sm:block">
            <div className={clsx(CARD, 'flex items-center gap-2')}><Avatar name="Dev P." tone={1} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">Dev P.</span></div>
            <Rise show={b >= 3} className={clsx(CARD, 'flex items-center gap-2')}>
              <Avatar name={group} tone={3} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{group}</span>
              <Rise show={b >= 4}><span className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold ecom-accent-bg text-white">1</span></Rise>
            </Rise>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold"><span aria-hidden className="h-2 w-2 rounded-full bg-[var(--org-sage-deep)]" />Dev P.</p>
            <Rise show={b >= 1} x={-24} y={0} className="max-w-[85%] self-start rounded-2xl rounded-bl-sm p-3 text-sm bg-surface-elevated">{t('apps.demos.teamHub.msgIn', { id: '#1043' })}</Rise>
            <div className="max-w-[85%] self-end rounded-2xl rounded-br-sm p-3 text-sm org-rose"><Typed text={t('apps.demos.teamHub.msgOut')} on={b >= 2} /></div>
          </div>
        </div>
      )}

      {film.step === 'group' && (
        <>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.teamHub.groupLabel')}</p>
            <p className="text-sm font-semibold"><Typed text={group} on={b >= 1} /></p>
          </div>
          <div className="flex flex-wrap gap-3">
            {members.map((m, i) => (
              <Rise key={m} show={b >= 2} delay={i * 0.12} y={6} className="flex items-center gap-2"><Avatar name={m} tone={i + 1} /><span className="text-sm">{m}</span></Rise>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.teamHub.createGroup')} doneLabel={t('apps.demos.teamHub.groupCreated')} onClick={film.finish} />
            <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.teamHub.memberCount', { count: 3 })}</Chip></Rise>
          </div>
        </>
      )}

      {film.step === 'meetings' && (
        <>
          <Rise show={b >= 1} y={-8}><Chip tone="ok">{t('apps.demos.teamHub.googleConnected')}</Chip></Rise>
          <div className={clsx(CARD, 'space-y-1.5')}>
            <p className="text-sm font-bold">{t('apps.demos.teamHub.meetingTitle')}</p>
            <p className="text-xs text-foreground-muted">{t('apps.demos.teamHub.meetingWhen', { time: '11:00' })}</p>
            <p className="truncate font-mono text-xs ecom-accent-text"><Typed chars text={LINK} on={b >= 2} /></p>
            <Rise show={b >= 3} y={6} className="flex gap-1.5">{members.map((m, i) => <Avatar key={m} name={m} tone={i + 1} />)}</Rise>
          </div>
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.teamHub.invitesSent')}</Chip></Rise>
        </>
      )}

      {film.step === 'people' && people.map((p, i) => (
        <Rise key={p.name} show={b >= i + 1} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
          <Avatar name={p.name} tone={i + 1} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{p.name}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-foreground-muted"><span aria-hidden className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', p.on ? 'bg-[var(--org-sage-deep)]' : 'bg-foreground-muted')} />{p.seen}</p>
          </div>
          <Chip side tone="neutral">{p.role}</Chip>
        </Rise>
      ))}
    </Film>
  )
}
