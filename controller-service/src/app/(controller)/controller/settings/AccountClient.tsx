'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { LogOut, Pencil, Trash2, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { PasskeyCancelled, createPasskey, defaultPasskeyName, passkeysSupported, postJson } from '@/lib/client/webauthn'
import { Card } from '@/components/admin/kit/layout'
import { Badge, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { AREA_LABELS, CONTROLLER_AREAS, ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'
import { clientError } from '@controller/components/controller/client-errors'
import Ltr from '@/components/ui/Ltr'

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

const DANGER = 'inline-flex h-control max-md:h-11 items-center justify-center rounded-lg px-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 whitespace-nowrap'
const LINKBTN = 'text-xs font-medium text-foreground-secondary hover:text-foreground disabled:opacity-50 max-md:min-h-11 max-md:px-2'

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

// i18n-keys: controller.console.roles.*
// i18n-keys: controller.console.areas.*
// i18n-keys: controller.console.account.methods.*
const METHODS: Record<string, string> = {
  email_otp: 'account.methods.emailOtp',
  google: 'account.methods.google',
  passkey: 'account.methods.passkey',
  totp: 'account.methods.totp',
  recovery_code: 'account.methods.recoveryCode',
}

/** What a member may do, area by area (read only). */
function Permissions({ scopes, custom, roleLabel }: { scopes: string[]; custom: boolean; roleLabel: string }) {
  const t = useTranslations('controller.console')
  const rows = CONTROLLER_AREAS.map(a => ({ a, level: scopes.includes(`${a}:write`) ? 'write' : scopes.includes(`${a}:read`) ? 'read' : null })).filter(r => r.level)
  return (
    <Card title={t('account.permissions.title')} hint={custom ? t('account.permissions.custom', { role: roleLabel }) : t('account.permissions.fromRole', { role: roleLabel })}>
      <ul aria-label={t('account.permissions.listLabel')} className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(r => (
          <li key={r.a} className="flex items-center justify-between gap-3">
            <span className="text-foreground">{t.has(`areas.${r.a}`) ? t(`areas.${r.a}`) : AREA_LABELS[r.a]}</span>
            <Badge tone={r.level === 'read' ? undefined : 'green'}>{r.level === 'read' ? t('account.permissions.read') : t('account.permissions.readWrite')}</Badge>
          </li>
        ))}
        {scopes.includes('access:approve') && (
          <li className="flex items-center justify-between gap-3">
            <span className="text-foreground">{t('account.permissions.approveAccess')}</span>
            <Badge tone="green">{t('account.permissions.yes')}</Badge>
          </li>
        )}
      </ul>
      {!rows.length && <p className="text-sm text-foreground-muted">{t('account.permissions.none')}</p>}
    </Card>
  )
}

/** The member's own sign-in settings; `section` shows one part of it (all of it when omitted). */
export default function AccountClient({ section }: { section?: AccountSection }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const when = (v: string) => f.date(v, { dateStyle: 'medium', timeStyle: 'short' })
  const shown = (message: string) => clientError(t, message)
  const methodName = (m: string) => (METHODS[m] ? t(METHODS[m]) : m.replace(/_/g, ' '))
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
      setLoadError(e instanceof Error ? e.message : t('account.loadError'))
    }
  }, [t])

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
      if (!(e instanceof PasskeyCancelled)) setError(e instanceof Error ? e.message : t('account.failed'))
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  if (loadError && !data) return <ErrorState body={shown(loadError)} />
  if (!data) return <p className="text-sm text-foreground-muted">{t('account.loading')}</p>

  const { user, passkeys, totp, recovery, sessions } = data
  const roleLabel = t.has(`roles.${user.role}`) ? t(`roles.${user.role}`) : ROLE_LABELS[user.role as ControllerRole] ?? user.role

  const saveName = () =>
    run(async () => {
      await call('PATCH', '/api/controller/profile', { name: (editName ?? '').trim() })
      setEditName(null)
      return t('account.toast.nameSaved')
    })

  const saveGithub = () =>
    run(async () => {
      const githubLogin = (editGithub ?? '').trim()
      await call('PATCH', '/api/controller/profile', { githubLogin })
      setEditGithub(null)
      return githubLogin ? t('account.toast.githubSaved') : t('account.toast.githubRemoved')
    })

  const addPasskey = () =>
    run(async () => {
      const { challengeId, options } = await postJson('/api/controller/profile/passkeys', {})
      const response = await createPasskey(options)
      await postJson('/api/controller/profile/passkeys', { challengeId, response, name: passkeyName.trim() || defaultPasskeyName() })
      return t('account.toast.passkeyAdded')
    })

  const renamePasskey = () =>
    run(async () => {
      await call('PATCH', `/api/controller/profile/passkeys/${renaming!.id}`, { name: renaming!.name.trim() })
      setRenaming(null)
    })

  const removePasskey = (id: string) =>
    run(async () => {
      await call('DELETE', `/api/controller/profile/passkeys/${id}`)
      return t('account.toast.passkeyRemoved')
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
      return t('account.toast.totpSaved')
    })
  }

  const removeTotp = () =>
    run(async () => {
      await call('DELETE', '/api/controller/profile/totp')
      return t('account.toast.totpRemoved')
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
      setError(t('account.recovery.copyFailed'))
    }
  }

  const signOut = (id: string) =>
    run(async () => {
      const d = await call('DELETE', `/api/controller/profile/sessions/${id}`)
      if (d.signedOut) return void window.location.assign('/login')
      return t('account.toast.sessionSignedOut')
    })

  const signOutMany = (includeThis: boolean) =>
    run(async () => {
      const d = await call('DELETE', '/api/controller/profile/sessions', includeThis ? { includeThis: true } : {})
      if (d.signedOut) return void window.location.assign('/login')
      return t('account.toast.othersSignedOut')
    })

  const others = sessions.filter(s => !s.current).length
  const show = (x: AccountSection) => !section || section === x

  return (
    <div className="space-y-5 max-md:space-y-4">
      {error && (
        <div role="alert" className="break-words rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
          {shown(error)}
        </div>
      )}

      {show('profile') && (
      <>
      <Card title={t('account.profile.title')}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">{t('account.profile.name')}</dt>
            <dd className="mt-1">
              {editName === null ? (
                <span className="flex items-center gap-2">
                  <span className="min-w-0 break-words font-medium text-foreground">{user.name || '-'}</span>
                  <IconButton size="sm" icon={Pencil} label={tc('actions.edit')} onClick={() => setEditName(user.name)} />
                </span>
              ) : (
                <form onSubmit={e => { e.preventDefault(); saveName() }} className="flex flex-wrap items-center gap-2">
                  <input aria-label={t('account.profile.name')} value={editName} onChange={e => setEditName(e.target.value)} maxLength={80} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                  <button type="submit" disabled={busy || !editName.trim()} className={btnPrimary}>{tc('actions.save')}</button>
                  <IconButton size="sm" icon={X} label={tc('actions.cancel')} onClick={() => setEditName(null)} />
                </form>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">{t('account.profile.github')}</dt>
            <dd className="mt-1">
              {editGithub === null ? (
                <span className="flex items-center gap-2">
                  <span className="font-medium text-foreground break-all">{user.github_login || '-'}</span>
                  <IconButton size="sm" icon={Pencil} label={tc('actions.edit')} onClick={() => setEditGithub(user.github_login ?? '')} />
                </span>
              ) : (
                <form onSubmit={e => { e.preventDefault(); saveGithub() }} className="flex flex-wrap items-center gap-2">
                  <input aria-label={t('account.profile.github')} value={editGithub} onChange={e => setEditGithub(e.target.value)} maxLength={39} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                  <button type="submit" disabled={busy} className={btnPrimary}>{tc('actions.save')}</button>
                  <IconButton size="sm" icon={X} label={tc('actions.cancel')} onClick={() => setEditGithub(null)} />
                </form>
              )}
              <p className="mt-1 text-xs text-foreground-muted">{t('account.profile.githubHint')}</p>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">{t('account.profile.email')}</dt>
            <dd className="mt-1 font-medium text-foreground break-all"><Ltr>{user.email}</Ltr></dd>
            <dd className="mt-0.5 text-xs text-foreground-muted">{t('account.profile.emailHint')}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">{t('account.profile.role')}</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 font-medium text-foreground">
              {roleLabel}
              {user.owner && <Badge tone="blue">{t('account.profile.bootstrapOwner')}</Badge>}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-foreground-muted">{t('account.profile.accessEnds')}</dt>
            <dd className="mt-1 font-medium text-foreground">{user.access_expires_at ? when(user.access_expires_at) : t('account.profile.noEndDate')}</dd>
          </div>
        </dl>
      </Card>
      <Permissions scopes={user.scopes ?? []} custom={!!user.customScopes} roleLabel={roleLabel} />
      </>
      )}

      {show('security') && (
      <>
      <Card title={t('account.passkeys.title')} hint={t('account.passkeys.hint')} action={
        <div className="flex flex-wrap items-center gap-2">
          {passkeysSupported() && <div className="w-48 max-w-full"><input aria-label={t('account.passkeys.newName')} value={passkeyName} onChange={e => setPasskeyName(e.target.value)} maxLength={60} className={inputCls} /></div>}
          <button type="button" onClick={addPasskey} disabled={busy || !passkeysSupported()} className={btnPrimary}>{t('account.passkeys.add')}</button>
        </div>
      }>
        {!passkeysSupported() && <p className="mb-3 text-xs text-foreground-muted">{t('account.passkeys.unsupported')}</p>}
        {!passkeys.length ? (
          <p className="text-sm text-foreground-muted">{t('account.passkeys.empty')}</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {passkeys.map(p => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  {renaming?.id === p.id ? (
                    <form onSubmit={e => { e.preventDefault(); renamePasskey() }} className="flex flex-wrap items-center gap-2">
                      <input aria-label={t('account.passkeys.name')} value={renaming.name} onChange={e => setRenaming({ id: p.id, name: e.target.value })} maxLength={60} autoFocus className={`${inputCls} min-w-0 flex-1 basis-40`} />
                      <button type="submit" disabled={busy || !renaming.name.trim()} className={btnPrimary}>{tc('actions.save')}</button>
                      <IconButton size="sm" icon={X} label={tc('actions.cancel')} onClick={() => setRenaming(null)} />
                    </form>
                  ) : (
                    <>
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                        <span className="min-w-0 break-words">{p.name}</span>
                        {p.backed_up && <Badge>{t('account.passkeys.synced')}</Badge>}
                        {!p.usableHere && <Badge tone="amber">{t('account.passkeys.notHere')}</Badge>}
                      </p>
                      <p className="text-xs text-foreground-muted">{p.last_used_at ? t('account.passkeys.addedUsed', { added: when(p.created_at), used: when(p.last_used_at) }) : t('account.passkeys.addedNeverUsed', { added: when(p.created_at) })}</p>
                    </>
                  )}
                </div>
                {renaming?.id !== p.id && (
                  <div className="flex items-center gap-2">
                    <IconButton size="sm" icon={Pencil} label={t('account.passkeys.rename')} onClick={() => setRenaming({ id: p.id, name: p.name })} />
                    {confirm === `pk:${p.id}` ? (
                      <>
                        <button type="button" onClick={() => removePasskey(p.id)} disabled={busy} className={DANGER}>{t('account.confirmRemove')}</button>
                        <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>{tc('actions.cancel')}</button>
                      </>
                    ) : (
                      <span title={passkeys.length <= 1 ? t('account.passkeys.onlyOne') : undefined}>
                        <IconButton size="sm" variant="danger" icon={Trash2} label={tc('actions.remove')} onClick={() => setConfirm(`pk:${p.id}`)} disabled={busy || passkeys.length <= 1} />
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('account.totp.title')} hint={t('account.totp.hint')}>
        {totpSetup ? (
          <form onSubmit={confirmTotp} className="space-y-4 max-w-sm">
            <p className="text-sm text-foreground-muted">{totp.enabled ? t('account.totp.scanReplace') : t('account.totp.scan')}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={totpSetup.qr_data_url} alt={t('account.totp.qrAlt')} width={176} height={176} className="rounded-lg bg-white p-2" />
            <p className="text-xs text-foreground-muted">{t.rich('account.totp.key', { secret: totpSetup.secret, code: chunks => <code className="font-mono text-foreground break-all select-all">{chunks}</code> })}</p>
            <input aria-label={t('account.totp.code')} value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className={`${inputCls} tracking-widest`} />
            <div className="flex items-center gap-2">
              <button type="submit" disabled={busy || totpCode.length !== 6} className={btnPrimary}>{t('account.totp.verify')}</button>
              <button type="button" onClick={() => setTotpSetup(null)} className={LINKBTN}>{tc('actions.cancel')}</button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">
              {totp.enabled ? <>{totp.enrolledAt ? t('account.totp.setUpOn', { date: when(totp.enrolledAt) }) : t('account.totp.setUp')}</> : <span className="text-foreground-muted">{t('account.totp.notSetUp')}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={startTotp} disabled={busy} className={btnGhost}>{totp.enabled ? t('account.totp.replace') : t('account.totp.start')}</button>
              {totp.enabled && (confirm === 'totp' ? (
                <>
                  <button type="button" onClick={removeTotp} disabled={busy} className={DANGER}>{t('account.confirmRemove')}</button>
                  <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>{tc('actions.cancel')}</button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirm('totp')} disabled={busy} className={DANGER}>{tc('actions.remove')}</button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title={t('account.recovery.title')} hint={t('account.recovery.hint')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground">{t('account.recovery.left', { count: recovery.remaining })}</p>
          <button type="button" onClick={newCodes} disabled={busy} className={btnGhost}>{t('account.recovery.make')}</button>
        </div>
        {codes && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-amber-700 dark:text-amber-400">{t('account.recovery.saveNow')}</p>
            <ul aria-label={t('account.recovery.listLabel')} className="grid max-w-md grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface p-3 font-mono text-sm text-foreground">
              {codes.map(c => <li key={c} className="select-all">{c}</li>)}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={copyCodes} className={btnGhost}>{copied ? t('account.recovery.copied') : t('account.recovery.copy')}</button>
              <button type="button" onClick={() => download('jeffi-controller-recovery-codes.txt', codes.join('\n') + '\n')} className={btnGhost}>{t('account.recovery.download')}</button>
              <button type="button" onClick={() => setCodes(null)} className={LINKBTN}>{t('account.recovery.done')}</button>
            </div>
          </div>
        )}
      </Card>
      </>
      )}

      {show('sessions') && (
      <Card title={t('account.sessions.title')} action={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => signOutMany(false)} disabled={busy || !others} className={btnGhost}>{t('account.sessions.signOutOthers')}</button>
          {confirm === 'everywhere' ? (
            <>
              <button type="button" onClick={() => signOutMany(true)} disabled={busy} className={DANGER}>{t('account.sessions.confirmEverywhere')}</button>
              <button type="button" onClick={() => setConfirm(null)} className={LINKBTN}>{tc('actions.cancel')}</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirm('everywhere')} disabled={busy} className={DANGER}>{t('account.sessions.everywhere')}</button>
          )}
        </div>
      }>
        <ul className="divide-y divide-border-default">
          {sessions.map(s => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                  <span className="min-w-0 break-words">{s.user_agent || t('account.sessions.unknownDevice')}</span>
                  {s.current && <Badge tone="green">{t('account.sessions.thisDevice')}</Badge>}
                </p>
                <p className="text-xs text-foreground-muted">
                  {t('account.sessions.lastSeen', { date: when(s.last_seen_at ?? s.created_at) })}{s.ip_address ? ` · ${s.ip_address}` : ''}{s.methods?.length ? ` · ${s.methods.map(methodName).join(', ')}` : ''}
                </p>
              </div>
              <IconButton size="sm" variant="danger" icon={LogOut} label={t('account.sessions.signOut')} onClick={() => signOut(s.id)} disabled={busy} />
            </li>
          ))}
        </ul>
      </Card>
      )}
    </div>
  )
}
