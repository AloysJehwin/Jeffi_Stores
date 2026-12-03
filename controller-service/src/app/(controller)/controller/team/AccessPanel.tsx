'use client'

import { Fragment, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, FileKey, History, RefreshCw, RotateCw, ShieldOff, Users } from 'lucide-react'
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

type Data = AccessOverview & { canWrite: boolean; canSetMode: boolean; me?: string }
type Member = Data['members'][number]
type System = 'github' | 'azure' | 'aws'

const SYSTEMS: { id: System; label: string }[] = [
  { id: 'github', label: 'GitHub' },
  { id: 'azure', label: 'Azure' },
  { id: 'aws', label: 'AWS' },
]

const STATE: StatusMap = {
  granted: { label: 'Granted', tone: 'green' },
  pending: { label: 'Pending', tone: 'blue' },
  planned: { label: 'Would change', tone: 'amber' },
  failed: { label: 'Failed', tone: 'red' },
  blocked: { label: 'Blocked', tone: 'amber' },
  revoked: { label: 'Revoked', tone: 'muted' },
  none: { label: '—', tone: 'muted' },
  off: { label: 'Off', tone: 'muted' },
  skipped: { label: 'Owner: not managed', tone: 'muted' },
}

// Controller certificates (the Members tab has the same actions).
const CERT: StatusMap = {
  none: { label: 'No certificate', tone: 'muted' },
  not_downloaded: { label: 'Not downloaded', tone: 'amber' },
  downloaded: { label: 'Downloaded', tone: 'green' },
  expiring: { label: 'Ending soon', tone: 'amber' },
  expired: { label: 'Expired', tone: 'red' },
  revoked: { label: 'Revoked', tone: 'muted' },
  owner: { label: 'Owner: admin certificate', tone: 'muted' },
}
const modeLabel = (s: ModeSystem) => (s === 'certificate' ? 'Certificates' : SYSTEMS.find(x => x.id === s)!.label)

function certNote(c: CertPlan, mode: AccessMode | undefined): string | null {
  const plan = c.action === 'rotate' ? 'rotate' : c.action === 'issue' ? 'issue a new one' : null
  const days = c.daysLeft !== null && c.state !== 'expired' && c.state !== 'owner' ? `Ends in ${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'}` : null
  if (!plan || mode === 'off') return days
  const lead = mode === 'live' ? `Will ${plan} tonight` : `Would ${plan}`
  return days ? `${days} · ${lead}` : lead
}

const MODE_OPTIONS: { value: AccessMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'dry_run', label: 'Dry run' },
  { value: 'live', label: 'Live' },
]

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null)
const targetLabel = (t: string) => (t.startsWith('repo:') ? `${t.slice(5)} (collaborator)` : t)

function itemLabel(i: PlanItem, mode: AccessMode): string {
  const live = mode === 'live'
  switch (i.status) {
    case 'to_grant':
      return live ? 'Giving' : 'Would give'
    case 'to_revoke':
      return live ? 'Taking back' : 'Would take back'
    case 'to_retry':
      return 'Will retry'
    case 'to_replace':
      return 'Username changed: re-give'
    case 'waiting':
      return i.nextAttemptAt ? `Retry at ${when(i.nextAttemptAt)}` : i.reason || 'Waiting for a retry'
    case 'blocked':
      return 'Blocked'
    case 'extra':
      return 'Extra grant (Cloud access)'
    case 'granted':
      return 'Granted'
    case 'invited':
      return 'Invitation pending: not accepted yet'
    case 'pending':
      return 'Pending'
    case 'failed':
      return 'Failed'
  }
}

// Blocked only because the username is missing (the planner's NO_GITHUB_LOGIN).
const needsLogin = (m: Member, p: SystemPlan) => p.system === 'github' && !m.github_login && p.items.some(i => i.status === 'blocked' && /GitHub username/.test(i.reason ?? ''))

