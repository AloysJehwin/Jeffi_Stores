'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Plus, RefreshCw, Undo2, X } from 'lucide-react'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import Popover from '@/components/ui/Popover'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextArea, fieldInputCls } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import type { ConnectorStatus } from '@controller/lib/team-access/connectors/types'
import { targetName } from './team-text'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import Ltr from '@/components/ui/Ltr'

export type GrantState = 'requested' | 'approved' | 'active' | 'revoking' | 'revoked' | 'failed'
export interface Grant {
  id: string
  user_id: string
  user_email: string
  user_name: string | null
  connector: 'aws' | 'azure' | 'github' | 'tailscale'
  target: string
  state: GrantState
  reason: string | null
  expires_at: string | null
  requested_by_email: string | null
  approved_by_email: string | null
  approved_at: string | null
  activated_at: string | null
  revoked_at: string | null
  error: string | null
  created_at: string
}
export interface GrantsData {
  grants: Grant[]
  connectors: ConnectorStatus[]
  canApprove: boolean
}
interface MemberLite {
  id: string
  email: string
  name: string | null
  status: string
}

const OPEN: GrantState[] = ['requested', 'approved', 'active', 'revoking', 'failed']
const REVOKABLE: GrantState[] = ['requested', 'approved', 'active', 'failed']

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
const endOfDayIso = (d: string) => new Date(`${d}T23:59:59`).toISOString()

