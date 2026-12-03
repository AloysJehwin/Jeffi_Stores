'use client'

import { useCallback, useEffect, useState } from 'react'
import { KeyRound, LogOut, PenLine, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import Select from '@/components/ui/Select'
import { ConfirmDialog, Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { CONTROLLER_ROLES, ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'
import type { CredentialEntry, CredentialSet } from '@controller/lib/team-access/dev-credentials/catalog'
import type { DeviceRow } from '@controller/lib/team-access/dev-credentials/devices'

export interface DevCredentialsData {
  enabled: boolean
  keyVault: boolean
  canWrite: boolean
  canManage: boolean
  role: ControllerRole
  sets: CredentialSet[]
  devices: DeviceRow[]
}

const API = '/api/controller/team/dev-credentials'
const DEFAULT_ROLES: ControllerRole[] = ['administrator', 'manager', 'developer']
const ORIGIN: StatusMap = {
  platform: { label: 'Platform', tone: 'muted' },
  added: { label: 'Added', tone: 'green' },
  override: { label: 'Replaced', tone: 'amber' },
}

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null)

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(url, { method, credentials: 'include', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, error: r.ok ? undefined : d.error || 'Something went wrong.' }
}

export default function DevCredentialsClient({ userId, initial }: { userId: string; initial?: DevCredentialsData }) {
  const [data, setData] = useState<DevCredentialsData | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [setId, setSetId] = useState('app')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<{ set: string; entry: CredentialEntry | null } | null>(null)
  const [sharing, setSharing] = useState<{ set: string; entry: CredentialEntry } | null>(null)
  const [deleting, setDeleting] = useState<{ set: string; name: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch(API, { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setError(d.error || 'Could not load dev credentials')
    setData(d)
  }, [])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])

  async function remove() {
    const target = deleting
    setDeleting(null)
    if (!target) return
    const r = await send(`${API}/${encodeURIComponent(target.name)}?set=${encodeURIComponent(target.set)}`, 'DELETE')
    if (r.ok) toast.success(`${target.name} deleted.`)
    else toast.error(r.error!)
    load()
  }

  async function signOut(d: DeviceRow) {
    setBusy(d.id)
    const base = d.userId === userId ? '/api/controller/cli/devices' : '/api/controller/team/dev-devices'
    const r = await send(`${base}/${d.id}`, 'DELETE')
    setBusy(null)
    if (r.ok) toast.success('Terminal signed out.')
    else toast.error(r.error!)
    load()
  }

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>Retry</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">Loading dev credentials...</p>

  const { canWrite, canManage, role } = data
  const current = data.sets.find((s) => s.set === setId) ?? data.sets[0]
  const needle = search.trim().toUpperCase()
  const shown = current?.credentials.filter((c) => c.name.toUpperCase().includes(needle)) ?? []
  // The routes enforce the same rules.
  const mayRotate = (c: CredentialEntry) => canWrite && (canManage || (c.origin === 'added' && c.roles.includes(role)))
  const mayDelete = (c: CredentialEntry) => canWrite && c.origin !== 'platform' && (canManage || c.roles.includes(role))

  return (
    <div className="space-y-5">
      <div className="space-y-1 text-sm text-foreground-muted">
        <p>
          Run <code className="rounded bg-surface-secondary px-1 py-0.5 text-xs">node scripts/team-env.mjs run -- &lt;command&gt;</code> and approve the terminal when asked. Values go into
          that command&apos;s environment only. Development credentials only: nothing here reaches production.
        </p>
      </div>

      {!data.enabled && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          Dev credentials are switched off on this controller. Terminals can&apos;t sign in or fetch anything.
        </p>
      )}
      {data.enabled && !data.keyVault && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          Azure Key Vault is not configured here, so credentials can&apos;t be added or replaced.
        </p>
      )}

      {data.enabled && current && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl ariaLabel="Credential set" value={current.set} onChange={setSetId} options={data.sets.map((s) => ({ value: s.set, label: s.set }))} />
            <div className="flex flex-wrap items-center gap-2">
              <TextInput aria-label="Search names" placeholder="Search names" value={search} onChange={(e) => setSearch(e.target.value)} className="w-48" />
              <IconButton icon={RefreshCw} label="Refresh" onClick={load} />
              {canWrite && (
                <button type="button" className={btnPrimary} disabled={!data.keyVault} onClick={() => setEditing({ set: current.set, entry: null })}>
                  <Plus className="h-4 w-4" /> Add credential
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-foreground-muted">
            {current.label}: {current.credentials.length} {current.credentials.length === 1 ? 'name' : 'names'}
          </p>
          {current.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{current.error}</p>}

          {!shown.length ? (
            <EmptyState title={needle ? 'No name matches' : 'No credentials in this set'} icon={<KeyRound className="h-5 w-5" />} />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="hidden px-3 py-2 md:table-cell">Who gets it</th>
                    <th className="hidden px-3 py-2 lg:table-cell">Last used</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.name} className="border-t border-border-default align-top">
                      <td className="break-all px-3 py-2 font-mono text-xs text-foreground">{c.name}</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={c.origin} map={ORIGIN} />
                        {c.updatedBy && <div className="mt-1 text-xs text-foreground-muted">{c.updatedBy}, {when(c.updatedAt)}</div>}
                      </td>
                      <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{c.roles.map((r) => ROLE_LABELS[r]).join(', ')}</td>
                      <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">
                        {c.lastUsedAt ? (
                          <>
                            <div>{c.lastUsedBy ?? 'Removed member'}</div>
                            <div className="text-xs">{[c.lastMachine, when(c.lastUsedAt)].filter(Boolean).join(', ')}</div>
                          </>
                        ) : (
                          'Not yet'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          {mayRotate(c) && <IconButton size="sm" icon={PenLine} label={`Replace value of ${c.name}`} disabled={!data.keyVault} onClick={() => setEditing({ set: current.set, entry: c })} />}
                          {canManage && <IconButton size="sm" icon={Users} label={`Who gets ${c.name}`} onClick={() => setSharing({ set: current.set, entry: c })} />}
                          {mayDelete(c) && <IconButton size="sm" icon={Trash2} variant="danger" label={`Delete ${c.name}`} onClick={() => setDeleting({ set: current.set, name: c.name })} />}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Signed-in terminals</h2>
        {!data.devices.length ? (
          <EmptyState title="No terminal is signed in" />
        ) : (
          <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
            {data.devices.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="break-all font-medium text-foreground">{d.machine}</div>
                  <div className="text-xs text-foreground-muted">{[d.email, d.os, d.ip].filter(Boolean).join(', ')}</div>
                  <div className="text-xs text-foreground-muted">
                    Signed in {when(d.createdAt)}, expires {when(d.expiresAt)}
                    {d.lastUsedAt ? `, last used ${when(d.lastUsedAt)}` : ''}
                  </div>
                </div>
                {(d.userId === userId || canManage) && <IconButton size="sm" icon={LogOut} variant="danger" label={`Sign out ${d.machine}`} busy={busy === d.id} onClick={() => signOut(d)} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing && (
        <ValueDialog
          set={editing.set}
          entry={editing.entry}
          sets={data.sets}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onDone={(name) => {
            setEditing(null)
            toast.success(`${name} saved. The next run gets it.`)
            load()
          }}
        />
      )}
      {sharing && (
        <RolesDialog
          set={sharing.set}
          entry={sharing.entry}
          onClose={() => setSharing(null)}
          onDone={() => {
            setSharing(null)
            toast.success('Saved.')
            load()
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        variant="danger"
        title="Delete this credential?"
        message={`${deleting?.name} is removed from both secret stores. If the platform has a value under the same name, that one applies again.`}
        onClose={(ok) => (ok ? remove() : setDeleting(null))}
      />
    </div>
  )
}

function RoleChecks({ value, onChange }: { value: ControllerRole[]; onChange: (v: ControllerRole[]) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {CONTROLLER_ROLES.map((r) => (
        <label key={r} className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={r === 'administrator' || value.includes(r)}
            disabled={r === 'administrator'}
            onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))}
          />
          {ROLE_LABELS[r]}
        </label>
      ))}
    </div>
  )
}

const ROLES_HINT = 'A role also needs Dev credentials in its permissions. Administrators always have every credential.'

/** The value is typed or pasted once, sent, and forgotten: it is never rendered. */
function ValueDialog({
  set: initialSet,
  entry,
  sets,
  canManage,
  onClose,
  onDone,
}: {
  set: string
  entry: CredentialEntry | null
  sets: CredentialSet[]
  canManage: boolean
  onClose: () => void
  onDone: (name: string) => void
}) {
  const [set, setSet] = useState(initialSet)
  const [name, setName] = useState(entry?.name ?? '')
  const [value, setValue] = useState('')
  const [roles, setRoles] = useState<ControllerRole[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lines = value.split('\n').length

  async function save() {
    setBusy(true)
    setError(null)
    const r = await send(API, 'POST', { set, name, value, ...(roles ? { roles } : {}) })
    setBusy(false)
    if (!r.ok) return setError(r.error!)
    setValue('')
    onDone(name)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry ? `Replace ${entry.name}` : 'Add a dev credential'}
      description="Saved to AWS Secrets Manager and Azure Key Vault. It can be replaced, never read back here."
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          <button type="button" className={btnPrimary} disabled={busy || !name || !value} onClick={save}>{busy ? 'Saving...' : 'Save'}</button>
        </>
      }
    >
      <div className="space-y-4">
        {!entry && (
          <>
            <FormField label="Set">
              <Select value={set} onChange={setSet} aria-label="Set" options={sets.map((s) => ({ value: s.set as string, label: s.label }))} />
            </FormField>
            <FormField label="Name" htmlFor="dev-cred-name" hint="The environment variable, in capitals, e.g. PEXELS_API_KEY.">
              <TextInput id="dev-cred-name" autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} />
            </FormField>
          </>
        )}
        <FormField label="Value" htmlFor="dev-cred-value" hint="Development values only, never a production key.">
          {lines > 1 ? (
            <div className="flex items-center justify-between gap-3 text-sm text-foreground">
              <span>A {lines}-line value is ready.</span>
              <button type="button" className={btnGhost} onClick={() => setValue('')}>Clear</button>
            </div>
          ) : (
            <input
              id="dev-cred-value"
              type="password"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              className={fieldInputCls}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              // A one-line input would drop a pasted key's line breaks.
              onPaste={(e) => {
                const text = e.clipboardData.getData('text').replace(/\r\n/g, '\n').replace(/\n+$/, '')
                if (!text.includes('\n')) return
                e.preventDefault()
                setValue(text)
              }}
            />
          )}
        </FormField>
        {canManage && (
          <FormField label="Who gets it" hint={ROLES_HINT}>
            <RoleChecks value={roles ?? entry?.roles ?? DEFAULT_ROLES} onChange={setRoles} />
          </FormField>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}

function RolesDialog({ set, entry, onClose, onDone }: { set: string; entry: CredentialEntry; onClose: () => void; onDone: () => void }) {
  const [roles, setRoles] = useState<ControllerRole[]>(entry.roles)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    const r = await send(`${API}/${encodeURIComponent(entry.name)}`, 'PATCH', { set, roles })
    setBusy(false)
    if (!r.ok) return setError(r.error!)
    onDone()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Who gets ${entry.name}`}
      description={ROLES_HINT}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save'}</button>
        </>
      }
    >
      <RoleChecks value={roles} onChange={setRoles} />
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </Dialog>
  )
}
