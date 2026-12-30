'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { KeyRound, LogOut, PenLine, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { ConfirmDialog, Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { CONTROLLER_ROLES, type ControllerRole } from '@/lib/controller-auth/roles'
import type { CredentialEntry, CredentialSet } from '@controller/lib/team-access/dev-credentials/catalog'
import type { DeviceRow } from '@controller/lib/team-access/dev-credentials/devices'
import { roleName, type Translate } from '../team-text'
import { useLiveRefresh } from '@/lib/client/live-refresh'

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
const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
const SET_KEY: Record<string, string> = {
  app: 'devCredentials.setLabels.app',
  messaging: 'devCredentials.setLabels.messaging',
  documents: 'devCredentials.setLabels.documents',
  'public-api': 'devCredentials.setLabels.publicApi',
  mobile: 'devCredentials.setLabels.mobile',
}
// i18n-keys: controller.console.devCredentials.setLabels.*
const setLabel = (t: Translate, s: CredentialSet) => (SET_KEY[s.set] ? t(SET_KEY[s.set]) : s.label)

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(url, { method, credentials: 'include', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, error: r.ok ? undefined : d.error || undefined }
}

export default function DevCredentialsClient({ userId, initial }: { userId: string; initial?: DevCredentialsData }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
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
    if (!r.ok) return setError(d.error || t('devCredentials.loadFailed'))
    setData(d)
  }, [t])

  useEffect(() => {
    if (!initial) load()
  }, [initial, load])
  // A live refresh replaces the data quietly; a failed answer keeps what is shown.
  useLiveRefresh(async () => {
    const r = await fetch(API, { credentials: 'include' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setData(d)
  })

  async function remove() {
    const target = deleting
    setDeleting(null)
    if (!target) return
    const r = await send(`${API}/${encodeURIComponent(target.name)}?set=${encodeURIComponent(target.set)}`, 'DELETE')
    if (r.ok) toast.success(t('devCredentials.deletedToast', { name: target.name }))
    else toast.error(r.error || t('devCredentials.somethingWentWrong'))
    load()
  }

  async function signOut(d: DeviceRow) {
    setBusy(d.id)
    const base = d.userId === userId ? '/api/controller/cli/devices' : '/api/controller/team/dev-devices'
    const r = await send(`${base}/${d.id}`, 'DELETE')
    setBusy(null)
    if (r.ok) toast.success(t('devCredentials.signedOutToast'))
    else toast.error(r.error || t('devCredentials.somethingWentWrong'))
    load()
  }

  if (error && !data) return <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={load}>{t('devCredentials.retry')}</button>} />
  if (!data) return <p className="text-sm text-foreground-muted">{t('devCredentials.loading')}</p>

  const { canWrite, canManage, role } = data
  const current = data.sets.find((s) => s.set === setId) ?? data.sets[0]
  const needle = search.trim().toUpperCase()
  const shown = current?.credentials.filter((c) => c.name.toUpperCase().includes(needle)) ?? []
  // The routes enforce the same rules.
  const mayRotate = (c: CredentialEntry) => canWrite && (canManage || (c.origin === 'added' && c.roles.includes(role)))
  const mayDelete = (c: CredentialEntry) => canWrite && c.origin !== 'platform' && (canManage || c.roles.includes(role))
  const when = (v: string | null) => (v ? f.date(v, WHEN) : '')
  const ORIGIN: StatusMap = {
    platform: { label: t('devCredentials.origin.platform'), tone: 'muted' },
    added: { label: t('devCredentials.origin.added'), tone: 'green' },
    override: { label: t('devCredentials.origin.override'), tone: 'amber' },
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="space-y-1 text-sm text-foreground-muted">
        <p>
          {t.rich('devCredentials.intro', {
            code: chunks => <code dir="ltr" className="rounded bg-surface-secondary px-1 py-0.5 text-xs">{chunks}</code>,
            command: 'node infra/scripts/team-env.mjs run -- <command>',
          })}
        </p>
      </div>

      {!data.enabled && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          {t('devCredentials.switchedOff')}
        </p>
      )}
      {data.enabled && !data.keyVault && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          {t('devCredentials.noKeyVault')}
        </p>
      )}

      {data.enabled && current && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl ariaLabel={t('devCredentials.credentialSet')} value={current.set} onChange={setSetId} options={data.sets.map((s) => ({ value: s.set, label: s.set }))} />
            <div className="flex flex-wrap items-center gap-2">
              <TextInput aria-label={t('devCredentials.searchNames')} placeholder={t('devCredentials.searchNames')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-48" />
              <IconButton icon={RefreshCw} label={t('devCredentials.refresh')} onClick={load} />
              {canWrite && (
                <button type="button" className={btnPrimary} disabled={!data.keyVault} onClick={() => setEditing({ set: current.set, entry: null })}>
                  <Plus className="h-4 w-4" /> {t('devCredentials.addCredential')}
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-foreground-muted">
            {t('devCredentials.nameCount', { label: setLabel(t, current), count: current.credentials.length })}
          </p>
          {current.error && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{current.error}</p>}

          {!shown.length ? (
            <EmptyState title={needle ? t('devCredentials.noNameMatches') : t('devCredentials.emptySet')} icon={<KeyRound className="h-5 w-5" />} />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-start text-xs text-foreground-muted">
                    <th className="px-3 py-2">{t('devCredentials.name')}</th>
                    <th className="px-3 py-2">{t('devCredentials.source')}</th>
                    <th className="hidden px-3 py-2 md:table-cell">{t('devCredentials.whoGetsIt')}</th>
                    <th className="hidden px-3 py-2 lg:table-cell">{t('devCredentials.lastUsed')}</th>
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
                      <td className="hidden px-3 py-2 text-foreground-muted md:table-cell">{c.roles.map((r) => roleName(t, r)).join(', ')}</td>
                      <td className="hidden px-3 py-2 text-foreground-muted lg:table-cell">
                        {c.lastUsedAt ? (
                          <>
                            <div>{c.lastUsedBy ?? t('devCredentials.removedMember')}</div>
                            <div className="text-xs">{[c.lastMachine, when(c.lastUsedAt)].filter(Boolean).join(', ')}</div>
                          </>
                        ) : (
                          t('devCredentials.notYet')
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          {mayRotate(c) && <IconButton size="sm" icon={PenLine} label={t('devCredentials.replaceValueOf', { name: c.name })} disabled={!data.keyVault} onClick={() => setEditing({ set: current.set, entry: c })} />}
                          {canManage && <IconButton size="sm" icon={Users} label={t('devCredentials.whoGets', { name: c.name })} onClick={() => setSharing({ set: current.set, entry: c })} />}
                          {mayDelete(c) && <IconButton size="sm" icon={Trash2} variant="danger" label={t('devCredentials.deleteName', { name: c.name })} onClick={() => setDeleting({ set: current.set, name: c.name })} />}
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
        <h2 className="text-sm font-semibold text-foreground">{t('devCredentials.terminals')}</h2>
        {!data.devices.length ? (
          <EmptyState title={t('devCredentials.noTerminals')} />
        ) : (
          <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
            {data.devices.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="break-all font-medium text-foreground">{d.machine}</div>
                  <div className="break-words text-xs text-foreground-muted">{[d.email, d.os, d.ip].filter(Boolean).join(', ')}</div>
                  <div className="text-xs text-foreground-muted">
                    {d.lastUsedAt
                      ? t('devCredentials.signedInUsed', { created: when(d.createdAt), expires: when(d.expiresAt), used: when(d.lastUsedAt) })
                      : t('devCredentials.signedIn', { created: when(d.createdAt), expires: when(d.expiresAt) })}
                  </div>
                </div>
                {(d.userId === userId || canManage) && <IconButton size="sm" icon={LogOut} variant="danger" label={t('devCredentials.signOutMachine', { machine: d.machine })} busy={busy === d.id} onClick={() => signOut(d)} />}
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
            toast.success(t('devCredentials.savedNextRun', { name }))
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
            toast.success(t('devCredentials.savedToast'))
            load()
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        variant="danger"
        title={t('devCredentials.deleteTitle')}
        message={t('devCredentials.deleteMessage', { name: deleting?.name ?? '' })}
        onClose={(ok) => (ok ? remove() : setDeleting(null))}
      />
    </div>
  )
}

function RoleChecks({ value, onChange }: { value: ControllerRole[]; onChange: (v: ControllerRole[]) => void }) {
  const t = useTranslations('controller.console')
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
          {roleName(t, r)}
        </label>
      ))}
    </div>
  )
}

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
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
    if (!r.ok) return setError(r.error || t('devCredentials.somethingWentWrong'))
    setValue('')
    onDone(name)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry ? t('devCredentials.replaceTitle', { name: entry.name }) : t('devCredentials.addTitle')}
      description={t('devCredentials.valueDialogDescription')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>{tc('actions.cancel')}</button>
          <button type="button" className={btnPrimary} disabled={busy || !name || !value} onClick={save}>{busy ? tc('status.saving') : tc('actions.save')}</button>
        </>
      }
    >
      <div className="space-y-4">
        {!entry && (
          <>
            <FormField label={t('devCredentials.set')}>
              <AdminSelect value={set} onChange={setSet} ariaLabel={t('devCredentials.set')} options={sets.map((s) => ({ value: s.set as string, label: setLabel(t, s) }))} />
            </FormField>
            <FormField label={t('devCredentials.name')} htmlFor="dev-cred-name" hint={t('devCredentials.nameHint')}>
              <TextInput id="dev-cred-name" autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} />
            </FormField>
          </>
        )}
        <FormField label={t('devCredentials.value')} htmlFor="dev-cred-value" hint={t('devCredentials.valueHint')}>
          {lines > 1 ? (
            <div className="flex items-center justify-between gap-3 text-sm text-foreground">
              <span>{t('devCredentials.linesReady', { count: lines })}</span>
              <button type="button" className={btnGhost} onClick={() => setValue('')}>{tc('actions.clear')}</button>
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
          <FormField label={t('devCredentials.whoGetsIt')} hint={t('devCredentials.rolesHint')}>
            <RoleChecks value={roles ?? entry?.roles ?? DEFAULT_ROLES} onChange={setRoles} />
          </FormField>
        )}
        {error && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}

function RolesDialog({ set, entry, onClose, onDone }: { set: string; entry: CredentialEntry; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [roles, setRoles] = useState<ControllerRole[]>(entry.roles)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    const r = await send(`${API}/${encodeURIComponent(entry.name)}`, 'PATCH', { set, roles })
    setBusy(false)
    if (!r.ok) return setError(r.error || t('devCredentials.somethingWentWrong'))
    onDone()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={<span className="break-all">{t('devCredentials.whoGets', { name: entry.name })}</span>}
      description={t('devCredentials.rolesHint')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>{tc('actions.cancel')}</button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={save}>{busy ? tc('status.saving') : tc('actions.save')}</button>
        </>
      }
    >
      <RoleChecks value={roles} onChange={setRoles} />
      {error && <p role="alert" className="mt-3 break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
    </Dialog>
  )
}
