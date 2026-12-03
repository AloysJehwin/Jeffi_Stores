'use client'

import { useCallback, useEffect, useState } from 'react'
import { LogOut, Pencil, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { PasskeyCancelled, createPasskey, defaultPasskeyName, passkeysSupported, postJson } from '@/lib/client/webauthn'
import { Card } from '@/components/admin/kit/layout'
import { Badge, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/kit/core'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { AREA_LABELS, CONTROLLER_AREAS, ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'

interface Passkey { id: string; name: string; created_at: string; last_used_at: string | null; backed_up: boolean; usableHere: boolean }
interface Session { id: string; created_at: string; last_seen_at: string | null; expires_at: string; user_agent: string | null; ip_address: string | null; methods: string[]; current: boolean }
interface Profile {
  user: { id: string; email: string; name: string; github_login: string | null; role: string; owner: boolean; onboarded_at: string | null; last_sign_in_at: string | null; access_expires_at: string | null; scopes?: string[]; customScopes?: boolean }
  passkeys: Passkey[]
  totp: { enabled: boolean; enrolledAt: string | null }
  recovery: { remaining: number }
  sessions: Session[]
  passkeysHere: boolean
}

const DANGER = 'inline-flex h-control items-center justify-center rounded-lg px-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 whitespace-nowrap'
const LINKBTN = 'text-xs font-medium text-foreground-secondary hover:text-foreground disabled:opacity-50'

// Writes that need a fresh confirmation get a 403 step_up_required; the layout's StepUpGuard intercepts fetch, asks and
// retries, so these only ever see the final response.
async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, credentials: 'include', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Request failed'), { status: res.status })
  return data as T
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export type AccountSection = 'profile' | 'security' | 'sessions'

/** What a member may do, area by area (read only). */
function Permissions({ scopes, custom, roleLabel }: { scopes: string[]; custom: boolean; roleLabel: string }) {
  const rows = CONTROLLER_AREAS.map(a => ({ a, level: scopes.includes(`${a}:write`) ? 'Read & write' : scopes.includes(`${a}:read`) ? 'Read' : null })).filter(r => r.level)
  return (
    <Card title="Permissions" hint={custom ? `Your own set, changed from the ${roleLabel} role by a team manager.` : `From your ${roleLabel} role. A team manager can change them.`}>
      <ul aria-label="Your permissions" className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(r => (
          <li key={r.a} className="flex items-center justify-between gap-3">
            <span className="text-foreground">{AREA_LABELS[r.a]}</span>
            <Badge tone={r.level === 'Read' ? undefined : 'green'}>{r.level}</Badge>
          </li>
        ))}
        {scopes.includes('access:approve') && (
          <li className="flex items-center justify-between gap-3">
            <span className="text-foreground">Approve cloud access</span>
            <Badge tone="green">Yes</Badge>
          </li>
        )}
      </ul>
      {!rows.length && <p className="text-sm text-foreground-muted">No access beyond Settings.</p>}
    </Card>
  )
}

/** The member's own sign-in settings; `section` shows one part of it (all of it when omitted). */
export default function AccountClient({ section }: { section?: AccountSection }) {
  const [data, setData] = useState<Profile | null>(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const toast = useActionToast()

  const [editName, setEditName] = useState<string | null>(null)
  const [editGithub, setEditGithub] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [passkeyName, setPasskeyName] = useState('')
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qr_data_url: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    try {
      const d = await call<Profile>('GET', '/api/controller/profile')
      setData(d)
      setLoadError('')
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load your profile')
    }
  }, [])

  useEffect(() => {
    load()
    setPasskeyName(defaultPasskeyName())
  }, [load])

  // One busy flag and error banner; a closed passkey prompt stays silent.
  const run = async (fn: () => Promise<string | void>, reload = true) => {
    setError('')
    setBusy(true)
    try {
      const msg = await fn()
      if (msg) toast.success(msg)
      if (reload) await load()
    } catch (e) {
      if (!(e instanceof PasskeyCancelled)) setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  if (loadError && !data) return <ErrorState body={loadError} />
  if (!data) return <p className="text-sm text-foreground-muted">Loading…</p>

  const { user, passkeys, totp, recovery, sessions } = data
  const roleLabel = ROLE_LABELS[user.role as ControllerRole] ?? user.role

  const saveName = () =>
    run(async () => {
      await call('PATCH', '/api/controller/profile', { name: (editName ?? '').trim() })
      setEditName(null)
      return 'Name saved.'
    })

  const saveGithub = () =>
    run(async () => {
      const githubLogin = (editGithub ?? '').trim()
      await call('PATCH', '/api/controller/profile', { githubLogin })
      setEditGithub(null)
      return githubLogin ? 'GitHub username saved.' : 'GitHub username removed.'
    })

  const addPasskey = () =>
    run(async () => {
      const { challengeId, options } = await postJson('/api/controller/profile/passkeys', {})
      const response = await createPasskey(options)
      await postJson('/api/controller/profile/passkeys', { challengeId, response, name: passkeyName.trim() || defaultPasskeyName() })
      return 'Passkey added.'
    })

  const renamePasskey = () =>
    run(async () => {
      await call('PATCH', `/api/controller/profile/passkeys/${renaming!.id}`, { name: renaming!.name.trim() })
      setRenaming(null)
    })

  const removePasskey = (id: string) =>
    run(async () => {
      await call('DELETE', `/api/controller/profile/passkeys/${id}`)
      return 'Passkey removed.'
    })

  const startTotp = () =>
    run(async () => {
      const d = await postJson('/api/controller/profile/totp', {})
      setTotpSetup({ secret: d.secret, qr_data_url: d.qr_data_url })
      setTotpCode('')
    }, false)

  const confirmTotp = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => {
      await postJson('/api/controller/profile/totp', { code: totpCode })
      setTotpSetup(null)
      return 'Authenticator app saved.'
    })
  }

  const removeTotp = () =>
    run(async () => {
      await call('DELETE', '/api/controller/profile/totp')
      return 'Authenticator app removed.'
    })

  const newCodes = () =>
    run(async () => {
      const d = await postJson('/api/controller/profile/recovery-codes', {})
      setCodes(d.recovery_codes ?? [])
      setCopied(false)
    })

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText((codes ?? []).join('\n'))
      setCopied(true)
    } catch {
      setError('Could not copy. Select the codes and copy them by hand.')
    }
  }

  const signOut = (id: string) =>
    run(async () => {
      const d = await call('DELETE', `/api/controller/profile/sessions/${id}`)
      if (d.signedOut) return void window.location.assign('/login')
      return 'Session signed out.'
    })

  const signOutMany = (includeThis: boolean) =>
    run(async () => {
      const d = await call('DELETE', '/api/controller/profile/sessions', includeThis ? { includeThis: true } : {})
      if (d.signedOut) return void window.location.assign('/login')
      return 'Other sessions signed out.'
    })

  const others = sessions.filter(s => !s.current).length
  const show = (x: AccountSection) => !section || section === x

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {show('profile') && (
      <>
      <Card title="Profile">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">Name</dt>
            <dd className="mt-1">
              {editName === null ? (
                <span className="flex items-center gap-2">
                  <span className="font-medium text-foreground break-words">{user.name || '-'}</span>
                  <button type="button" onClick={() => setEditName(user.name)} className={LINKBTN}>Edit</button>
                </span>
              ) : (
                <form onSubmit={e => { e.preventDefault(); saveName() }} className="flex flex-wrap items-center gap-2">
                  <input aria-label="Name" value={editName} onChange={e => setEditName(e.target.value)} maxLength={80} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                  <button type="submit" disabled={busy || !editName.trim()} className={btnPrimary}>Save</button>
                  <button type="button" onClick={() => setEditName(null)} className={LINKBTN}>Cancel</button>
                </form>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">GitHub username</dt>
            <dd className="mt-1">
              {editGithub === null ? (
                <span className="flex items-center gap-2">
                  <span className="font-medium text-foreground break-all">{user.github_login || '-'}</span>
                  <button type="button" onClick={() => setEditGithub(user.github_login ?? '')} className={LINKBTN}>Edit</button>
                </span>
              ) : (
                <form onSubmit={e => { e.preventDefault(); saveGithub() }} className="flex flex-wrap items-center gap-2">
                  <input aria-label="GitHub username" value={editGithub} onChange={e => setEditGithub(e.target.value)} maxLength={39} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                  <button type="submit" disabled={busy} className={btnPrimary}>Save</button>
                  <button type="button" onClick={() => setEditGithub(null)} className={LINKBTN}>Cancel</button>
                </form>
              )}
              <p className="mt-1 text-xs text-foreground-muted">Needed for GitHub access grants.</p>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">Email</dt>
            <dd className="mt-1 font-medium text-foreground break-all">{user.email}</dd>
            <dd className="mt-0.5 text-xs text-foreground-muted">Set when you were invited; it can&apos;t be changed here.</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">Role</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 font-medium text-foreground">
              {roleLabel}
              {user.owner && <Badge tone="blue">Bootstrap owner</Badge>}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">Access ends</dt>
            <dd className="mt-1 font-medium text-foreground">{user.access_expires_at ? when(user.access_expires_at) : 'No end date'}</dd>
          </div>
        </dl>
      </Card>
      <Permissions scopes={user.scopes ?? []} custom={!!user.customScopes} roleLabel={roleLabel} />
      </>
      )}

      {show('security') && (
      <>
      <Card title="Passkeys" hint="A passkey is needed for every sign-in. Keep at least one." action={
        <div className="flex flex-wrap items-center gap-2">
          {passkeysSupported() && <div className="w-48 max-w-full"><input aria-label="New passkey name" value={passkeyName} onChange={e => setPasskeyName(e.target.value)} maxLength={60} className={inputCls} /></div>}
          <button type="button" onClick={addPasskey} disabled={busy || !passkeysSupported()} className={btnPrimary}>Add a passkey</button>
        </div>
      }>
        {!passkeysSupported() && <p className="mb-3 text-xs text-foreground-muted">This browser can&apos;t create passkeys. Use one that can.</p>}
        {!passkeys.length ? (
          <p className="text-sm text-foreground-muted">No passkeys yet.</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {passkeys.map(p => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  {renaming?.id === p.id ? (
                    <form onSubmit={e => { e.preventDefault(); renamePasskey() }} className="flex flex-wrap items-center gap-2">
                      <input aria-label="Passkey name" value={renaming.name} onChange={e => setRenaming({ id: p.id, name: e.target.value })} maxLength={60} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                      <button type="submit" disabled={busy || !renaming.name.trim()} className={btnPrimary}>Save</button>
                      <button type="button" onClick={() => setRenaming(null)} className={LINKBTN}>Cancel</button>
                    </form>
                  ) : (
                    <>
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                        {p.name}
                        {p.backed_up && <Badge>Synced</Badge>}
                        {!p.usableHere && <Badge tone="amber">Not on this device</Badge>}
                      </p>
                      <p className="text-xs text-foreground-muted">Added {when(p.created_at)} · {p.last_used_at ? `last used ${when(p.last_used_at)}` : 'never used'}</p>
                    </>
                  )}
                </div>
                {renaming?.id !== p.id && (
                  <div className="flex items-center gap-2">
                    <IconButton size="sm" icon={Pencil} label="Rename" onClick={() => setRenaming({ id: p.id, name: p.name })} />
                    {confirm === `pk:${p.id}` ? (
                      <>
                        <button type="button" onClick={() => removePasskey(p.id)} disabled={busy} className={DANGER}>Confirm remove</button>
                        <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>Cancel</button>
                      </>
                    ) : (
                      <span title={passkeys.length <= 1 ? 'Your only passkey can’t be removed' : undefined}>
                        <IconButton size="sm" variant="danger" icon={Trash2} label="Remove" onClick={() => setConfirm(`pk:${p.id}`)} disabled={busy || passkeys.length <= 1} />
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Authenticator app" hint="An optional backup to your passkey.">
        {totpSetup ? (
          <form onSubmit={confirmTotp} className="space-y-4 max-w-sm">
            <p className="text-sm text-foreground-muted">Scan this code with your authenticator app, or type the key in by hand.{totp.enabled ? ' This replaces your current app.' : ''}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={totpSetup.qr_data_url} alt="Authenticator QR code" width={176} height={176} className="rounded-lg bg-white p-2" />
            <p className="text-xs text-foreground-muted">Key: <code className="font-mono text-foreground break-all select-all">{totpSetup.secret}</code></p>
            <input aria-label="Authenticator code" value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className={`${inputCls} tracking-widest`} />
            <div className="flex items-center gap-2">
              <button type="submit" disabled={busy || totpCode.length !== 6} className={btnPrimary}>Verify and save</button>
              <button type="button" onClick={() => setTotpSetup(null)} className={LINKBTN}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">
              {totp.enabled ? <>Set up{totp.enrolledAt ? ` on ${when(totp.enrolledAt)}` : ''}</> : <span className="text-foreground-muted">Not set up</span>}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={startTotp} disabled={busy} className={btnGhost}>{totp.enabled ? 'Replace authenticator app' : 'Set up authenticator app'}</button>
              {totp.enabled && (confirm === 'totp' ? (
                <>
                  <button type="button" onClick={removeTotp} disabled={busy} className={DANGER}>Confirm remove</button>
                  <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>Cancel</button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirm('totp')} disabled={busy} className={DANGER}>Remove</button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title="Recovery codes" hint="Each code works once if you lose your passkey and authenticator.">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground">{recovery.remaining} {recovery.remaining === 1 ? 'code' : 'codes'} left</p>
          <button type="button" onClick={newCodes} disabled={busy} className={btnGhost}>Make new codes</button>
        </div>
        {codes && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-amber-700 dark:text-amber-400">Save these now, they won&apos;t be shown again. Your previous codes no longer work.</p>
            <ul aria-label="New recovery codes" className="grid max-w-md grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface p-3 font-mono text-sm text-foreground">
              {codes.map(c => <li key={c} className="select-all">{c}</li>)}
            </ul>
            <div className="flex items-center gap-2">
              <button type="button" onClick={copyCodes} className={btnGhost}>{copied ? 'Copied' : 'Copy'}</button>
              <button type="button" onClick={() => download('jeffi-controller-recovery-codes.txt', codes.join('\n') + '\n')} className={btnGhost}>Download</button>
              <button type="button" onClick={() => setCodes(null)} className={LINKBTN}>Done</button>
            </div>
          </div>
        )}
      </Card>
      </>
      )}

      {show('sessions') && (
      <Card title="Sessions" action={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => signOutMany(false)} disabled={busy || !others} className={btnGhost}>Sign out other sessions</button>
          {confirm === 'everywhere' ? (
            <>
              <button type="button" onClick={() => signOutMany(true)} disabled={busy} className={DANGER}>Confirm sign out everywhere</button>
              <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>Cancel</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirm('everywhere')} disabled={busy} className={DANGER}>Sign out everywhere</button>
          )}
        </div>
      }>
        <ul className="divide-y divide-border-default">
          {sessions.map(s => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                  <span className="break-words">{s.user_agent || 'Unknown device'}</span>
                  {s.current && <Badge tone="green">This device</Badge>}
                </p>
                <p className="text-xs text-foreground-muted">
                  Last seen {when(s.last_seen_at ?? s.created_at)}{s.ip_address ? ` · ${s.ip_address}` : ''}{s.methods?.length ? ` · ${s.methods.join(', ').replace(/_/g, ' ')}` : ''}
                </p>
              </div>
              <IconButton size="sm" variant="danger" icon={LogOut} label="Sign out" onClick={() => signOut(s.id)} disabled={busy} />
            </li>
          ))}
        </ul>
      </Card>
      )}
    </div>
  )
}
