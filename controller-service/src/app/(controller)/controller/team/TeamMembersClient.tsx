'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, GitBranch, KeyRound, Mail, Pause, Play, Plus, RefreshCw, RotateCw, ShieldCheck, ShieldOff, UserMinus } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import Select from '@/components/ui/Select'
import DatePicker from '@/components/ui/DatePicker'
import { Dialog } from '@/components/admin/kit/dialog'
import { TextInput, FormField } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { Badge, btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { ROLE_LABELS, isCustomScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import PermissionsDialog from './PermissionsDialog'

export interface Member {
  id: string
  email: string
  name: string | null
  role: ControllerRole
  /** Custom scopes; null = the role's preset. */
  scopes: ControllerScope[] | null
  /** The role's edited preset; null/absent = the built-in one. */
  preset?: ControllerScope[] | null
  status: 'invited' | 'onboarding' | 'active' | 'suspended' | 'removed'
  invited_by_email: string | null
  invited_at: string
  invite_expires_at: string | null
  access_expires_at: string | null
  onboarded_at: string | null
  last_sign_in_at: string | null
  passkeys: number
  totp: boolean
  owner: boolean
  github_login?: string | null
  certificate?: { serial: string; expires_at: string; revoked_at: string | null; downloaded: boolean } | null
}

export interface MembersData {
  members: Member[]
  me: { id: string; role: ControllerRole; scopes?: ControllerScope[]; preset?: ControllerScope[] | null }
  assignableRoles: ControllerRole[]
}

const STATUS: StatusMap = {
  invited: { label: 'Invited', tone: 'amber' },
  onboarding: { label: 'Onboarding', tone: 'blue' },
  active: { label: 'Active', tone: 'green' },
  suspended: { label: 'Suspended', tone: 'red' },
  removed: { label: 'Removed', tone: 'muted' },
}

// Same words as the admin team table's certificate column.
const CERT: StatusMap = {
  none: { label: 'No certificate', tone: 'muted' },
  revoked: { label: 'Revoked', tone: 'red' },
  expired: { label: 'Expired', tone: 'red' },
  soon: { label: 'Expires soon', tone: 'amber' },
  active: { label: 'Active', tone: 'green' },
  pending: { label: 'Pending Download', tone: 'amber' },
}
const SOON_MS = 30 * 86_400_000
function certState(c: Member['certificate']): string {
  if (!c) return 'none'
  if (c.revoked_at) return 'revoked'
  const left = new Date(c.expires_at).getTime() - Date.now()
  if (left <= 0) return 'expired'
  if (left <= SOON_MS) return 'soon'
  return c.downloaded ? 'active' : 'pending'
}

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const endOfDayIso = (d: string) => new Date(`${d}T23:59:59`).toISOString()
const roleOptions = (roles: ControllerRole[]) => roles.map(r => ({ value: r, label: ROLE_LABELS[r] }))

type Dlg = { kind: 'invite' } | { kind: 'role' | 'expiry' | 'offboard' | 'scopes' | 'revokeCert' | 'github'; m: Member } | null

export default function TeamMembersClient({ initial }: { initial?: MembersData }) {
  const [data, setData] = useState<MembersData | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [showRemoved, setShowRemoved] = useState(false)
  const [dlg, setDlg] = useState<Dlg>(null)
  const toast = useActionToast()

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch('/api/controller/team/members', { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setError(d.error || 'Could not load the team')
    setData(d)
  }, [])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])

  // Runs a write, refetches on success and returns whether it worked; failures toast the server's text.
  async function send(key: string, url: string, method: string, body: unknown, done: string) {
    setBusy(key)
    const r = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) {
      toast.error(d.error || 'Something went wrong.')
      return false
    }
    toast.success(done)
    await load()
    return true
  }
  const patch = (m: Member, body: unknown, done: string) => send(m.id, `/api/controller/team/members/${m.id}`, 'PATCH', body, done)

  // /team?invite=1 (a search quick action) opens the invite dialog once the list says this member may invite.
  const canInvite = !!data?.assignableRoles.length
  useEffect(() => {
    if (canInvite && new URLSearchParams(window.location.search).get('invite') === '1') setDlg({ kind: 'invite' })
  }, [canInvite])

  // /team?github=<id> (from the Access tab) opens that member's GitHub username dialog.
  useEffect(() => {
    if (!data?.assignableRoles.length) return
    const id = new URLSearchParams(window.location.search).get('github')
    const m = id ? data.members.find(x => x.id === id && !x.owner && x.id !== data.me.id && x.status !== 'removed') : null
    if (m) setDlg(d => d ?? { kind: 'github', m })
    // Only on the first load of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canInvite])

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>Retry</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">Loading team...</p>

  const canWrite = data.assignableRoles.length > 0
  const rows = data.members.filter(m => showRemoved || m.status !== 'removed')
  const hasRemoved = data.members.some(m => m.status === 'removed')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted">{rows.length} member{rows.length === 1 ? '' : 's'}</p>
        <div className="flex items-center gap-2">
          {hasRemoved && (
            <label className="flex items-center gap-2 text-sm text-foreground-muted">
              <input type="checkbox" checked={showRemoved} onChange={e => setShowRemoved(e.target.checked)} />
              Show removed
            </label>
          )}
          <IconButton icon={RefreshCw} label="Refresh" onClick={load} />
          {canWrite && (
            <button type="button" className={btnPrimary} onClick={() => setDlg({ kind: 'invite' })}>
              <Plus className="h-4 w-4" /> Invite member
            </button>
          )}
        </div>
      </div>

      {!rows.length ? (
        <EmptyState title="No members yet" body="Invite someone to give them access to the controller." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                <th className="px-3 py-2">Member</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="hidden px-3 py-2 md:table-cell">Certificate</th>
                <th className="hidden px-3 py-2 md:table-cell">Last sign-in</th>
                <th className="hidden px-3 py-2 md:table-cell">Access ends</th>
                <th className="hidden px-3 py-2 lg:table-cell">Invited by</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(m => {
                const manageable = canWrite && !m.owner && m.id !== data.me.id && m.status !== 'removed'
                const pending = m.status === 'invited' || m.status === 'onboarding'
                return (
                  <tr key={m.id} className="border-t border-border-default">
                    <td className="px-3 py-2">
                      <div className="font-medium text-foreground">{m.name || m.email}</div>
                      {m.name && <div className="text-xs text-foreground-muted">{m.email}</div>}
                      {m.owner && <span className="text-xs text-foreground-muted">Owner</span>}
                      {!m.owner && m.status !== 'removed' &&
                        (m.github_login ? (
                          <div className="text-xs text-foreground-muted">GitHub @{m.github_login}</div>
                        ) : (
                          <div className="text-xs text-amber-600 dark:text-amber-400">
                            No GitHub username
                            {manageable ? (
                              <button type="button" className="ml-1 font-medium underline underline-offset-2" onClick={() => setDlg({ kind: 'github', m })}>Add</button>
                            ) : m.id === data.me.id ? (
                              <Link href="/settings" className="ml-1 font-medium underline underline-offset-2">Add yours</Link>
                            ) : null}
                          </div>
                        ))}
                    </td>
                    <td className="px-3 py-2">
                      {ROLE_LABELS[m.role] ?? m.role}
                      {isCustomScopes(m) && <span className="ml-2"><Badge>Custom</Badge></span>}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={m.status} map={STATUS} />
                    </td>
                    <td className="hidden px-3 py-2 md:table-cell">
                      {m.status !== 'removed' && (
                        <>
                          <StatusBadge status={certState(m.certificate)} map={CERT} />
                          {m.certificate && !m.certificate.revoked_at && <div className="mt-0.5 text-xs text-foreground-muted">Ends {day(m.certificate.expires_at)}</div>}
                        </>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(m.last_sign_in_at)}</td>
                    <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(m.access_expires_at)}</td>
                    <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{m.invited_by_email ?? '—'}</td>
                    <td className="px-3 py-2">
                      {manageable && (
                        <div className="flex items-center justify-end gap-1">
                          {pending && <IconButton size="sm" icon={Mail} label="Resend invitation" busy={busy === m.id} onClick={() => patch(m, { action: 'resend' }, 'Invitation sent.')} />}
                          <IconButton size="sm" icon={ShieldCheck} label="Change role" onClick={() => setDlg({ kind: 'role', m })} />
                          {m.role !== 'administrator' && <IconButton size="sm" icon={KeyRound} label="Permissions" onClick={() => setDlg({ kind: 'scopes', m })} />}
                          <IconButton size="sm" icon={CalendarClock} label="Set access end date" onClick={() => setDlg({ kind: 'expiry', m })} />
                          <IconButton size="sm" icon={GitBranch} label="GitHub username" onClick={() => setDlg({ kind: 'github', m })} />
                          {m.status === 'active' && <IconButton size="sm" icon={Pause} label="Suspend" busy={busy === m.id} onClick={() => patch(m, { action: 'suspend' }, 'Member suspended.')} />}
                          {m.status === 'suspended' && <IconButton size="sm" icon={Play} label="Reactivate" busy={busy === m.id} onClick={() => patch(m, { action: 'reactivate' }, 'Member reactivated.')} />}
                          <IconButton size="sm" icon={RotateCw} label="Re-issue certificate" busy={busy === `cert:${m.id}`} onClick={() => send(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, 'POST', undefined, 'A new certificate link was emailed.')} />
                          {m.certificate && !m.certificate.revoked_at && <IconButton size="sm" icon={ShieldOff} variant="danger" label="Revoke certificate" onClick={() => setDlg({ kind: 'revokeCert', m })} />}
                          <IconButton size="sm" icon={UserMinus} variant="danger" label={pending ? 'Withdraw invitation' : 'Offboard'} onClick={() => setDlg({ kind: 'offboard', m })} />
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {dlg?.kind === 'invite' && (
        <InviteDialog
          roles={data.assignableRoles}
          busy={busy === 'invite'}
          onClose={() => setDlg(null)}
          onSubmit={async body => {
            if (await send('invite', '/api/controller/team/members', 'POST', body, 'Invitation sent.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'role' && (
        <RoleDialog
          m={dlg.m}
          roles={data.assignableRoles}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSubmit={async role => {
            if (await patch(dlg.m, { role }, 'Role updated.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'scopes' && (
        <PermissionsDialog
          m={dlg.m}
          me={data.me}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSave={async scopes => {
            if (await patch(dlg.m, { scopes }, scopes ? 'Permissions saved.' : 'Permissions reset to the role.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'expiry' && (
        <ExpiryDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSubmit={async accessExpiresAt => {
            if (await patch(dlg.m, { accessExpiresAt }, 'Access end date saved.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'github' && (
        <GithubDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSubmit={async githubLogin => {
            if (await patch(dlg.m, { githubLogin }, githubLogin ? 'GitHub username saved.' : 'GitHub username removed.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'revokeCert' && (
        <RevokeCertDialog
          m={dlg.m}
          busy={busy === `cert:${dlg.m.id}`}
          onClose={() => setDlg(null)}
          onConfirm={async () => {
            if (await send(`cert:${dlg.m.id}`, `/api/controller/team/members/${dlg.m.id}/certificate`, 'DELETE', undefined, 'Certificate revoked.')) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'offboard' && (
        <OffboardDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onConfirm={async () => {
            if (await send(dlg.m.id, `/api/controller/team/members/${dlg.m.id}`, 'DELETE', undefined, 'Member removed.')) setDlg(null)
          }}
        />
      )}
    </div>
  )
}

function InviteDialog({ roles, busy, onClose, onSubmit }: { roles: ControllerRole[]; busy: boolean; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<ControllerRole>(roles[roles.length - 1] ?? 'viewer')
  const [end, setEnd] = useState('')
  const submit = () => {
    const body: Record<string, unknown> = { email: email.trim(), role }
    if (name.trim()) body.name = name.trim()
    if (end) body.accessExpiresAt = endOfDayIso(end)
    onSubmit(body)
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Invite member"
      description="They get an email to set up a passkey or authenticator."
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !email.trim()} onClick={submit}>
            Send invitation
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Email" htmlFor="invite-email" required>
          <TextInput id="invite-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />
        </FormField>
        <FormField label="Role">
          <Select value={role} onChange={setRole} options={roleOptions(roles)} aria-label="Role" />
        </FormField>
        <FormField label="Name" hint="Optional">
          <TextInput id="invite-name" value={name} onChange={e => setName(e.target.value)} />
        </FormField>
        <FormField label="Access ends" hint="Optional. Access stops on this date.">
          <DatePicker value={end} onChange={setEnd} clearable aria-label="Access end date" />
        </FormField>
      </div>
    </Dialog>
  )
}

function RoleDialog({ m, roles, busy, onClose, onSubmit }: { m: Member; roles: ControllerRole[]; busy: boolean; onClose: () => void; onSubmit: (r: ControllerRole) => void }) {
  const [role, setRole] = useState<ControllerRole>(m.role)
  return (
    <Dialog
      open
      onClose={onClose}
      title="Change role"
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || role === m.role} onClick={() => onSubmit(role)}>
            Save role
          </button>
        </>
      }
    >
      <Select value={role} onChange={setRole} options={roleOptions(roles)} aria-label="Role" />
    </Dialog>
  )
}

function ExpiryDialog({ m, busy, onClose, onSubmit }: { m: Member; busy: boolean; onClose: () => void; onSubmit: (iso: string | null) => void }) {
  const [end, setEnd] = useState(m.access_expires_at ? m.access_expires_at.slice(0, 10) : '')
  return (
    <Dialog
      open
      onClose={onClose}
      title="Access end date"
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => onSubmit(end ? endOfDayIso(end) : null)}>
            Save
          </button>
        </>
      }
    >
      <FormField label="Access ends" hint="Leave empty for no end date.">
        <DatePicker value={end} onChange={setEnd} clearable aria-label="Access end date" />
      </FormField>
    </Dialog>
  )
}

function GithubDialog({ m, busy, onClose, onSubmit }: { m: Member; busy: boolean; onClose: () => void; onSubmit: (login: string) => void }) {
  const [login, setLogin] = useState(m.github_login ?? '')
  const next = login.trim().replace(/^@/, '')
  return (
    <Dialog
      open
      onClose={onClose}
      title="GitHub username"
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || next === (m.github_login ?? '')} onClick={() => onSubmit(next)}>
            Save
          </button>
        </>
      }
    >
      <FormField label="Their GitHub username" htmlFor="member-github" hint="As in github.com/<name>. They are emailed about the change. Leave empty to remove it.">
        <TextInput id="member-github" value={login} onChange={e => setLogin(e.target.value)} autoComplete="off" spellCheck={false} />
      </FormField>
    </Dialog>
  )
}

function RevokeCertDialog({ m, busy, onClose, onConfirm }: { m: Member; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title="Revoke certificate"
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex h-control whitespace-nowrap items-center justify-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
            Revoke
          </button>
        </>
      }
    >
      <p className="text-sm text-foreground-secondary">{`This revokes the certificate for ${m.email}. They can no longer sign in to the controller with it until you re-issue one.`}</p>
    </Dialog>
  )
}

function OffboardDialog({ m, busy, onClose, onConfirm }: { m: Member; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const pending = m.status === 'invited' || m.status === 'onboarding'
  return (
    <Dialog
      open
      onClose={onClose}
      title={pending ? 'Withdraw invitation' : 'Offboard member'}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex h-control whitespace-nowrap items-center justify-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
            {pending ? 'Withdraw' : 'Offboard'}
          </button>
        </>
      }
    >
      <p className="text-sm text-foreground-secondary">
        {pending
          ? `This withdraws the invitation for ${m.email}. They will no longer be able to sign up.`
          : `This removes ${m.email} from the team, signs them out everywhere and revokes every cloud grant they hold. It cannot be undone.`}
      </p>
    </Dialog>
  )
}
