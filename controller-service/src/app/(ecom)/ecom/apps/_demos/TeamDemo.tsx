'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { UserPlus, Shield, KeyRound, Activity, Check, X } from 'lucide-react'
import { type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, Press, Rise, Typed, useFilm } from './motion-b'

export default function TeamDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'invite', label: t('apps.demos.team.stepInvite'), icon: UserPlus },
    { id: 'roles', label: t('apps.demos.team.stepRoles'), icon: Shield },
    { id: 'scopes', label: t('apps.demos.team.stepScopes'), icon: KeyRound },
    { id: 'activity', label: t('apps.demos.team.stepActivity'), icon: Activity },
  ]
  const film = useFilm(STEPS, [4, 5, 3, 3])
  const b = film.beat
  const active = t('apps.demos.team.active')
  const members = [
    { name: t('apps.words.you'), role: t('apps.demos.team.owner'), tone: 'ok' as const, status: active },
    { name: 'Priya S.', role: t('apps.demos.team.operations'), tone: 'neutral' as const, status: b >= 5 ? active : t('apps.demos.team.invited') },
    { name: 'Dev P.', role: t('apps.demos.team.support'), tone: 'neutral' as const, status: active },
    { name: 'Meera N.', role: t('apps.demos.team.support'), tone: 'neutral' as const, status: active },
  ]
  const scopes = [
    { label: t('apps.demos.team.opsCan'), list: ['orders:write', 'inventory:write', 'shipments:write'], can: true },
    { label: t('apps.demos.team.opsCannot'), list: ['billing', 'payouts', 'team'], can: false },
    { label: t('apps.demos.team.supportCan'), list: ['orders:read', 'customers:read', 'returns:write'], can: true },
  ]
  const activity = [
    { when: '10:12', who: 'Priya S.', what: t('apps.demos.team.confirmedOrder', { id: '#1043' }) },
    { when: '09:48', who: 'Dev P.', what: t('apps.demos.team.approvedReturn', { id: 'RT-07' }) },
    { when: t('apps.demos.team.yesterday'), who: t('apps.words.you'), what: t('apps.demos.team.changedPlan', { plan: 'Pro' }) },
  ]
  return (
    <Film film={film} caption={t('apps.demos.team.caption')}>
      {film.step === 'invite' && (
        <>
          <h3 className="break-words font-display text-lg font-black">{t('apps.demos.team.inviteTitle', { email: 'priya@novashop.in' })}</h3>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.words.email')}</p>
            <p className="truncate font-mono text-sm" title="priya@novashop.in"><Typed chars text="priya@novashop.in" on={b >= 1} /></p>
          </div>
          <div className="flex flex-wrap gap-2">
            {[t('apps.demos.team.operations'), t('apps.demos.team.support')].map((role, i) => (
              <span key={role} title={role} className={clsx('max-w-full truncate rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-500', i === 0 && b >= 2 ? 'org-burgundy-bg' : 'bg-surface-elevated')}>{role}</span>
            ))}
          </div>
          <Press pressed={b >= 3} done={b >= 4} label={t('apps.demos.team.sendInvite')} doneLabel={t('apps.demos.team.invited')} onClick={film.finish} />
          <p className="text-sm text-foreground-secondary">{t('apps.demos.team.inviteCopy')}</p>
        </>
      )}

      {film.step === 'roles' && members.map((m, i) => (
        <Rise key={m.name} show={b >= i + 1} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
          <Avatar name={m.name} tone={i} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{m.name}</p>
            <p className="text-xs text-foreground-muted">{m.status}</p>
          </div>
          <Chip side tone={m.tone}>{m.role}</Chip>
        </Rise>
      ))}

      {film.step === 'scopes' && scopes.map((group, i) => (
        <Rise key={group.label} show={b >= i + 1} className={CARD}>
          <p className="text-xs font-semibold text-foreground-muted">{group.label}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {group.list.map((scope, j) => (
              <Rise key={scope} show={b >= i + 1} y={6} delay={0.2 + j * 0.1} className="max-w-full">
                <span className={clsx('inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px]', group.can ? 'org-sage org-sage-text' : 'org-sand text-foreground-muted')}>
                  {group.can ? <Check aria-hidden className="h-3 w-3 shrink-0" /> : <X aria-hidden className="h-3 w-3 shrink-0" />}
                  <span className="truncate" title={scope}>{scope}</span>
                </span>
              </Rise>
            ))}
          </div>
        </Rise>
      ))}

      {film.step === 'activity' && activity.map((a, i) => (
        <Rise key={a.what} show={b >= i + 1} y={-16} className={clsx(CARD, 'flex items-center gap-3')}>
          <Avatar name={a.who} tone={i + 1} />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm">{a.what}</p>
            <p className="text-xs text-foreground-muted">{a.who} · {a.when}</p>
          </div>
        </Rise>
      ))}
    </Film>
  )
}
