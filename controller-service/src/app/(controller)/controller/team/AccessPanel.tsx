'use client'

import { Fragment, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronDown, ChevronRight, FileKey, History, RefreshCw, RotateCw, ShieldOff, Users } from 'lucide-react'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { Dialog } from '@/components/admin/kit/dialog'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AccessOverview } from '@controller/lib/team-access/provisioning/reconcile'
import type { SystemPlan, PlanItem } from '@controller/lib/team-access/provisioning/plan'
import type { AccessMode, ModeSystem } from '@controller/lib/team-access/provisioning/settings'
import type { CertPlan } from '@controller/lib/team-access/provisioning/certificates'
import { roleName, targetName, type Translate } from './team-text'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import Ltr from '@/components/ui/Ltr'

type Data = AccessOverview & { canWrite: boolean; canSetMode: boolean; me?: string }
type Member = Data['members'][number]
type System = 'github' | 'azure' | 'aws'

const SYSTEMS: { id: System; label: string }[] = [
  { id: 'github', label: 'GitHub' },
  { id: 'azure', label: 'Azure' },
  { id: 'aws', label: 'AWS' },
]

const modeLabel = (t: Translate, s: ModeSystem) => (s === 'certificate' ? t('team.access.certificates') : SYSTEMS.find(x => x.id === s)!.label)

function certNote(t: Translate, c: CertPlan, mode: AccessMode | undefined): string | null {
  const days = c.daysLeft !== null && c.state !== 'expired' && c.state !== 'owner' ? t('team.access.certEndsIn', { count: c.daysLeft }) : null
  if (!c.action || mode === 'off') return days
  const live = mode === 'live'
  const rotate = live ? t('team.access.willRotate') : t('team.access.wouldRotate')
  const issue = live ? t('team.access.willIssue') : t('team.access.wouldIssue')
  const lead = c.action === 'rotate' ? rotate : issue
  return days ? `${days} · ${lead}` : lead
}

const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }

// lib/team-access/provisioning/plan words its reasons in English: re-worded when they match, else shown as sent.
function reasonText(t: Translate, reason: string): string {
  if (reason === 'No GitHub username on their profile.') return t('team.access.reasons.noGithubLogin')
  if (reason === 'TEAM_GITHUB_ROOT_REPO and its app are not set.') return t('team.access.reasons.rootRepoUnset')
  if (reason === 'Retries used up: press Retry.') return t('team.access.reasons.retriesUsed')
  if (reason === 'They accept the organisation invitation GitHub emailed them.') return t('team.access.reasons.orgInvite')
  const url = /^They accept the invitation at (\S+)\.$/.exec(reason)?.[1]
  if (url) return t('team.access.reasons.repoInvite', { url })
  const username = /^GitHub username changed from (\S+)\.$/.exec(reason)?.[1]
  if (username) return t('team.access.reasons.usernameChanged', { username })
  const unconfigured = /^(\w+) is not configured yet\.$/.exec(reason)?.[1]
  if (unconfigured) return t('team.access.reasons.notConfigured', { system: unconfigured })
  const unlisted = /^Not on the (\w+) allowlist\.$/.exec(reason)?.[1]
  if (unlisted) return t('team.access.reasons.notAllowlisted', { system: unlisted })
  return reason
}

function itemLabel(t: Translate, f: Formatters, i: PlanItem, mode: AccessMode): string {
  const live = mode === 'live'
  switch (i.status) {
    case 'to_grant':
      return live ? t('team.access.item.giving') : t('team.access.item.wouldGive')
    case 'to_revoke':
      return live ? t('team.access.item.takingBack') : t('team.access.item.wouldTakeBack')
    case 'to_retry':
      return t('team.access.item.willRetry')
    case 'to_replace':
      return t('team.access.item.usernameChanged')
    case 'waiting':
      if (i.nextAttemptAt) return t('team.access.item.retryAt', { when: f.date(i.nextAttemptAt, WHEN) })
      return i.reason ? reasonText(t, i.reason) : t('team.access.item.waiting')
    case 'blocked':
      return t('team.access.item.blocked')
    case 'extra':
      return t('team.access.item.extra')
    case 'granted':
      return t('team.access.item.granted')
    case 'invited':
      return t('team.access.item.invited')
    case 'pending':
      return t('team.access.item.pending')
    case 'failed':
      return t('team.access.item.failed')
  }
}

