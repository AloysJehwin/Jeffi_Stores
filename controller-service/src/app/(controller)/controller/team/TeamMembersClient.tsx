'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { CalendarClock, GitBranch, KeyRound, Mail, Pause, Play, Plus, RefreshCw, RotateCw, ShieldCheck, ShieldOff, UserMinus } from 'lucide-react'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { Dialog } from '@/components/admin/kit/dialog'
import { TextInput, FormField } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { Badge, btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { isCustomScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import PermissionsDialog from './PermissionsDialog'
import { roleName, type Translate } from './team-text'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useIsMobile } from '@/hooks/useIsMobile'
import Ltr from '@/components/ui/Ltr'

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

const SOON_MS = 30 * 86_400_000
function certState(c: Member['certificate']): string {
  if (!c) return 'none'
  if (c.revoked_at) return 'revoked'
  const left = new Date(c.expires_at).getTime() - Date.now()
  if (left <= 0) return 'expired'
  if (left <= SOON_MS) return 'soon'
  return c.downloaded ? 'active' : 'pending'
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
const endOfDayIso = (d: string) => new Date(`${d}T23:59:59`).toISOString()
const roleOptions = (t: Translate, roles: ControllerRole[]) => roles.map(r => ({ value: r, label: roleName(t, r) }))

type Dlg = { kind: 'invite' } | { kind: 'role' | 'expiry' | 'offboard' | 'scopes' | 'revokeCert' | 'github'; m: Member } | null

export default function TeamMembersClient({ initial }: { initial?: MembersData }) {
  const t = useTranslations('controller.console')
  const phone = useIsMobile()
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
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
    if (!r.ok) return setError(d.error || t('team.members.loadFailed'))
    setData(d)
  }, [t])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])
  // A live refresh replaces the data quietly; a failed answer keeps what is shown.
  useLiveRefresh(async () => {
    const r = await fetch('/api/controller/team/members', { credentials: 'include' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setData(d)
  })

  // Runs a write, refetches on success and returns whether it worked; failures toast the server's text.
  async function send(key: string, url: string, method: string, body: unknown, done: string) {
    setBusy(key)
    const r = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) {
      toast.error(d.error || t('team.somethingWentWrong'))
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

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>{t('team.retry')}</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">{t('team.members.loading')}</p>

  const canWrite = data.assignableRoles.length > 0
  const rows = data.members.filter(m => showRemoved || m.status !== 'removed')
  const hasRemoved = data.members.some(m => m.status === 'removed')
  const day = (v: string | null) => (v ? f.date(v, DAY) : '—')
  const STATUS: StatusMap = {
    invited: { label: t('team.members.status.invited'), tone: 'amber' },
    onboarding: { label: t('team.members.status.onboarding'), tone: 'blue' },
    active: { label: t('team.members.status.active'), tone: 'green' },
    suspended: { label: t('team.members.status.suspended'), tone: 'red' },
    removed: { label: t('team.members.status.removed'), tone: 'muted' },
  }
  // Same words as the admin team table's certificate column.
  const CERT: StatusMap = {
    none: { label: t('team.members.certState.none'), tone: 'muted' },
    revoked: { label: t('team.members.certState.revoked'), tone: 'red' },
    expired: { label: t('team.members.certState.expired'), tone: 'red' },
    soon: { label: t('team.members.certState.soon'), tone: 'amber' },
    active: { label: t('team.members.certState.active'), tone: 'green' },
    pending: { label: t('team.members.certState.pending'), tone: 'amber' },
  }

  const who = (m: Member, manageable: boolean) => (
    <>
      <div className="font-medium text-foreground">{m.name || m.email}</div>
      {m.name && <div className="text-xs text-foreground-muted"><Ltr>{m.email}</Ltr></div>}
      {m.owner && <span className="text-xs text-foreground-muted">{t('team.members.owner')}</span>}
      {!m.owner && m.status !== 'removed' &&
        (m.github_login ? (
          <div className="text-xs text-foreground-muted">GitHub @{m.github_login}</div>
        ) : (
          <div className="text-xs text-amber-600 dark:text-amber-400">
            {t('team.noGithubUsername')}
            {manageable ? (
              <button type="button" className="ms-1 font-medium underline underline-offset-2 max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:px-1" onClick={() => setDlg({ kind: 'github', m })}>{tc('actions.add')}</button>
            ) : m.id === data.me.id ? (
              <Link href="/settings" className="ms-1 font-medium underline underline-offset-2 max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:px-1">{t('team.members.addYours')}</Link>
            ) : null}
          </div>
        ))}
    </>
  )
  const tools = (m: Member, pending: boolean) => (
    <>
      {pending && <IconButton size="sm" icon={Mail} label={t('team.members.resend')} busy={busy === m.id} onClick={() => patch(m, { action: 'resend' }, t('team.members.invitationSent'))} />}
      <IconButton size="sm" icon={ShieldCheck} label={t('team.members.changeRole')} onClick={() => setDlg({ kind: 'role', m })} />
      {m.role !== 'administrator' && <IconButton size="sm" icon={KeyRound} label={t('team.permissions.title')} onClick={() => setDlg({ kind: 'scopes', m })} />}
      <IconButton size="sm" icon={CalendarClock} label={t('team.members.setAccessEnd')} onClick={() => setDlg({ kind: 'expiry', m })} />
      <IconButton size="sm" icon={GitBranch} label={t('team.members.githubUsername')} onClick={() => setDlg({ kind: 'github', m })} />
      {m.status === 'active' && <IconButton size="sm" icon={Pause} label={t('team.members.suspend')} busy={busy === m.id} onClick={() => patch(m, { action: 'suspend' }, t('team.members.suspendedToast'))} />}
      {m.status === 'suspended' && <IconButton size="sm" icon={Play} label={t('team.members.reactivate')} busy={busy === m.id} onClick={() => patch(m, { action: 'reactivate' }, t('team.members.reactivatedToast'))} />}
      <IconButton size="sm" icon={RotateCw} label={t('team.members.reissueCertificate')} busy={busy === `cert:${m.id}`} onClick={() => send(`cert:${m.id}`, `/api/controller/team/members/${m.id}/certificate`, 'POST', undefined, t('team.certificateEmailed'))} />
      {m.certificate && !m.certificate.revoked_at && <IconButton size="sm" icon={ShieldOff} variant="danger" label={t('team.revokeCertificate.title')} onClick={() => setDlg({ kind: 'revokeCert', m })} />}
      <IconButton size="sm" icon={UserMinus} variant="danger" label={pending ? t('team.members.withdrawInvitation') : t('team.members.offboard')} onClick={() => setDlg({ kind: 'offboard', m })} />
    </>
  )
  const manageableOf = (m: Member) => canWrite && !m.owner && m.id !== data.me.id && m.status !== 'removed'
  const pendingOf = (m: Member) => m.status === 'invited' || m.status === 'onboarding'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted">{t('team.members.count', { count: rows.length })}</p>
        <div className="flex flex-wrap items-center gap-2">
          {hasRemoved && (
            <label className="flex items-center gap-2 text-sm text-foreground-muted">
              <input type="checkbox" checked={showRemoved} onChange={e => setShowRemoved(e.target.checked)} />
              {t('team.members.showRemoved')}
            </label>
          )}
          <IconButton icon={RefreshCw} label={t('team.refresh')} onClick={load} />
          {canWrite && (
            <button type="button" className={btnPrimary} onClick={() => setDlg({ kind: 'invite' })}>
              <Plus className="h-4 w-4" /> {t('team.members.invite')}
            </button>
          )}
        </div>
      </div>

      {!rows.length ? (
        <EmptyState title={t('team.members.emptyTitle')} body={t('team.members.emptyBody')} />
      ) : (
        phone ? (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {rows.map(m => (
            <li key={m.id} className="space-y-2 p-3 text-sm [overflow-wrap:anywhere]">
              <div>{who(m, manageableOf(m))}</div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-foreground">{roleName(t, m.role)}</span>
                {isCustomScopes(m) && <Badge>{t('team.custom')}</Badge>}
                <StatusBadge status={m.status} map={STATUS} />
              </div>
              {manageableOf(m) && <div className="flex flex-wrap items-center gap-3">{tools(m, pendingOf(m))}</div>}
            </li>
          ))}
        </ul>
        ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-start text-xs text-foreground-muted">
                <th className="px-3 py-2">{t('team.memberColumn')}</th>
                <th className="px-3 py-2">{t('team.roleColumn')}</th>
                <th className="px-3 py-2">{t('team.members.statusColumn')}</th>
                <th className="hidden px-3 py-2 md:table-cell">{t('team.certificateColumn')}</th>
                <th className="hidden px-3 py-2 md:table-cell">{t('team.members.lastSignInColumn')}</th>
                <th className="hidden px-3 py-2 md:table-cell">{t('team.members.accessEndsColumn')}</th>
                <th className="hidden px-3 py-2 lg:table-cell">{t('team.members.invitedByColumn')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(m => {
                const manageable = manageableOf(m)
                const pending = pendingOf(m)
                return (
                  <tr key={m.id} className="border-t border-border-default">
                    <td className="px-3 py-2">{who(m, manageable)}</td>
                    <td className="px-3 py-2">
                      {roleName(t, m.role)}
                      {isCustomScopes(m) && <span className="ms-2"><Badge>{t('team.custom')}</Badge></span>}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={m.status} map={STATUS} />
                    </td>
                    <td className="hidden px-3 py-2 md:table-cell">
                      {m.status !== 'removed' && (
                        <>
                          <StatusBadge status={certState(m.certificate)} map={CERT} />
                          {m.certificate && !m.certificate.revoked_at && <div className="mt-0.5 text-xs text-foreground-muted">{t('team.members.ends', { date: day(m.certificate.expires_at) })}</div>}
                        </>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(m.last_sign_in_at)}</td>
                    <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(m.access_expires_at)}</td>
                    <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{m.invited_by_email ?? '—'}</td>
                    <td className="px-3 py-2">
                      {manageable && <div className="flex items-center justify-end gap-1">{tools(m, pending)}</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        )
      )}

      {dlg?.kind === 'invite' && (
        <InviteDialog
          roles={data.assignableRoles}
          busy={busy === 'invite'}
          onClose={() => setDlg(null)}
          onSubmit={async body => {
            if (await send('invite', '/api/controller/team/members', 'POST', body, t('team.members.invitationSent'))) setDlg(null)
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
            if (await patch(dlg.m, { role }, t('team.members.roleUpdated'))) setDlg(null)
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
            if (await patch(dlg.m, { scopes }, scopes ? t('team.members.permissionsSaved') : t('team.members.permissionsReset'))) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'expiry' && (
        <ExpiryDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSubmit={async accessExpiresAt => {
            if (await patch(dlg.m, { accessExpiresAt }, t('team.members.accessEndSaved'))) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'github' && (
        <GithubDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onSubmit={async githubLogin => {
            if (await patch(dlg.m, { githubLogin }, githubLogin ? t('team.members.githubSaved') : t('team.members.githubRemoved'))) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'revokeCert' && (
        <RevokeCertDialog
          m={dlg.m}
          busy={busy === `cert:${dlg.m.id}`}
          onClose={() => setDlg(null)}
          onConfirm={async () => {
            if (await send(`cert:${dlg.m.id}`, `/api/controller/team/members/${dlg.m.id}/certificate`, 'DELETE', undefined, t('team.certificateRevoked'))) setDlg(null)
          }}
        />
      )}
      {dlg?.kind === 'offboard' && (
        <OffboardDialog
          m={dlg.m}
          busy={busy === dlg.m.id}
          onClose={() => setDlg(null)}
          onConfirm={async () => {
            if (await send(dlg.m.id, `/api/controller/team/members/${dlg.m.id}`, 'DELETE', undefined, t('team.members.removedToast'))) setDlg(null)
          }}
        />
      )}
    </div>
  )
}

function InviteDialog({ roles, busy, onClose, onSubmit }: { roles: ControllerRole[]; busy: boolean; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
      title={t('team.members.invite')}
      description={t('team.members.inviteDescription')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !email.trim()} onClick={submit}>
            {t('team.members.sendInvitation')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={t('team.members.email')} htmlFor="invite-email" required>
          <TextInput id="invite-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t('team.members.emailPlaceholder')} />
        </FormField>
        <FormField label={t('team.members.role')}>
          <AdminSelect value={role} onChange={v => setRole(v as ControllerRole)} options={roleOptions(t, roles)} ariaLabel={t('team.members.role')} />
        </FormField>
        <FormField label={t('team.members.name')} hint={t('team.members.optional')}>
          <TextInput id="invite-name" value={name} onChange={e => setName(e.target.value)} />
        </FormField>
        <FormField label={t('team.members.accessEnds')} hint={t('team.members.accessEndsHint')}>
          <DatePicker value={end} onChange={setEnd} clearable aria-label={t('team.members.accessEndDate')} />
        </FormField>
      </div>
    </Dialog>
  )
}

function RoleDialog({ m, roles, busy, onClose, onSubmit }: { m: Member; roles: ControllerRole[]; busy: boolean; onClose: () => void; onSubmit: (r: ControllerRole) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [role, setRole] = useState<ControllerRole>(m.role)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('team.members.changeRole')}
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || role === m.role} onClick={() => onSubmit(role)}>
            {t('team.members.saveRole')}
          </button>
        </>
      }
    >
      <AdminSelect value={role} onChange={v => setRole(v as ControllerRole)} options={roleOptions(t, roles)} ariaLabel={t('team.members.role')} />
    </Dialog>
  )
}

function ExpiryDialog({ m, busy, onClose, onSubmit }: { m: Member; busy: boolean; onClose: () => void; onSubmit: (iso: string | null) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [end, setEnd] = useState(m.access_expires_at ? m.access_expires_at.slice(0, 10) : '')
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('team.members.accessEndDate')}
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => onSubmit(end ? endOfDayIso(end) : null)}>
            {tc('actions.save')}
          </button>
        </>
      }
    >
      <FormField label={t('team.members.accessEnds')} hint={t('team.members.noEndDateHint')}>
        <DatePicker value={end} onChange={setEnd} clearable aria-label={t('team.members.accessEndDate')} />
      </FormField>
    </Dialog>
  )
}

function GithubDialog({ m, busy, onClose, onSubmit }: { m: Member; busy: boolean; onClose: () => void; onSubmit: (login: string) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [login, setLogin] = useState(m.github_login ?? '')
  const next = login.trim().replace(/^@/, '')
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('team.members.githubUsername')}
      description={m.email}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || next === (m.github_login ?? '')} onClick={() => onSubmit(next)}>
            {tc('actions.save')}
          </button>
        </>
      }
    >
      <FormField label={t('team.members.theirGithubUsername')} htmlFor="member-github" hint={t('team.members.githubHint')}>
        <TextInput id="member-github" value={login} onChange={e => setLogin(e.target.value)} autoComplete="off" spellCheck={false} />
      </FormField>
    </Dialog>
  )
}

function RevokeCertDialog({ m, busy, onClose, onConfirm }: { m: Member; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('team.revokeCertificate.title')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex h-control whitespace-nowrap items-center justify-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
            {t('team.revokeCertificate.confirm')}
          </button>
        </>
      }
    >
      <p className="break-words text-sm text-foreground-secondary">{t('team.revokeCertificate.body', { email: m.email })}</p>
    </Dialog>
  )
}

function OffboardDialog({ m, busy, onClose, onConfirm }: { m: Member; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const pending = m.status === 'invited' || m.status === 'onboarding'
  return (
    <Dialog
      open
      onClose={onClose}
      title={pending ? t('team.members.withdrawInvitation') : t('team.members.offboardTitle')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex h-control whitespace-nowrap items-center justify-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
            {pending ? t('team.members.withdraw') : t('team.members.offboard')}
          </button>
        </>
      }
    >
      <p className="break-words text-sm text-foreground-secondary">
        {pending ? t('team.members.withdrawBody', { email: m.email }) : t('team.members.offboardBody', { email: m.email })}
      </p>
    </Dialog>
  )
}
