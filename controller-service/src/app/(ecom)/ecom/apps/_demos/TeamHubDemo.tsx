'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { MessageSquare, Hash, ListChecks, Video, Play, Pin, Package } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Art } from './motion-a'
import { Avatar, CARD, Chip, Film, Press, Rise, Typed, useFilm } from './motion-b'

const LINK = 'meet.google.com/abc-defg-hij'
const ORDER = '#1043'
const WAVE = [5, 9, 14, 8, 12, 17, 10, 6, 13, 16, 9, 5, 11, 15, 8, 12, 6, 10]

export default function TeamHubDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'chat', label: t('apps.demos.teamHub.stepChat'), icon: MessageSquare },
    { id: 'share', label: t('apps.demos.teamHub.stepShare'), icon: Hash },
    { id: 'tasks', label: t('apps.demos.teamHub.stepTasks'), icon: ListChecks },
    { id: 'meetings', label: t('apps.demos.teamHub.stepMeetings'), icon: Video },
  ]
  const film = useFilm(STEPS, [4, 4, 4, 4])
  const b = film.beat
  const group = t('apps.demos.teamHub.groupName')
  const members = ['Priya S.', 'Dev P.', 'Meera N.']
  const order = t('apps.demos.teamHub.orderTitle', { id: ORDER })
  return (
    <Film film={film} caption={t('apps.demos.teamHub.caption')}>
      {film.step === 'chat' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[36%_1fr]">
          <div className="hidden min-w-0 space-y-2 sm:block">
            <div className={clsx(CARD, 'flex items-center gap-2')}><Avatar name="Dev P." tone={1} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">Dev P.</span></div>
            <div className={clsx(CARD, 'flex items-center gap-2')}>
              <Avatar name={group} tone={3} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{group}</span>
              <Rise show={b >= 2}><span className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold ecom-accent-bg text-white">2</span></Rise>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold"><span aria-hidden className="h-2 w-2 rounded-full bg-[var(--org-mint-deep)]" />{group}</p>
            <Rise show={b >= 1} x={-24} y={0} className="max-w-[85%] self-start space-y-2 rounded-2xl rounded-es-sm p-3 text-sm bg-surface-elevated">
              <p>{t('apps.demos.teamHub.photosIn')}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {(['parcel', 'headphones'] as const).map(k => (
                  <span key={k} className="grid aspect-[4/3] place-items-center rounded-xl org-blush"><Art kind={k} className="h-10 w-10" /></span>
                ))}
              </div>
            </Rise>
            <Rise show={b >= 2} x={-24} y={0} className="flex max-w-[85%] items-center gap-2 self-start rounded-2xl rounded-es-sm px-3 py-2 bg-surface-elevated">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full ecom-accent-bg text-white"><Play aria-hidden className="h-3.5 w-3.5" /></span>
              <span aria-hidden className="flex h-5 min-w-0 items-center gap-[3px]">
                {WAVE.map((h, i) => <span key={i} className="w-[3px] shrink-0 rounded-full ecom-accent-bg opacity-70" style={{ height: h }} />)}
              </span>
              <span className="shrink-0 text-xs text-foreground-muted">0:14</span>
              <span className="sr-only">{t('apps.demos.teamHub.voiceNote')}</span>
            </Rise>
            <div className="max-w-[85%] self-end rounded-2xl rounded-ee-sm p-3 text-sm org-blush"><Typed text={t('apps.demos.teamHub.replyOut')} on={b >= 3} /></div>
          </div>
        </div>
      )}

      {film.step === 'share' && (
        <>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.teamHub.composerHint')}</p>
            <p className="font-mono text-sm font-semibold"><Typed chars text="#ORD-1043" on={b >= 1} /></p>
          </div>
          {/* The dropdown and the posted card share one slot, so closing the dropdown leaves no gap. */}
          <div className="grid [&>*]:col-start-1 [&>*]:row-start-1">
            <Rise show={b === 2} y={-6} className={clsx(CARD, 'flex items-center gap-3 self-start ring-1 ring-[var(--org-accent)]')}>
              <Package aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{order}</span>
              <span className="shrink-0 text-xs text-foreground-muted">Anita R.</span>
            </Rise>
            <Rise show={b >= 3} y={8} className={clsx(CARD, 'space-y-1.5')}>
              <div className="flex items-center gap-2">
                <Package aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" />
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{order}</span>
                <Chip side tone="ok">{t('apps.demos.teamHub.statusPacked')}</Chip>
              </div>
              <p className="flex items-center justify-between gap-2 text-xs text-foreground-muted"><span className="truncate">Anita R.</span><span className="shrink-0 font-semibold text-foreground">{rs(2499)}</span></p>
              <p className="text-xs font-semibold ecom-accent-text">{t('apps.demos.teamHub.openOrder')} →</p>
            </Rise>
          </div>
          <Rise show={b >= 4} y={6}><Chip tone="neutral">{t('apps.demos.teamHub.accessNote')}</Chip></Rise>
        </>
      )}

      {film.step === 'tasks' && (
        <>
          <div className={clsx(CARD, 'flex items-start gap-2')}>
            <Avatar name="Priya S." tone={1} />
            <p className="min-w-0 flex-1 text-sm">{t('apps.demos.teamHub.taskMsg', { id: ORDER })}</p>
            <Rise show={b >= 1} y={-6}><span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold org-amber-soft"><Pin aria-hidden className="h-3 w-3" />{t('apps.demos.teamHub.pinned')}</span></Rise>
          </div>
          <Rise show={b >= 2} y={8} className={clsx(CARD, 'space-y-1.5')}>
            <p className="text-sm font-bold">{t('apps.demos.teamHub.taskTitle', { id: ORDER })}</p>
            <div className="flex items-center gap-2">
              <Avatar name="Dev P." tone={2} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs">{t('apps.demos.teamHub.assignee', { name: 'Dev P.' })}</p>
                <p className="truncate text-xs text-foreground-muted">{t('apps.demos.teamHub.due', { time: '3:30' })}</p>
              </div>
            </div>
          </Rise>
          <div className="flex flex-wrap items-center gap-3">
            <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.teamHub.assignTask')} doneLabel={t('apps.demos.teamHub.taskAssigned')} onClick={film.finish} />
            <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.teamHub.notified', { name: 'Dev P.' })}</Chip></Rise>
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
    </Film>
  )
}
