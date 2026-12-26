'use client'

import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, ltrText } from '@jeffi/i18n'
import { useConfirm } from '@/contexts/ConfirmContext'
import Toggle from '@/components/ui/Toggle'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import { Banner, Card, EmptyState, ErrorState, FormButton, FormSkeleton, TextInput, when } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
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
const fmt = (d: string | null | undefined, locale: string, timeZone?: string) => (d ? formatDate(d, locale, { dateStyle: 'medium' }, timeZone) : '')
const camel = (id: string) => id.replace(/_(\w)/g, (_, c) => c.toUpperCase())

function useFactorLabel() {
  const t = useTranslations('admin.core')
  // i18n-keys: admin.core.security.factors.*
  return (m: string) => {
    const key = `security.factors.${camel(m)}`
    return t.has(key) ? t(key) : FACTOR_LABELS[m as FactorMethod] || m
  }
}

async function call<T = any>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || '')
  return data as T
}

const B = (props: ComponentProps<typeof FormButton>) => <FormButton type="button" variant="secondary" {...props} />

const ROLE_IDS = ['super_admin', 'admin', 'moderator']

/** The platform's sign-in policy, read only: it is set in the controller for every store. */
function PolicySummary({ policy, updatedAt }: { policy: AuthPolicy; updatedAt: string | null }) {
  const region = useStoreConfig().region
  const t = useTranslations('admin.core')
  const label = useFactorLabel()
  const list = (xs: string[]) => (xs.length ? xs.join(', ') : t('security.none'))
  // i18n-keys: admin.core.security.roleNames.*
  const roleNames = (r: string) => (ROLE_IDS.includes(r) ? t(`security.roleNames.${camel(r)}`) : r)
  // i18n-keys: admin.core.security.stepUp.*
  const stepUp = (g: keyof typeof STEP_UP_LABELS) => (t.has(`security.stepUp.${g}`) ? t(`security.stepUp.${g}`) : STEP_UP_LABELS[g])
  const rows: [string, string][] = [
    [t('security.policy.allowed'), list(policy.allowedMethods.map(label))],
    [t('security.policy.passkeyRequired'), list(policy.requirePasskeyRoles.map(roleNames))],
    [t('security.policy.minFactors'), t('security.policy.atLeast', { count: policy.minFactors })],
    [t('security.policy.confirmBefore'), [...policy.stepUp.map(stepUp), stepUp('security')].join(', ')],
    [t('security.policy.lasts'), t('security.policy.minutes', { count: policy.stepUpMinutes })],
  ]
  return (
    <Card title={t('security.policy.title')} hint={updatedAt ? t('security.policy.hintChanged', { when: when(updatedAt, region) }) : t('security.policy.hint')}>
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
  const t = useTranslations('admin.core')
  return (
    <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 space-y-2">
      <p className="text-sm font-semibold text-yellow-900 dark:text-yellow-200">{t('security.codes.save')}</p>
      <div className="grid grid-cols-2 gap-2 font-mono text-sm bg-white dark:bg-black/40 p-3 rounded">
        {codes.map(c => (
          <div key={c}>{c}</div>
        ))}
      </div>
      <FormButton type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>
        {t('security.codes.copyAll')}
      </FormButton>
    </div>
  )
}

export default function AccountSecurityPanel() {
  const confirm = useConfirm()
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const region = useStoreConfig().region
  const timeZone = region?.timeZone
  const label = useFactorLabel()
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
      setError(e.message || t('security.failed'))
    }
  }, [t])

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
      if (!(e instanceof PasskeyCancelled)) setError(e.message || t('security.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div className="p-4 sm:p-6">
        {error ? <ErrorState title={t('security.loadFailed')} body={error} actionNode={<FormButton type="button" variant="secondary" onClick={() => { setError(''); load() }}>{tc('actions.retry')}</FormButton>} /> : <FormSkeleton sections={2} />}
      </div>
    )
  }

  const { methods, order, policy, session } = data
  const allowed = (m: SecondFactor) => policy.allowedMethods.includes(m)
  const elsewhere = methods.passkey.passkeys.length > 0 && !methods.passkey.passkeys.some(p => p.usableHere)

  const savePrefs = (next: SecondFactor[]) => run(async () => void (await call(BASE, 'PUT', { methods: next })))
  const setFactor = (m: SecondFactor, on: boolean) => savePrefs(on ? [...order.filter(x => x !== m), m] : order.filter(x => x !== m))
  const move = (i: number, d: -1 | 1) => {
    const next = [...order]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    savePrefs(next)
  }

  const removePasskey = async (p: PasskeyItem) => {
    const ok = await confirm({ title: t('security.removePasskey.title'), message: t('security.removePasskey.message', { name: p.name }), variant: 'danger', confirmLabel: tc('actions.remove') })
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
    const ok = await confirm({ title: t('security.removeTotp.title'), message: t('security.removeTotp.message'), variant: 'danger', confirmLabel: tc('actions.remove') })
    if (ok) run(async () => void (await call(`${BASE}/totp`, 'DELETE')))
  }

  const regenerate = async () => {
    const ok = await confirm({ title: t('security.regenerate.title'), message: t('security.regenerate.message'), variant: 'danger', confirmLabel: t('security.regenerate.confirm') })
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
        <Card title={t('security.methods.title')} hint={t('security.methods.hint')} flush>
          <div className="divide-y divide-border-default border-t border-border-default">
            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{label('passkey')}</h3>
                  <p className={sub}>{methods.passkey.passkeys.length ? t('security.passkeys.registered', { count: methods.passkey.passkeys.length }) : t('security.passkeys.noneYet')}</p>
                </div>
                {data.passkeysHere && allowed('passkey') && adding === null && (
                  <B disabled={busy} onClick={() => setAdding(defaultPasskeyName())}>
                    {t('security.passkeys.add')}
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
                            <TextInput aria-label={t('security.passkeys.name')} autoFocus value={renaming.name} onChange={e => setRenaming({ id: p.id, name: e.target.value })} className="min-w-0 flex-1" maxLength={80} />
                            <FormButton type="submit" disabled={busy}>
                              {tc('actions.save')}
                            </FormButton>
                            <B onClick={() => setRenaming(null)}>{tc('actions.cancel')}</B>
                          </form>
                        ) : (
                          <p title={p.name} className="text-sm font-medium text-foreground truncate">{p.name}</p>
                        )}
                        <p className={sub}>
                          {t('security.passkeys.added', { date: fmt(p.created_at, locale, timeZone) })} · {p.last_used_at ? t('security.passkeys.lastUsed', { date: fmt(p.last_used_at, locale, timeZone) }) : t('security.passkeys.neverUsed')} · {p.backed_up ? t('security.passkeys.synced') : t('security.passkeys.thisDevice')}
                          {!p.usableHere && ` · ${t('security.passkeys.notUsableHere')}`}
                        </p>
                      </div>
                      {renaming?.id !== p.id && (
                        <div className="flex shrink-0 gap-1">
                          <IconButton size="sm" icon={ACTION_ICONS.edit.icon} label={t('security.passkeys.rename')} onClick={() => setRenaming({ id: p.id, name: p.name })} />
                          <IconButton size="sm" variant="danger" icon={ACTION_ICONS.delete.icon} label={tc('actions.remove')} disabled={busy} onClick={() => removePasskey(p)} />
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
                  <TextInput aria-label={t('security.passkeys.newName')} value={adding} onChange={e => setAdding(e.target.value)} className="min-w-0 flex-1" maxLength={80} />
                  <FormButton type="submit" disabled={busy}>
                    {t('security.passkeys.create')}
                  </FormButton>
                  <B onClick={() => setAdding(null)}>{tc('actions.cancel')}</B>
                </form>
              )}
              {!data.passkeysHere && <p className={sub}>{t('security.passkeys.cannotAdd')}</p>}
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{label('totp')}</h3>
                  <p className={sub}>
                    {!methods.totp.enabled
                      ? t('security.totp.notSetUp')
                      : methods.totp.enrolledAt
                        ? t('security.totp.enabledSince', { date: fmt(methods.totp.enrolledAt, locale, timeZone) })
                        : t('security.totp.enabled')}
                  </p>
                </div>
                {!totp && allowed('totp') && (
                  <div className="flex gap-2">
                    <B disabled={busy} onClick={startTotp}>
                      {methods.totp.enabled ? t('security.totp.replace') : t('security.totp.setUp')}
                    </B>
                    {methods.totp.enabled && (
                      <B disabled={busy} onClick={removeTotp}>
                        {tc('actions.remove')}
                      </B>
                    )}
                  </div>
                )}
              </div>
              {totp && (
                <div className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={totp.qr_data_url} alt={t('security.totp.qrAlt')} width={160} height={160} className="rounded-lg border border-border-default bg-white" />
                  <p className={sub}>
                    {t.rich('security.totp.orKey', { secret: totp.secret, key: chunks => <span className="font-mono text-foreground break-all">{chunks}</span> })}
                  </p>
                  <form
                    className="flex gap-2 flex-wrap"
                    onSubmit={e => {
                      e.preventDefault()
                      confirmTotp()
                    }}
                  >
                    <TextInput aria-label={t('security.totp.code')} inputMode="numeric" maxLength={6} value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" className="w-36 font-mono tracking-widest" />
                    <FormButton type="submit" disabled={busy || totpCode.length !== 6}>
                      {tc('actions.confirm')}
                    </FormButton>
                    <B onClick={() => setTotp(null)}>{tc('actions.cancel')}</B>
                  </form>
                </div>
              )}
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{label('phone')}</h3>
                  <p className={sub}>{methods.phone.verified ? t('security.sentTo', { to: ltrText(String(methods.phone.number), locale) }) : t('security.verifyPhoneFirst')}</p>
                </div>
                {methods.phone.verified && allowed('phone') && <Toggle checked={methods.phone.on} disabled={busy} onChange={on => setFactor('phone', on)} label={methods.phone.on ? t('security.on') : t('security.off')} />}
              </div>
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{label('email_otp')}</h3>
                  <p className={sub}>{methods.email_otp.address ? t('security.sentTo', { to: methods.email_otp.address }) : t('security.noEmail')}</p>
                </div>
                {methods.email_otp.address && allowed('email_otp') && <Toggle checked={methods.email_otp.on} disabled={busy} onChange={on => setFactor('email_otp', on)} label={methods.email_otp.on ? t('security.on') : t('security.off')} />}
              </div>
            </div>

            <div className={row}>
              <div className={head}>
                <div>
                  <h3 className={title}>{t('security.factors.recoveryCodes')}</h3>
                  <p className={sub}>
                    {t.rich('security.remaining', { count: methods.recovery_code.remaining, b: chunks => <span className="font-semibold">{chunks}</span> })}
                  </p>
                </div>
                <B disabled={busy} onClick={regenerate}>
                  {t('security.generateCodes')}
                </B>
              </div>
              {codes && codes.length > 0 && <Codes codes={codes} />}
            </div>
          </div>
        </Card>

        <div className="space-y-4 min-w-0">
          <Card title={t('security.order.title')} hint={t('security.order.hint')} flush>
            {order.length === 0 ? (
              <EmptyState bare title={t('security.order.empty')} />
            ) : (
              <ol className="divide-y divide-border-default border-t border-border-default">
                {order.map((m, i) => (
                  <li key={m} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{label(m)}</p>
                      <p className={sub}>{i === 0 ? t('security.order.first') : t('security.order.fallback')}</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <IconButton size="sm" icon={ArrowUp} label={t('security.order.moveUp', { method: label(m) })} disabled={busy || i === 0} onClick={() => move(i, -1)} />
                      <IconButton size="sm" icon={ArrowDown} label={t('security.order.moveDown', { method: label(m) })} disabled={busy || i === order.length - 1} onClick={() => move(i, 1)} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {elsewhere && <p className={`${sub} px-4 sm:px-5 py-3 border-t border-border-default`}>{t('security.order.elsewhere')}</p>}
          </Card>

          <Card title={t('security.session.title')}>
            <div className="text-sm text-foreground space-y-1">
              {session ? (
                <>
                  <p>{t('security.session.signedInWith', { methods: session.methods.map(label).join(' + ') || t('security.session.unknownMethods') })}</p>
                  <p className={sub}>{session.stepUpAt ? t('security.session.lastConfirmed', { when: when(session.stepUpAt, region) }) : t('security.session.notConfirmed')}</p>
                </>
              ) : (
                <p className="text-foreground-muted">{t('security.session.untracked')}</p>
              )}
            </div>
          </Card>
        </div>
      </div>

      <PolicySummary policy={policy} updatedAt={data.policyUpdatedAt} />
    </div>
  )
}
