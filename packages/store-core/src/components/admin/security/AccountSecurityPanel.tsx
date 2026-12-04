'use client'

import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import Toggle from '@/components/ui/Toggle'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import { Banner, Card, EmptyState, ErrorState, FormButton, FormSkeleton, TextInput, when } from '@/components/admin/kit'
import { createPasskey, defaultPasskeyName, PasskeyCancelled } from '@/lib/client/webauthn'
import { FACTOR_LABELS, STEP_UP_LABELS, type AuthPolicy, type FactorMethod, type SecondFactor } from '@/lib/auth/factors'

interface PasskeyItem {
  id: string
  name: string
  created_at: string
  last_used_at: string | null
  device_type: string | null
  backed_up: boolean
  usableHere: boolean
}

interface Overview {
  methods: {
    passkey: { passkeys: PasskeyItem[] }
    totp: { enabled: boolean; enrolledAt: string | null }
    phone: { verified: boolean; number: string | null; on: boolean }
    email_otp: { address: string | null; on: boolean }
    recovery_code: { remaining: number }
  }
  order: SecondFactor[]
  policy: AuthPolicy
  policyCustomised: boolean
  policyUpdatedAt: string | null
  passkeysHere: boolean
  session: { methods: FactorMethod[]; stepUpAt: string | null; signedInAt: string | null } | null
}

const BASE = '/api/admin/account/security'
const fmt = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }) : '')

async function call<T = any>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Something went wrong. Try again.')
  return data as T
}


const B = (props: ComponentProps<typeof FormButton>) => <FormButton type="button" variant="secondary" {...props} />

const ROLE_NAMES: Record<string, string> = { super_admin: 'Store owners', admin: 'Admins', moderator: 'Moderators' }
const list = (xs: string[]) => (xs.length ? xs.join(', ') : 'None')