// canWrite: the viewer's team:write (server-derived by the page); the routes enforce it again.
export default function AccessGrantsClient({ initial, canWrite = true }: { initial?: GrantsData; canWrite?: boolean }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const [data, setData] = useState<GrantsData | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [requesting, setRequesting] = useState(false)
  const toast = useActionToast()
  const confirm = useConfirm()

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch('/api/controller/team/grants', { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setError(d.error || t('team.grants.loadFailed'))
    setData(d)
  }, [t])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])
  // A live refresh replaces the data quietly; a failed answer keeps what is shown.
  useLiveRefresh(async () => {
    const r = await fetch('/api/controller/team/grants', { credentials: 'include' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setData(d)
  })

  async function act(g: Grant, action: 'approve' | 'reject' | 'revoke') {
    // Approve asks for a passkey or authenticator on its own.
    const who = { name: g.user_name || g.user_email, connector: g.connector, target: g.target }
    if (action === 'revoke' && !(await confirm({ title: t('team.grants.revokeTitle'), message: t('team.grants.revokeMessage', who), confirmLabel: t('team.grants.revoke'), variant: 'danger' }))) return
    if (action === 'reject' && !(await confirm({ title: t('team.grants.rejectTitle'), message: t('team.grants.rejectMessage', who), confirmLabel: t('team.grants.reject'), variant: 'danger' }))) return
    setBusy(g.id)
    const r = await fetch(`/api/controller/team/grants/${g.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) toast.error(d.error || t('team.somethingWentWrong'))
    else toast.success(action === 'approve' ? t('team.grants.approvedToast') : action === 'reject' ? t('team.grants.rejectedToast') : t('team.grants.revokedToast'))
    // Reload first: it clears the banner, so the action's error goes up after it.
    await load()
    if (!r.ok) setError(d.error || t('team.somethingWentWrong'))
  }

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>{t('team.retry')}</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">{t('team.grants.loading')}</p>

  const rows = data.grants.filter(g => filter === 'all' || OPEN.includes(g.state))
  const day = (v: string | null) => (v ? f.date(v, DAY) : '—')
  const STATE: StatusMap = {
    requested: { label: t('team.grants.state.requested'), tone: 'amber' },
    approved: { label: t('team.grants.state.approved'), tone: 'blue' },
    active: { label: t('team.grants.state.active'), tone: 'green' },
    revoking: { label: t('team.grants.state.revoking'), tone: 'blue' },
    revoked: { label: t('team.grants.state.revoked'), tone: 'muted' },
    failed: { label: t('team.grants.state.failed'), tone: 'red' },
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">{t('team.grants.intro')}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel={t('team.grants.filter')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: t('team.grants.open') },
            { value: 'all', label: t('team.grants.all') },
          ]}
        />
        <div className="flex items-center gap-2">
          <IconButton icon={RefreshCw} label={t('team.refresh')} onClick={load} />
          {canWrite && (
            <button type="button" className={btnPrimary} onClick={() => setRequesting(true)}>
              <Plus className="h-4 w-4" /> {t('team.grants.requestAccess')}
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {!rows.length ? (
        <EmptyState title={t('team.grants.emptyTitle')} body={t('team.grants.emptyBody')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-start text-xs text-foreground-muted">
                <th className="px-3 py-2">{t('team.memberColumn')}</th>
                <th className="px-3 py-2">{t('team.grants.connectorColumn')}</th>
                <th className="px-3 py-2">{t('team.grants.targetColumn')}</th>
                <th className="px-3 py-2">{t('team.grants.stateColumn')}</th>
                <th className="hidden px-3 py-2 md:table-cell">{t('team.grants.expiresColumn')}</th>
                <th className="hidden px-3 py-2 lg:table-cell">{t('team.grants.requestedByColumn')}</th>
                <th className="hidden px-3 py-2 lg:table-cell">{t('team.grants.approvedByColumn')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(g => (
                <tr key={g.id} className="border-t border-border-default align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium text-foreground">{g.user_name || g.user_email}</div>
                    {g.user_name && <div className="text-xs text-foreground-muted"><Ltr>{g.user_email}</Ltr></div>}
                  </td>
                  <td className="px-3 py-2 capitalize">{g.connector}</td>
                  <td className="px-3 py-2">
                    <div>{g.target}</div>
                    {g.reason && <div className="text-xs text-foreground-muted">{g.reason}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={g.state} map={STATE} />
                    {g.state === 'failed' && g.error && <div className="mt-1 max-w-xs break-words text-xs text-red-600 dark:text-red-400">{g.error}</div>}
                  </td>
                  <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(g.expires_at)}</td>
                  <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{g.requested_by_email ?? '—'}</td>
                  <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{g.approved_by_email ?? '—'}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      {canWrite && data.canApprove && (g.state === 'requested' || (g.state === 'failed' && !g.activated_at)) && (
                        <IconButton size="sm" icon={Check} variant="accent" label={t('team.grants.approve')} busy={busy === g.id} onClick={() => act(g, 'approve')} />
                      )}
                      {canWrite && data.canApprove && g.state === 'requested' && <IconButton size="sm" icon={X} label={t('team.grants.reject')} busy={busy === g.id} onClick={() => act(g, 'reject')} />}
                      {canWrite && REVOKABLE.includes(g.state) && <IconButton size="sm" icon={Undo2} variant="danger" label={t('team.grants.revoke')} busy={busy === g.id} onClick={() => act(g, 'revoke')} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canWrite && requesting && (
        <RequestDialog
          connectors={data.connectors}
          onClose={() => setRequesting(false)}
          onDone={() => {
            setRequesting(false)
            toast.success(t('team.grants.requestedToast'))
            load()
          }}
        />
      )}
    </div>
  )
}

function RequestDialog({ connectors, onClose, onDone }: { connectors: ConnectorStatus[]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [members, setMembers] = useState<MemberLite[]>([])
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [member, setMember] = useState<MemberLite | null>(null)
  const [connector, setConnector] = useState<string>(connectors[0]?.id ?? '')
  const [target, setTarget] = useState('')
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/controller/team/members', { credentials: 'include' })
      .then(r => r.json())
      .then(d => setMembers((d.members ?? []).filter((m: MemberLite) => m.status === 'active')))
      .catch(() => setErr(t('team.grants.request.loadMembersFailed')))
  }, [t])

  const cur = connectors.find(c => c.id === connector)
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return members.filter(m => !q || m.email.toLowerCase().includes(q) || (m.name ?? '').toLowerCase().includes(q)).slice(0, 8)
  }, [members, query])

  async function submit() {
    if (!member || !connector || !target) return
    setBusy(true)
    setErr(null)
    const body: Record<string, unknown> = { userId: member.id, connector, target }
    if (end) body.expiresAt = endOfDayIso(end)
    if (reason.trim()) body.reason = reason.trim()
    const r = await fetch('/api/controller/team/grants', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setErr(d.error || t('team.grants.request.failed'))
    onDone()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('team.grants.requestAccess')}
      description={t('team.grants.request.description')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !member || !target} onClick={submit}>
            {t('team.grants.requestAccess')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={t('team.memberColumn')}>
          <div ref={box} className="relative">
            <input
              className={fieldInputCls}
              aria-label={t('team.memberColumn')}
              placeholder={t('team.grants.request.searchPlaceholder')}
              value={member && !open ? member.name || member.email : query}
              onFocus={() => {
                setOpen(true)
                setQuery('')
              }}
              onChange={e => {
                setQuery(e.target.value)
                setMember(null)
                setOpen(true)
              }}
            />
            {open && (
              <Popover as="ul" open anchor={box} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)} className="max-h-56 overflow-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
                {matches.length ? (
                  matches.map(m => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="block w-full break-words px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary"
                        onClick={() => {
                          setMember(m)
                          setOpen(false)
                        }}
                      >
                        <span className="text-foreground">{m.name || m.email}</span>
                        {m.name && <span className="ms-2 text-xs text-foreground-muted"><Ltr>{m.email}</Ltr></span>}
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="px-3 py-2 text-sm text-foreground-muted">{t('team.grants.request.noMatches')}</li>
                )}
              </Popover>
            )}
          </div>
        </FormField>
        <FormField label={t('team.grants.request.connector')} hint={cur && !cur.configured ? t('team.grants.request.notConfiguredHint') : undefined}>
          <AdminSelect
            value={connector}
            onChange={v => {
              setConnector(v)
              setTarget('')
            }}
            options={connectors.map(c => ({ value: c.id, label: c.configured ? c.label : t('team.grants.request.connectorNotConfigured', { name: c.label }) }))}
            ariaLabel={t('team.grants.request.connector')}
          />
        </FormField>
        <FormField label={t('team.grants.request.target')}>
          <AdminSelect value={target} onChange={setTarget} options={(cur?.targets ?? []).map(x => ({ value: x.id, label: targetName(t, x.id, x.label) }))} placeholder={t('team.grants.request.chooseTarget')} ariaLabel={t('team.grants.request.target')} />
        </FormField>
        <FormField label={t('team.grants.request.expires')} hint={t('team.grants.request.expiresHint')}>
          <DatePicker value={end} onChange={setEnd} clearable aria-label={t('team.grants.request.expiryDate')} />
        </FormField>
        <FormField label={t('team.grants.request.reason')} hint={t('team.grants.request.optional')}>
          <TextArea value={reason} onChange={e => setReason(e.target.value)} rows={2} />
        </FormField>
        {err && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{err}</p>}
      </div>
    </Dialog>
  )
}