function FixLogin({ m, me, canWrite }: { m: Member; me?: string; canWrite: boolean }) {
  const href = m.id === me ? '/settings' : canWrite ? `/team?tab=members&github=${m.id}` : null
  if (!href) return <div className="mt-1 text-xs text-foreground-muted">No GitHub username</div>
  return (
    <Link href={href} className="mt-1 block text-xs font-medium text-amber-600 underline underline-offset-2 dark:text-amber-400">
      Add GitHub username
    </Link>
  )
}

const itemTone = (s: PlanItem['status']) => (s === 'failed' ? 'text-red-600 dark:text-red-400' : s === 'granted' ? 'text-foreground' : 'text-foreground-muted')

export default function AccessPanel() {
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
    if (!r.ok) return setError(d.error || 'Could not load access')
    setData(d)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // One writer for every action: busy key, API error to a toast, reload either way.
  async function run(key: string, url: string, init: RequestInit, ok: (d: any) => string) {
    setBusy(key)
    const r = await fetch(url, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) toast.error(d.error || 'Something went wrong.')
    else toast.success(ok(d))
    await load()
  }

  const reconcile = (m?: Member) =>
    run(m ? `rec:${m.id}` : 'rec:all', '/api/controller/team/access/reconcile', { method: 'POST', body: JSON.stringify(m ? { userId: m.id } : {}) }, () => (m ? 'Reconciled.' : 'Everyone reconciled.'))
  const retry = (grantId: string) => run(`retry:${grantId}`, `/api/controller/team/access/grants/${grantId}/retry`, { method: 'POST' }, () => 'Retried.')
  const setMode = (system: ModeSystem, mode: AccessMode) =>
    run(`mode:${system}`, '/api/controller/team/access/settings', { method: 'PATCH', body: JSON.stringify({ system, mode }) }, () => `${modeLabel(system)} set to ${MODE_OPTIONS.find(o => o.value === mode)!.label}.`)
  const reissueCert = (m: Member) => run(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, { method: 'POST' }, () => 'A new certificate link was emailed.')

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>Retry</button>} />
  if (!data) return <TableSkeleton rows={5} cols={6} />

  const modeOf = (s: ModeSystem) => data.modes.find(m => m.system === s)
  const confirmLabel = confirmLive ? modeLabel(confirmLive) : undefined
  const certMode = modeOf('certificate')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-foreground-muted">
          What each member’s role gives them in GitHub, Azure and AWS, what they hold now, and what the provisioning loop would do. Dry run shows the plan without changing anything.
        </p>
        <div className="flex items-center gap-1">
          {data.canWrite && <IconButton icon={RotateCw} label="Reconcile everyone" busy={busy === 'rec:all'} onClick={() => reconcile()} />}
          <IconButton icon={RefreshCw} label="Refresh" onClick={load} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {SYSTEMS.map(s => {
          const c = data.connectors.find(x => x.id === s.id)
          const m = modeOf(s.id)
          const mode = m?.mode ?? 'dry_run'
          const configured = !!c?.configured
          const by = m?.updated_by_email && m.updated_at ? `Changed by ${m.updated_by_email}, ${when(m.updated_at)}` : null
          return (
            <div key={s.id} className="rounded-xl border border-border-default bg-surface-elevated p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{s.label}</span>
                <span className={`text-xs ${configured ? 'text-foreground-muted' : 'text-amber-600 dark:text-amber-400'}`}>{configured ? 'Configured' : 'Not configured'}</span>
              </div>
              {!configured && c?.missing?.length ? <p className="mt-1 text-xs text-foreground-muted">Missing: {c.missing.join(', ')}</p> : null}
              <div className="mt-2" aria-busy={busy === `mode:${s.id}`}>
                {data.canSetMode ? (
                  <SegmentedControl
                    ariaLabel={`${s.label} mode`}
                    value={mode}
                    onChange={v => {
                      if (v === mode || busy) return
                      if (v === 'live') {
                        if (!configured) toast.error(`Configure ${s.label} first.`)
                        else setConfirmLive(s.id)
                      }
                      else setMode(s.id, v)
                    }}
                    options={MODE_OPTIONS.map(o => ({ ...o, title: o.value === 'live' && !configured ? 'Configure the connector first' : undefined }))}
                  />
                ) : (
                  <StatusBadge status={mode} map={{ off: { label: 'Off', tone: 'muted' }, dry_run: { label: 'Dry run', tone: 'amber' }, live: { label: 'Live', tone: 'green' } }} />
                )}
              </div>
              {by && <p className="mt-2 text-xs text-foreground-muted">{by}</p>}
            </div>
          )
        })}
        <div className="rounded-xl border border-border-default bg-surface-elevated p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">Certificates</span>
            <span className="text-xs text-foreground-muted">Rotation</span>
          </div>
          <p className="mt-1 text-xs text-foreground-muted">A new certificate 30 days before the old one ends, and for members whose certificate expired.</p>
          <div className="mt-2" aria-busy={busy === 'mode:certificate'}>
            {data.canSetMode ? (
              <SegmentedControl
                ariaLabel="Certificates mode"
                value={certMode?.mode ?? 'dry_run'}
                onChange={v => {
                  if (v === (certMode?.mode ?? 'dry_run') || busy) return
                  if (v === 'live') setConfirmLive('certificate')
                  else setMode('certificate', v)
                }}
                options={MODE_OPTIONS}
              />
            ) : (
              <StatusBadge status={certMode?.mode ?? 'dry_run'} map={{ off: { label: 'Off', tone: 'muted' }, dry_run: { label: 'Dry run', tone: 'amber' }, live: { label: 'Live', tone: 'green' } }} />
            )}
          </div>
          {certMode?.updated_by_email && certMode.updated_at && <p className="mt-2 text-xs text-foreground-muted">{`Changed by ${certMode.updated_by_email}, ${when(certMode.updated_at)}`}</p>}
        </div>
      </div>

      {!data.members.length ? (
        <EmptyState icon={<Users className="h-5 w-5" />} title="No members" body="Invite team members from the Members tab." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                <th className="w-8 px-2 py-2" />
                <th className="px-3 py-2">Member</th>
                <th className="px-3 py-2">Role</th>
                {SYSTEMS.map(s => (
                  <th key={s.id} className="px-3 py-2">{s.label}</th>
                ))}
                <th className="px-3 py-2">Certificate</th>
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
                        <IconButton icon={isOpen ? ChevronDown : ChevronRight} label={isOpen ? `Hide ${m.email} details` : `Show ${m.email} details`} size="sm" onClick={() => setOpen(isOpen ? null : m.id)} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{m.name || m.email}</div>
                        {m.name && <div className="text-xs text-foreground-muted">{m.email}</div>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="capitalize">{m.role.replace(/_/g, ' ')}</div>
                        {m.status !== 'active' && <div className="text-xs text-foreground-muted capitalize">{m.status}</div>}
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
                                  <div className="mt-1 max-w-xs text-xs text-red-600 dark:text-red-400">{p.error || p.items.find(i => i.error)?.error}</div>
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
                            {certNote(m.certificate, certMode?.mode) && <div className="mt-1 text-xs text-foreground-muted">{certNote(m.certificate, certMode?.mode)}</div>}
                            {data.canWrite && !m.owner && m.status !== 'removed' && (
                              <div className="mt-1 flex items-center gap-1">
                                <IconButton icon={FileKey} size="sm" label={`Re-issue ${m.email}'s certificate`} busy={busy === `cert:${m.id}`} onClick={() => reissueCert(m)} />
                                {m.certificate.certificate && !m.certificate.certificate.revoked_at && (
                                  <IconButton icon={ShieldOff} size="sm" variant="danger" label={`Revoke ${m.email}'s certificate`} onClick={() => setRevokeCert(m)} />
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
                          {data.canWrite && <IconButton size="sm" icon={RotateCw} label={`Reconcile ${m.email} now`} busy={busy === `rec:${m.id}`} onClick={() => reconcile(m)} />}
                          <IconButton size="sm" icon={History} label={`Activity for ${m.email}`} href={`/team?tab=activity&member=${m.id}`} />
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-border-default bg-surface-secondary/40">
                        <td />
                        <td colSpan={6} className="px-3 py-3">
                          <div className="grid gap-4 md:grid-cols-3">
                            {m.systems.map(p => (
                              <div key={p.system}>
                                <div className="mb-1 text-xs font-medium text-foreground-muted">{p.label}</div>
                                {!p.items.length ? (
                                  <p className="text-xs text-foreground-muted">{p.state === 'skipped' ? 'Owners are not managed here.' : p.state === 'off' ? 'Provisioning is off.' : 'Nothing to give or hold.'}</p>
                                ) : (
                                  <ul className="space-y-2">
                                    {p.items.map(i => (
                                      <li key={`${i.target}:${i.grantId ?? i.status}`} className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="break-words text-foreground">{targetLabel(i.target)}</div>
                                          <div className={`text-xs ${itemTone(i.status)}`}>{itemLabel(i, p.mode)}</div>
                                          {i.reason && i.status !== 'waiting' && <div className="text-xs text-foreground-muted">{i.reason}</div>}
                                          {i.error && <div className="text-xs text-red-600 dark:text-red-400">{i.error}</div>}
                                          {(i.status === 'failed' || i.status === 'waiting') && i.attempts > 0 && <div className="text-xs text-foreground-muted">{i.attempts} attempt{i.attempts === 1 ? '' : 's'}</div>}
                                        </div>
                                        {data.canWrite && i.grantId && (i.status === 'failed' || i.status === 'waiting') && (
                                          <IconButton icon={RotateCw} size="sm" label={`Retry ${targetLabel(i.target)}`} busy={busy === `retry:${i.grantId}`} onClick={() => retry(i.grantId!)} />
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
        <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-foreground" aria-expanded={roles} onClick={() => setRoles(v => !v)}>
          What each role gets
          {roles ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {roles && (
          <div className="overflow-x-auto border-t border-border-default">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-foreground-muted">
                  <th className="px-3 py-2">Role</th>
                  {SYSTEMS.map(s => (
                    <th key={s.id} className="px-3 py-2">{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.matrix.map(r => (
                  <tr key={r.role} className="border-t border-border-default align-top">
                    <td className="px-3 py-2 font-medium text-foreground">{r.label}</td>
                    {SYSTEMS.map(s => (
                      <td key={s.id} className="px-3 py-2">
                        {r.systems[s.id].length ? (
                          <div className="flex flex-wrap gap-1">
                            {r.systems[s.id].map(t => (
                              <span key={t} className="rounded-md border border-border-default bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground-secondary">{targetLabel(t)}</span>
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
        title="Revoke certificate"
        description={revokeCert ? `This revokes the certificate for ${revokeCert.email}. They can no longer sign in to the controller with it until you re-issue one.` : undefined}
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setRevokeCert(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="inline-flex h-control items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700"
              onClick={() => {
                const m = revokeCert!
                setRevokeCert(null)
                run(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, { method: 'DELETE' }, () => 'Certificate revoked.')
              }}
            >
              Revoke
            </button>
          </>
        }
      >
        <p className="text-sm text-foreground-muted">Their controller sessions end at once.</p>
      </Dialog>

      <Dialog
        open={!!confirmLive}
        onClose={() => setConfirmLive(null)}
        title={`Switch ${confirmLabel ?? ''} to Live?`}
        description={
          confirmLive === 'certificate'
            ? 'The daily sweep will then issue real certificates and email members their download link, as the Certificate column shows.'
            : `The controller will then give and take real access in ${confirmLabel ?? 'this system'} exactly as the plan shows.`
        }
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setConfirmLive(null)}>
              Cancel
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
              Switch to Live
            </button>
          </>
        }
      >
        <p className="text-sm text-foreground-muted">Check the plan for every member first: anything marked “Would change” will happen on the next run.</p>
      </Dialog>
    </div>
  )
}
