'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Plus, RefreshCw, Undo2, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import Select from '@/components/ui/Select'
import DatePicker from '@/components/ui/DatePicker'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextArea, fieldInputCls } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import type { ConnectorStatus } from '@controller/lib/team-access/connectors/types'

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

const STATE: StatusMap = {
  requested: { label: 'Requested', tone: 'amber' },
  approved: { label: 'Approved', tone: 'blue' },
  active: { label: 'Active', tone: 'green' },
  revoking: { label: 'Revoking', tone: 'blue' },
  revoked: { label: 'Revoked', tone: 'muted' },
  failed: { label: 'Failed', tone: 'red' },
}
const OPEN: GrantState[] = ['requested', 'approved', 'active', 'revoking', 'failed']
const REVOKABLE: GrantState[] = ['requested', 'approved', 'active', 'failed']

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const endOfDayIso = (d: string) => new Date(`${d}T23:59:59`).toISOString()

// canWrite: the viewer's team:write (server-derived by the page); the routes enforce it again.
export default function AccessGrantsClient({ initial, canWrite = true }: { initial?: GrantsData; canWrite?: boolean }) {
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
    if (!r.ok) return setError(d.error || 'Could not load cloud access')
    setData(d)
  }, [])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])

  async function act(g: Grant, action: 'approve' | 'reject' | 'revoke') {
    // Approve asks for a passkey or authenticator on its own.
    if (action === 'revoke' && !(await confirm({ title: 'Revoke access?', message: `${g.user_name || g.user_email} loses ${g.connector} access to ${g.target}.`, confirmLabel: 'Revoke', variant: 'danger' }))) return
    if (action === 'reject' && !(await confirm({ title: 'Reject request?', message: `${g.user_name || g.user_email} does not get ${g.connector} access to ${g.target}.`, confirmLabel: 'Reject', variant: 'danger' }))) return
    setBusy(g.id)
    const r = await fetch(`/api/controller/team/grants/${g.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) toast.error(d.error || 'Something went wrong.')
    else toast.success(action === 'approve' ? 'Access approved.' : action === 'reject' ? 'Request rejected.' : 'Access revoked.')
    // Reload first: it clears the banner, so the action's error goes up after it.
    await load()
    if (!r.ok) setError(d.error || 'Something went wrong.')
  }

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>Retry</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">Loading cloud access...</p>

  const rows = data.grants.filter(g => filter === 'all' || OPEN.includes(g.state))

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">An administrator approves each grant with a passkey or authenticator confirmation. Grants expire on their own (checked daily).</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter grants"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="flex items-center gap-2">
          <IconButton icon={RefreshCw} label="Refresh" onClick={load} />
          {canWrite && (
            <button type="button" className={btnPrimary} onClick={() => setRequesting(true)}>
              <Plus className="h-4 w-4" /> Request access
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {!rows.length ? (
        <EmptyState title="No cloud access grants" body="Request access for a member to AWS, Azure, GitHub or Tailscale." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                <th className="px-3 py-2">Member</th>
                <th className="px-3 py-2">Connector</th>
                <th className="px-3 py-2">Target</th>
                <th className="px-3 py-2">State</th>
                <th className="hidden px-3 py-2 md:table-cell">Expires</th>
                <th className="hidden px-3 py-2 lg:table-cell">Requested by</th>
                <th className="hidden px-3 py-2 lg:table-cell">Approved by</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(g => (
                <tr key={g.id} className="border-t border-border-default align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium text-foreground">{g.user_name || g.user_email}</div>
                    {g.user_name && <div className="text-xs text-foreground-muted">{g.user_email}</div>}
                  </td>
                  <td className="px-3 py-2 capitalize">{g.connector}</td>
                  <td className="px-3 py-2">
                    <div>{g.target}</div>
                    {g.reason && <div className="text-xs text-foreground-muted">{g.reason}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={g.state} map={STATE} />
                    {g.state === 'failed' && g.error && <div className="mt-1 max-w-xs text-xs text-red-600 dark:text-red-400">{g.error}</div>}
                  </td>
                  <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{day(g.expires_at)}</td>
                  <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{g.requested_by_email ?? '—'}</td>
                  <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">{g.approved_by_email ?? '—'}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      {canWrite && data.canApprove && (g.state === 'requested' || (g.state === 'failed' && !g.activated_at)) && (
                        <IconButton size="sm" icon={Check} variant="accent" label="Approve" busy={busy === g.id} onClick={() => act(g, 'approve')} />
                      )}
                      {canWrite && data.canApprove && g.state === 'requested' && <IconButton size="sm" icon={X} label="Reject" busy={busy === g.id} onClick={() => act(g, 'reject')} />}
                      {canWrite && REVOKABLE.includes(g.state) && <IconButton size="sm" icon={Undo2} variant="danger" label="Revoke" busy={busy === g.id} onClick={() => act(g, 'revoke')} />}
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
            toast.success('Access requested.')
            load()
          }}
        />
      )}
    </div>
  )
}

function RequestDialog({ connectors, onClose, onDone }: { connectors: ConnectorStatus[]; onClose: () => void; onDone: () => void }) {
  const [members, setMembers] = useState<MemberLite[]>([])
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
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
      .catch(() => setErr('Could not load members'))
  }, [])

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
    if (!r.ok) return setErr(d.error || 'Could not request access')
    onDone()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Request access"
      description="An administrator approves it before anything is granted."
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !member || !target} onClick={submit}>
            Request access
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Member">
          <div className="relative">
            <input
              className={fieldInputCls}
              aria-label="Member"
              placeholder="Search active members"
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
              <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
                {matches.length ? (
                  matches.map(m => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-secondary"
                        onClick={() => {
                          setMember(m)
                          setOpen(false)
                        }}
                      >
                        <span className="text-foreground">{m.name || m.email}</span>
                        {m.name && <span className="ml-2 text-xs text-foreground-muted">{m.email}</span>}
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="px-3 py-2 text-sm text-foreground-muted">No active members match.</li>
                )}
              </ul>
            )}
          </div>
        </FormField>
        <FormField label="Connector" hint={cur && !cur.configured ? 'Not configured: an administrator cannot approve this until it is set up.' : undefined}>
          <Select
            value={connector}
            onChange={v => {
              setConnector(v)
              setTarget('')
            }}
            options={connectors.map(c => ({ value: c.id, label: c.configured ? c.label : `${c.label} (Not configured)` }))}
            aria-label="Connector"
          />
        </FormField>
        <FormField label="Target">
          <Select value={target} onChange={setTarget} options={(cur?.targets ?? []).map(t => ({ value: t.id, label: t.label }))} placeholder="Choose a target" aria-label="Target" />
        </FormField>
        <FormField label="Expires" hint="Optional. Access is revoked on this date.">
          <DatePicker value={end} onChange={setEnd} clearable aria-label="Expiry date" />
        </FormField>
        <FormField label="Reason" hint="Optional">
          <TextArea value={reason} onChange={e => setReason(e.target.value)} rows={2} />
        </FormField>
        {err && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{err}</p>}
      </div>
    </Dialog>
  )
}