// Blocked only because the username is missing (the planner's NO_GITHUB_LOGIN).
const needsLogin = (m: Member, p: SystemPlan) => p.system === 'github' && !m.github_login && p.items.some(i => i.status === 'blocked' && /GitHub username/.test(i.reason ?? ''))

function FixLogin({ m, me, canWrite }: { m: Member; me?: string; canWrite: boolean }) {
  const t = useTranslations('controller.console')
  const href = m.id === me ? '/settings' : canWrite ? `/team?tab=members&github=${m.id}` : null
  if (!href) return <div className="mt-1 text-xs text-foreground-muted">{t('team.noGithubUsername')}</div>
  return (
    <Link href={href} className="mt-1 block text-xs font-medium text-amber-600 underline underline-offset-2 dark:text-amber-400">
      {t('team.access.addGithubUsername')}
    </Link>
  )
}

const itemTone = (s: PlanItem['status']) => (s === 'failed' ? 'text-red-600 dark:text-red-400' : s === 'granted' ? 'text-foreground' : 'text-foreground-muted')

// i18n-keys: controller.console.team.access.memberRole.*
// i18n-keys: controller.console.team.access.memberStatus.*
export default function AccessPanel() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [confirmLive, setConfirmLive] = useState<ModeSystem | null>(null)
  const [revokeCert, setRevokeCert] = useState<Member | null>(null)
  const [roles, setRoles] = useState(false)
  const toast = useActionToast()

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch('/api/controller/team/access', { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setError(d.error || t('team.access.loadFailed'))
    setData(d)
  }, [t])

  useEffect(() => {
    load()
  }, [load])
  // A live refresh replaces the data quietly; a failed answer keeps what is shown.
  useLiveRefresh(async () => {
    const r = await fetch('/api/controller/team/access', { credentials: 'include' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setData(d)
  })

  // One writer for every action: busy key, API error to a toast, reload either way.
  async function run(key: string, url: string, init: RequestInit, ok: (d: any) => string) {
    setBusy(key)
    const r = await fetch(url, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) toast.error(d.error || t('team.somethingWentWrong'))
    else toast.success(ok(d))
    await load()
  }

  const modeOptions: { value: AccessMode; label: string }[] = [
    { value: 'off', label: t('team.access.mode.off') },
    { value: 'dry_run', label: t('team.access.mode.dryRun') },
    { value: 'live', label: t('team.access.mode.live') },
  ]
  const reconcile = (m?: Member) =>
    run(m ? `rec:${m.id}` : 'rec:all', '/api/controller/team/access/reconcile', { method: 'POST', body: JSON.stringify(m ? { userId: m.id } : {}) }, () => (m ? t('team.access.reconciled') : t('team.access.everyoneReconciled')))
  const retry = (grantId: string) => run(`retry:${grantId}`, `/api/controller/team/access/grants/${grantId}/retry`, { method: 'POST' }, () => t('team.access.retried'))
  const setMode = (system: ModeSystem, mode: AccessMode) =>
    run(`mode:${system}`, '/api/controller/team/access/settings', { method: 'PATCH', body: JSON.stringify({ system, mode }) }, () => t('team.access.modeSet', { system: modeLabel(t, system), mode: modeOptions.find(o => o.value === mode)!.label }))
  const reissueCert = (m: Member) => run(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, { method: 'POST' }, () => t('team.certificateEmailed'))

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>{t('team.retry')}</button>} />
  if (!data) return <TableSkeleton rows={5} cols={6} />

  const modeOf = (s: ModeSystem) => data.modes.find(m => m.system === s)
  const confirmLabel = confirmLive ? modeLabel(t, confirmLive) : undefined
  const certMode = modeOf('certificate')
  const STATE: StatusMap = {
    granted: { label: t('team.access.state.granted'), tone: 'green' },
    pending: { label: t('team.access.state.pending'), tone: 'blue' },
    planned: { label: t('team.access.state.planned'), tone: 'amber' },
    failed: { label: t('team.access.state.failed'), tone: 'red' },
    blocked: { label: t('team.access.state.blocked'), tone: 'amber' },
    revoked: { label: t('team.access.state.revoked'), tone: 'muted' },
    none: { label: '—', tone: 'muted' },
    off: { label: t('team.access.state.off'), tone: 'muted' },
    skipped: { label: t('team.access.state.skipped'), tone: 'muted' },
  }
  // Controller certificates (the Members tab has the same actions).
  const CERT: StatusMap = {
    none: { label: t('team.access.certState.none'), tone: 'muted' },
    not_downloaded: { label: t('team.access.certState.notDownloaded'), tone: 'amber' },
    downloaded: { label: t('team.access.certState.downloaded'), tone: 'green' },
    expiring: { label: t('team.access.certState.expiring'), tone: 'amber' },
    expired: { label: t('team.access.certState.expired'), tone: 'red' },
    revoked: { label: t('team.access.certState.revoked'), tone: 'muted' },
    owner: { label: t('team.access.certState.owner'), tone: 'muted' },
  }
  const MODE: StatusMap = {
    off: { label: t('team.access.mode.off'), tone: 'muted' },
    dry_run: { label: t('team.access.mode.dryRun'), tone: 'amber' },
    live: { label: t('team.access.mode.live'), tone: 'green' },
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-foreground-muted">
          {t('team.access.intro')}
        </p>
        <div className="flex items-center gap-1">
          {data.canWrite && <IconButton icon={RotateCw} label={t('team.access.reconcileEveryone')} busy={busy === 'rec:all'} onClick={() => reconcile()} />}
          <IconButton icon={RefreshCw} label={t('team.refresh')} onClick={load} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {SYSTEMS.map(s => {
          const c = data.connectors.find(x => x.id === s.id)
          const m = modeOf(s.id)
          const mode = m?.mode ?? 'dry_run'
          const configured = !!c?.configured
          const by = m?.updated_by_email && m.updated_at ? t('team.access.changedBy', { email: m.updated_by_email, when: f.date(m.updated_at, WHEN) }) : null
          return (
            <div key={s.id} className="rounded-xl border border-border-default bg-surface-elevated p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{s.label}</span>
                <span className={`text-xs ${configured ? 'text-foreground-muted' : 'text-amber-600 dark:text-amber-400'}`}>{configured ? t('team.connectors.configured') : t('team.connectors.notConfigured')}</span>
              </div>
              {!configured && c?.missing?.length ? <p className="mt-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">{t('team.access.missing', { list: c.missing.join(', ') })}</p> : null}
              <div className="mt-2" aria-busy={busy === `mode:${s.id}`}>
                {data.canSetMode ? (
                  <SegmentedControl
                    ariaLabel={t('team.access.systemMode', { system: s.label })}
                    value={mode}
                    onChange={v => {
                      if (v === mode || busy) return
                      if (v === 'live') {
                        if (!configured) toast.error(t('team.access.configureFirst', { system: s.label }))
                        else setConfirmLive(s.id)
                      }
                      else setMode(s.id, v)
                    }}
                    options={modeOptions.map(o => ({ ...o, title: o.value === 'live' && !configured ? t('team.access.configureConnectorFirst') : undefined }))}
                  />
                ) : (
                  <StatusBadge status={mode} map={MODE} />
                )}
              </div>
              {by && <p className="mt-2 text-xs text-foreground-muted [overflow-wrap:anywhere]">{by}</p>}
            </div>
          )
        })}
        <div className="rounded-xl border border-border-default bg-surface-elevated p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{t('team.access.certificates')}</span>
            <span className="text-xs text-foreground-muted">{t('team.access.rotation')}</span>
          </div>
          <p className="mt-1 text-xs text-foreground-muted">{t('team.access.rotationHint')}</p>
          <div className="mt-2" aria-busy={busy === 'mode:certificate'}>
            {data.canSetMode ? (
              <SegmentedControl
                ariaLabel={t('team.access.certificatesMode')}
                value={certMode?.mode ?? 'dry_run'}
                onChange={v => {
                  if (v === (certMode?.mode ?? 'dry_run') || busy) return
                  if (v === 'live') setConfirmLive('certificate')
                  else setMode('certificate', v)
                }}
                options={modeOptions}
              />
            ) : (
              <StatusBadge status={certMode?.mode ?? 'dry_run'} map={MODE} />
            )}
          </div>
          {certMode?.updated_by_email && certMode.updated_at && <p className="mt-2 text-xs text-foreground-muted [overflow-wrap:anywhere]">{t('team.access.changedBy', { email: certMode.updated_by_email, when: f.date(certMode.updated_at, WHEN) })}</p>}
        </div>
      </div>

      {!data.members.length ? (
        <EmptyState icon={<Users className="h-5 w-5" />} title={t('team.access.emptyTitle')} body={t('team.access.emptyBody')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-start text-xs text-foreground-muted">
                <th className="w-8 px-2 py-2" />
                <th className="px-3 py-2">{t('team.memberColumn')}</th>
                <th className="px-3 py-2">{t('team.roleColumn')}</th>
                {SYSTEMS.map(s => (
                  <th key={s.id} className="px-3 py-2">{s.label}</th>
                ))}
                <th className="px-3 py-2">{t('team.certificateColumn')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.members.map(m => {
                const isOpen = open === m.id
                const plans = Object.fromEntries(m.systems.map(p => [p.system, p])) as Record<System, SystemPlan | undefined>
                return (
                  <Fragment key={m.id}>
                    <tr className="border-t border-border-default align-top">
                      <td className="px-2 py-2">
                        <IconButton icon={isOpen ? ChevronDown : ChevronRight} label={isOpen ? t('team.access.hideDetails', { email: m.email }) : t('team.access.showDetails', { email: m.email })} size="sm" onClick={() => setOpen(isOpen ? null : m.id)} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{m.name || m.email}</div>
                        {m.name && <div className="text-xs text-foreground-muted"><Ltr>{m.email}</Ltr></div>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="capitalize">{t.has(`team.access.memberRole.${m.role}`) ? t(`team.access.memberRole.${m.role}`) : m.role.replace(/_/g, ' ')}</div>
                        {m.status !== 'active' && <div className="text-xs text-foreground-muted capitalize">{t.has(`team.access.memberStatus.${m.status}`) ? t(`team.access.memberStatus.${m.status}`) : m.status}</div>}
                      </td>
                      {SYSTEMS.map(s => {
                        const p = plans[s.id]
                        return (
                          <td key={s.id} className="px-3 py-2">
                            {p ? (
                              <>
                                <StatusBadge status={p.state} map={STATE} />
                                {needsLogin(m, p) && <FixLogin m={m} me={data.me} canWrite={data.canWrite} />}
                                {p.state === 'failed' && (p.error || p.items.find(i => i.error)?.error) && (
                                  <div className="mt-1 max-w-xs break-words text-xs text-red-600 dark:text-red-400">{p.error || p.items.find(i => i.error)?.error}</div>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                        )
                      })}
                      <td className="px-3 py-2">
                        {m.certificate ? (
                          <>
                            <StatusBadge status={m.certificate.state} map={CERT} />
                            {certNote(t, m.certificate, certMode?.mode) && <div className="mt-1 text-xs text-foreground-muted">{certNote(t, m.certificate, certMode?.mode)}</div>}
                            {data.canWrite && !m.owner && m.status !== 'removed' && (
                              <div className="mt-1 flex items-center gap-1">
                                <IconButton icon={FileKey} size="sm" label={t('team.access.reissueCertificate', { email: m.email })} busy={busy === `cert:${m.id}`} onClick={() => reissueCert(m)} />
                                {m.certificate.certificate && !m.certificate.certificate.revoked_at && (
                                  <IconButton icon={ShieldOff} size="sm" variant="danger" label={t('team.access.revokeCertificate', { email: m.email })} onClick={() => setRevokeCert(m)} />
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          {data.canWrite && <IconButton size="sm" icon={RotateCw} label={t('team.access.reconcileMember', { email: m.email })} busy={busy === `rec:${m.id}`} onClick={() => reconcile(m)} />}
                          <IconButton size="sm" icon={History} label={t('team.access.activityFor', { email: m.email })} href={`/team?tab=activity&member=${m.id}`} />
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-border-default bg-surface-secondary">
                        <td />
                        <td colSpan={6} className="px-3 py-3">
                          <div className="grid gap-4 md:grid-cols-3">
                            {m.systems.map(p => (
                              <div key={p.system}>
                                <div className="mb-1 text-xs font-medium text-foreground-muted">{p.label}</div>
                                {!p.items.length ? (
                                  <p className="text-xs text-foreground-muted">{p.state === 'skipped' ? t('team.access.ownersNotManaged') : p.state === 'off' ? t('team.access.provisioningOff') : t('team.access.nothingToGive')}</p>
                                ) : (
                                  <ul className="space-y-2">
                                    {p.items.map(i => (
                                      <li key={`${i.target}:${i.grantId ?? i.status}`} className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="text-foreground [overflow-wrap:anywhere]">{targetName(t, i.target)}</div>
                                          <div className={`text-xs ${itemTone(i.status)}`}>{itemLabel(t, f, i, p.mode)}</div>
                                          {i.reason && i.status !== 'waiting' && <div className="text-xs text-foreground-muted">{reasonText(t, i.reason)}</div>}
                                          {i.error && <div className="text-xs text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{i.error}</div>}
                                          {(i.status === 'failed' || i.status === 'waiting') && i.attempts > 0 && <div className="text-xs text-foreground-muted">{t('team.access.attempts', { count: i.attempts })}</div>}
                                        </div>
                                        {data.canWrite && i.grantId && (i.status === 'failed' || i.status === 'waiting') && (
                                          <IconButton icon={RotateCw} size="sm" label={t('team.access.retryTarget', { target: targetName(t, i.target) })} busy={busy === `retry:${i.grantId}`} onClick={() => retry(i.grantId!)} />
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            ))}
                          </div>
                        </td>
                        <td />
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="rounded-xl border border-border-default bg-surface-elevated">
        <button type="button" className="flex w-full items-center justify-between px-3 py-2 max-md:min-h-control text-start text-sm font-medium text-foreground" aria-expanded={roles} onClick={() => setRoles(v => !v)}>
          {t('team.access.whatRolesGet')}
          {roles ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {roles && (
          <div className="overflow-x-auto border-t border-border-default">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs text-foreground-muted">
                  <th className="px-3 py-2">{t('team.roleColumn')}</th>
                  {SYSTEMS.map(s => (
                    <th key={s.id} className="px-3 py-2">{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.matrix.map(r => (
                  <tr key={r.role} className="border-t border-border-default align-top">
                    <td className="px-3 py-2 font-medium text-foreground">{roleName(t, r.role, r.label)}</td>
                    {SYSTEMS.map(s => (
                      <td key={s.id} className="px-3 py-2">
                        {r.systems[s.id].length ? (
                          <div className="flex flex-wrap gap-1">
                            {r.systems[s.id].map(target => (
                              <span key={target} className="rounded-md border border-border-default bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground-secondary">{targetName(t, target)}</span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-foreground-muted">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog
        open={!!revokeCert}
        onClose={() => setRevokeCert(null)}
        title={t('team.revokeCertificate.title')}
        description={revokeCert ? <span className="break-words">{t('team.revokeCertificate.body', { email: revokeCert.email })}</span> : undefined}
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setRevokeCert(null)}>
              {tc('actions.cancel')}
            </button>
            <button
              type="button"
              className="inline-flex h-control items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700"
              onClick={() => {
                const m = revokeCert!
                setRevokeCert(null)
                run(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, { method: 'DELETE' }, () => t('team.certificateRevoked'))
              }}
            >
              {t('team.revokeCertificate.confirm')}
            </button>
          </>
        }
      >
        <p className="text-sm text-foreground-muted">{t('team.access.sessionsEnd')}</p>
      </Dialog>

      <Dialog
        open={!!confirmLive}
        onClose={() => setConfirmLive(null)}
        title={t('team.access.switchTitle', { name: confirmLabel ?? '' })}
        description={
          confirmLive === 'certificate'
            ? t('team.access.liveCertificates')
            : confirmLabel
              ? t('team.access.liveSystem', { name: confirmLabel })
              : t('team.access.liveThisSystem')
        }
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setConfirmLive(null)}>
              {tc('actions.cancel')}
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                const s = confirmLive!
                setConfirmLive(null)
                setMode(s, 'live')
              }}
            >
              {t('team.access.switchToLive')}
            </button>
          </>
        }
      >
        <p className="text-sm text-foreground-muted">{t('team.access.checkPlanFirst')}</p>
      </Dialog>
    </div>
  )
}