/** The platform's sign-in policy, read only: it is set in the controller for every store. */
function PolicySummary({ policy, updatedAt }: { policy: AuthPolicy; updatedAt: string | null }) {
  const rows: [string, string][] = [
    ['Allowed methods', list(policy.allowedMethods.map(m => FACTOR_LABELS[m]))],
    ['Passkey required for', list(policy.requirePasskeyRoles.map(r => ROLE_NAMES[r] || r))],
    ['Methods each admin sets up', `At least ${policy.minFactors}`],
    ['Confirm again before', [...policy.stepUp.map(g => STEP_UP_LABELS[g]), STEP_UP_LABELS.security].join(', ')],
    ['A confirmation lasts', `${policy.stepUpMinutes} minutes`],
  ]
  return (
    <Card title="Sign-in policy" hint={`Set by the platform for every store${updatedAt ? `, last changed ${when(updatedAt)}` : ''}.`}>
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-3 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs font-medium text-foreground-muted">{k}</dt>
            <dd className="text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

function Codes({ codes }: { codes: string[] }) {
  return (
    <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 space-y-2">
      <p className="text-sm font-semibold text-yellow-900 dark:text-yellow-200">Save these codes — they will not be shown again.</p>
      <div className="grid grid-cols-2 gap-2 font-mono text-sm bg-white dark:bg-black/40 p-3 rounded">
        {codes.map(c => (
          <div key={c}>{c}</div>
        ))}
      </div>
      <FormButton type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>
        Copy all codes
      </FormButton>
    </div>
  )
}

export default function AccountSecurityPanel() {
  const confirm = useConfirm()
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [totp, setTotp] = useState<{ secret: string; qr_data_url: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await call<Overview>(BASE, 'GET'))
    } catch (e: any) {
      setError(e.message || 'Could not load your sign-in methods.')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
      await load()
    } catch (e: any) {
      if (!(e instanceof PasskeyCancelled)) setError(e.message || 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div className="p-4 sm:p-6">
        {error ? <ErrorState title="Could not load your sign-in methods" body={error} actionNode={<FormButton type="button" variant="secondary" onClick={() => { setError(''); load() }}>Try again</FormButton>} /> : <FormSkeleton sections={2} />}
      </div>
    )
  }

  const { methods, order, policy, session } = data
  const allowed = (m: SecondFactor) => policy.allowedMethods.includes(m)
  const label = (m: string) => FACTOR_LABELS[m as FactorMethod] || m
  const elsewhere = methods.passkey.passkeys.length > 0 && !methods.passkey.passkeys.some(p => p.usableHere)

  const savePrefs = (next: SecondFactor[]) => run(async () => void (await call(BASE, 'PUT', { methods: next })))
  const setFactor = (m: SecondFactor, on: boolean) => savePrefs(on ? [...order.filter(x => x !== m), m] : order.filter(x => x !== m))
  const move = (i: number, d: -1 | 1) => {
    const next = [...order]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    savePrefs(next)
  }

  const removePasskey = async (p: PasskeyItem) => {
    const ok = await confirm({ title: 'Remove this passkey?', message: `“${p.name}” will no longer sign you in.`, variant: 'danger', confirmLabel: 'Remove' })
    if (ok) run(async () => void (await call(`${BASE}/passkeys/${p.id}`, 'DELETE')))
  }

  const addPasskey = () =>
    run(async () => {
      const name = adding ?? defaultPasskeyName()
      const { challengeId, options } = await call(`${BASE}/passkeys`, 'POST', {})
      const response = await createPasskey(options)
      await call(`${BASE}/passkeys`, 'POST', { challengeId, response, name })
      setAdding(null)
    })

  const startTotp = () =>
    run(async () => {
      setTotp(await call(`${BASE}/totp`, 'POST', {}))
      setTotpCode('')
    })

  const confirmTotp = () =>
    run(async () => {
      const r = await call(`${BASE}/totp`, 'POST', { secret: totp!.secret, code: totpCode })
      setTotp(null)
      if (r.recovery_codes?.length) setCodes(r.recovery_codes)
    })

  const removeTotp = async () => {
    const ok = await confirm({ title: 'Remove the authenticator app?', message: 'Your authenticator app will stop working for sign-in.', variant: 'danger', confirmLabel: 'Remove' })
    if (ok) run(async () => void (await call(`${BASE}/totp`, 'DELETE')))
  }

  const regenerate = async () => {
    const ok = await confirm({ title: 'Regenerate recovery codes?', message: 'Your old recovery codes will stop working immediately.', variant: 'danger', confirmLabel: 'Regenerate' })
    if (ok) run(async () => setCodes((await call('/api/admin/mfa/recovery-codes', 'POST')).recovery_codes || []))
  }

  const row = 'px-4 sm:px-5 py-4 space-y-3'
  const head = 'flex items-start justify-between gap-3 flex-wrap'
  const title = 'text-sm font-semibold text-foreground'
  const sub = 'text-xs text-foreground-muted'

  return (
    <div className="p-4 sm:p-6 space-y-4 min-w-0">
      {error && (
        <div role="alert">
          <Banner ok={false}>{error}</Banner>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 items-start">
        <Card title="Sign-in methods" hint="Changes here ask you to confirm with a passkey or authenticator code first." flush>
          <div className="divide-y divide-border-default border-t border-border-default">
            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{FACTOR_LABELS.passkey}</h3>
                  <p className={sub}>{methods.passkey.passkeys.length ? `${methods.passkey.passkeys.length} registered` : 'None yet'}</p>
                </div>
                {data.passkeysHere && allowed('passkey') && adding === null && (
                  <B disabled={busy} onClick={() => setAdding(defaultPasskeyName())}>
                    Add a passkey
                  </B>
                )}
              </div>
              {methods.passkey.passkeys.length > 0 && (
                <ul className="space-y-2">
                  {methods.passkey.passkeys.map(p => (
                    <li key={p.id} className="flex items-start justify-between gap-3 rounded-lg border border-border-default px-3 py-2">
                      <div className="min-w-0 flex-1">
                        {renaming?.id === p.id ? (
                          <form
                            className="flex gap-2 flex-wrap"
                            onSubmit={e => {
                              e.preventDefault()
                              run(async () => {
                                await call(`${BASE}/passkeys/${p.id}`, 'PATCH', { name: renaming.name })
                                setRenaming(null)
                              })
                            }}
                          >
                            <TextInput aria-label="Passkey name" autoFocus value={renaming.name} onChange={e => setRenaming({ id: p.id, name: e.target.value })} className="min-w-0 flex-1" maxLength={80} />
                            <FormButton type="submit" disabled={busy}>
                              Save
                            </FormButton>
                            <B onClick={() => setRenaming(null)}>Cancel</B>
                          </form>
                        ) : (
                          <p title={p.name} className="text-sm font-medium text-foreground truncate">{p.name}</p>
                        )}
                        <p className={sub}>
                          Added {fmt(p.created_at)} · {p.last_used_at ? `Last used ${fmt(p.last_used_at)}` : 'Never used'} · {p.backed_up ? 'Synced' : 'This device'}
                          {!p.usableHere && ' · Not usable on this address'}
                        </p>
                      </div>
                      {renaming?.id !== p.id && (
                        <div className="flex shrink-0 gap-1">
                          <IconButton size="sm" icon={ACTION_ICONS.edit.icon} label="Rename" onClick={() => setRenaming({ id: p.id, name: p.name })} />
                          <IconButton size="sm" variant="danger" icon={ACTION_ICONS.delete.icon} label="Remove" disabled={busy} onClick={() => removePasskey(p)} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {adding !== null && (
                <form
                  className="flex gap-2 flex-wrap"
                  onSubmit={e => {
                    e.preventDefault()
                    addPasskey()
                  }}
                >
                  <TextInput aria-label="New passkey name" value={adding} onChange={e => setAdding(e.target.value)} className="min-w-0 flex-1" maxLength={80} />
                  <FormButton type="submit" disabled={busy}>
                    Create passkey
                  </FormButton>
                  <B onClick={() => setAdding(null)}>Cancel</B>
                </form>
              )}
              {!data.passkeysHere && <p className={sub}>Passkeys can’t be added from this address.</p>}
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{FACTOR_LABELS.totp}</h3>
                  <p className={sub}>{methods.totp.enabled ? `Enabled${methods.totp.enrolledAt ? ` · set up ${fmt(methods.totp.enrolledAt)}` : ''}` : 'Not set up'}</p>
                </div>
                {!totp && allowed('totp') && (
                  <div className="flex gap-2">
                    <B disabled={busy} onClick={startTotp}>
                      {methods.totp.enabled ? 'Replace' : 'Set up'}
                    </B>
                    {methods.totp.enabled && (
                      <B disabled={busy} onClick={removeTotp}>
                        Remove
                      </B>
                    )}
                  </div>
                )}
              </div>
              {totp && (
                <div className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={totp.qr_data_url} alt="Authenticator QR code" width={160} height={160} className="rounded-lg border border-border-default bg-white" />
                  <p className={sub}>
                    Or enter this key: <span className="font-mono text-foreground break-all">{totp.secret}</span>
                  </p>
                  <form
                    className="flex gap-2 flex-wrap"
                    onSubmit={e => {
                      e.preventDefault()
                      confirmTotp()
                    }}
                  >
                    <TextInput aria-label="6-digit code" inputMode="numeric" maxLength={6} value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" className="w-36 font-mono tracking-widest" />
                    <FormButton type="submit" disabled={busy || totpCode.length !== 6}>
                      Confirm
                    </FormButton>
                    <B onClick={() => setTotp(null)}>Cancel</B>
                  </form>
                </div>
              )}
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{FACTOR_LABELS.phone}</h3>
                  <p className={sub}>{methods.phone.verified ? `Sent to ${methods.phone.number}` : 'Verify a mobile number in Settings › Account first'}</p>
                </div>
                {methods.phone.verified && allowed('phone') && <Toggle checked={methods.phone.on} disabled={busy} onChange={on => setFactor('phone', on)} label={methods.phone.on ? 'On' : 'Off'} />}
              </div>
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{FACTOR_LABELS.email_otp}</h3>
                  <p className={sub}>{methods.email_otp.address ? `Sent to ${methods.email_otp.address}` : 'No email address on this account'}</p>
                </div>
                {methods.email_otp.address && allowed('email_otp') && <Toggle checked={methods.email_otp.on} disabled={busy} onChange={on => setFactor('email_otp', on)} label={methods.email_otp.on ? 'On' : 'Off'} />}
              </div>
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{FACTOR_LABELS.recovery_code}s</h3>
                  <p className={sub}>
                    Remaining: <span className="font-semibold">{methods.recovery_code.remaining}</span>
                  </p>
                </div>
                <B disabled={busy} onClick={regenerate}>
                  Generate new codes
                </B>
              </div>
              {codes && codes.length > 0 && <Codes codes={codes} />}
            </div>
          </div>
        </Card>

        <div className="space-y-4 min-w-0">
          <Card title="Order" hint="After your email code or Google, the first method is asked; the rest are fallbacks." flush>
            {order.length === 0 ? (
              <EmptyState bare title="No sign-in methods set up yet" />
            ) : (
              <ol className="divide-y divide-border-default border-t border-border-default">
                {order.map((m, i) => (
                  <li key={m} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{label(m)}</p>
                      <p className={sub}>{i === 0 ? 'Asked first' : 'Fallback'}</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <IconButton size="sm" icon={ArrowUp} label={`Move ${label(m)} up`} disabled={busy || i === 0} onClick={() => move(i, -1)} />
                      <IconButton size="sm" icon={ArrowDown} label={`Move ${label(m)} down`} disabled={busy || i === order.length - 1} onClick={() => move(i, 1)} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {elsewhere && <p className={`${sub} px-4 sm:px-5 py-3 border-t border-border-default`}>Your passkey was made on another address, so sign-in here doesn’t ask for it. Add one on this address to use it here.</p>}
          </Card>

          <Card title="This session">
            <div className="text-sm text-foreground space-y-1">
              {session ? (
                <>
                  <p>Signed in with {session.methods.map(label).join(' + ') || 'unknown methods'}</p>
                  <p className={sub}>{session.stepUpAt ? `Last confirmed ${when(session.stepUpAt)}` : 'Not confirmed again since sign-in'}</p>
                </>
              ) : (
                <p className="text-foreground-muted">Signed in before sign-in methods were tracked</p>
              )}
            </div>
          </Card>
        </div>
      </div>

      <PolicySummary policy={policy} updatedAt={data.policyUpdatedAt} />
    </div>
  )
}
