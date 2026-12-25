'use client'

import { useCallback, useEffect, useState } from 'react'
import { Unplug } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Badge, Section, api, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/channels/ui'
import type { NetworkInfo } from './shared'
import { LoadingSection, LoadingLines } from '@/components/admin/kit/skeleton'
import OwnAppPanel, { type OwnAppFamily } from '@/components/admin/integrations/OwnAppPanel'
import { useSocialSurface } from './surface-context'

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = {
  connected: 'green',
  pending: 'amber',
  not_connected: 'muted',
}
const META = new Set(['facebook', 'instagram'])

/** What the target id is on each network, for the manual form and the picker. */
const TARGET_FIELD: Record<string, { label: string; placeholder: string }> = {
  gbp: { label: 'Location ID', placeholder: 'accounts/123/locations/456' },
  youtube: { label: 'Channel ID', placeholder: 'UCxxxxxxxxxxxxxxxxxxxxxx' },
  pinterest: { label: 'Board ID', placeholder: '549755885175' },
  linkedin: { label: 'Organization URN', placeholder: 'urn:li:organization:12345' },
  x: { label: 'User ID', placeholder: '1234567890' },
}
// The labels above are the platforms' own field names; only the fallback is translated.
const targetField = (network: string, fallback: string) => TARGET_FIELD[network] ?? { label: fallback, placeholder: '' }

/** The own-app family each network signs in with; Business Profile and YouTube share one Google client. */
const APP_FAMILY: Record<string, OwnAppFamily> = { gbp: 'google', youtube: 'google', pinterest: 'pinterest', linkedin: 'linkedin', x: 'x' }

export default function Accounts({
  networks,
  autoPick,
  onChange,
}: {
  networks: NetworkInfo[] | null
  autoPick: string | null
  onChange: () => void
}) {
  const t = useTranslations('admin.marketing')
  const timeZone = useStoreConfig().region?.timeZone
  // ecom signs in through the platform's apps: no own-app panel.
  const ownApps = useSocialSurface().kind === 'store'
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [picking, setPicking] = useState<string | null>(autoPick)
  const [manual, setManual] = useState<string | null>(null)
  const [notice, setNotice] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (autoPick) setPicking(autoPick)
  }, [autoPick])

  async function disconnect(network: string) {
    setBusy(network)
    const r = await api(`/api/admin/social/networks/${network}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || t('socialPosts.accounts.disconnectFailed'), 'error')
    else {
      showToast(t('socialPosts.accounts.disconnected'), 'success')
      setNotice(({ [network]: _, ...rest }) => rest)
    }
    onChange()
  }

  if (!networks) return <LoadingSection title={t('socialPosts.accounts.title')} lines={7} />
  // One shared Google panel, under the last Google-signed network row.
  const lastGoogle = networks.filter(n => APP_FAMILY[n.network] === 'google').pop()?.network

  return (
    <Section title={t('socialPosts.accounts.title')}>
      <ul className="divide-y divide-border-default">
        {networks.map(n => {
          const meta = META.has(n.network)
          return (
            <li key={n.network} className="py-3 space-y-2">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-sm font-medium w-40">{n.label}</span>
                {/* i18n-keys: admin.marketing.socialPosts.accounts.status.* */}
                <Badge tone={STATUS_TONE[n.status] ?? 'red'}>{t.has(`socialPosts.accounts.status.${n.status}`) ? t(`socialPosts.accounts.status.${n.status}`) : n.status.replace('_', ' ')}</Badge>
                {n.status !== 'not_connected' && n.via === 'manual' && (
                  <Badge>{n.ownApp ? t('socialPosts.accounts.manualOwnApp') : t('socialPosts.accounts.manual')}</Badge>
                )}
                {n.target && <span className="min-w-0 text-sm text-foreground-secondary [overflow-wrap:anywhere]">{n.target}</span>}
                {n.tokenExpiry && <span className="text-xs text-foreground-muted">{t('socialPosts.accounts.expires', { time: when(n.tokenExpiry, timeZone) })}</span>}
                <span className="text-xs text-foreground-muted">
                  {[
                    n.features.insights && t('socialPosts.accounts.features.insights'),
                    n.features.inbox && t('socialPosts.accounts.features.inbox'),
                    n.features.reply && t('socialPosts.accounts.features.replies'),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
                <div className="ms-auto flex flex-wrap items-center gap-2">
                  {meta ? (
                    <span className="text-xs text-foreground-muted">
                      {t('socialPosts.accounts.metaNote')}
                    </span>
                  ) : canWrite ? (
                    <>
                      {n.status === 'pending' && (
                        <button
                          type="button"
                          className={btnGhost}
                          onClick={() => setPicking(p => (p === n.network ? null : n.network))}
                        >
                          {t('socialPosts.accounts.chooseWhere')}
                        </button>
                      )}
                      <button
                        type="button"
                        className={btnGhost}
                        onClick={() => setManual(m => (m === n.network ? null : n.network))}
                      >
                        {t('socialPosts.accounts.enterCredentials')}
                      </button>
                      {n.configured && (
                        <a
                          href={`/api/admin/social/networks/${n.network}/connect`}
                          className={n.status === 'connected' ? btnGhost : btnPrimary}
                        >
                          {n.status === 'not_connected' ? t('socialPosts.accounts.connect') : t('socialPosts.accounts.reconnect')}
                        </a>
                      )}
                      {n.status !== 'not_connected' && (
                        <IconButton
                          icon={Unplug}
                          variant="danger"
                          label={t('socialPosts.accounts.disconnect')}
                          busy={busy === n.network}
                          onClick={() => disconnect(n.network)}
                        />
                      )}
                    </>
                  ) : null}
                </div>
              </div>
              {!meta && !n.configured && (
                <div className="text-xs text-foreground-muted rounded-lg bg-surface-secondary p-2 space-y-1">
                  <p>{t('socialPosts.accounts.notSetUp', { name: n.label })}</p>
                  {n.redirectUri && (
                    <p>
                      {t.rich('socialPosts.accounts.redirectUri', {
                        name: n.label,
                        uri: n.redirectUri,
                        code: chunks => <span className="font-mono break-all">{chunks}</span>,
                      })}
                    </p>
                  )}
                  {canWrite && manual !== n.network && (
                    <p>{t('socialPosts.accounts.ownCredentials', { name: n.label })}</p>
                  )}
                </div>
              )}
              {notice[n.network] && (
                <p className="text-xs text-amber-600 rounded-lg bg-surface-secondary p-2 [overflow-wrap:anywhere]">{notice[n.network]}</p>
              )}
              {canWrite && manual === n.network && !meta && (
                <ManualCredentials
                  info={n}
                  onDone={(saved, warning) => {
                    if (!saved) return setManual(null)
                    setManual(null)
                    setPicking(p => (p === n.network ? null : p))
                    setNotice(prev => {
                      const { [n.network]: _, ...rest } = prev
                      return warning ? { ...rest, [n.network]: warning } : rest
                    })
                    onChange()
                  }}
                />
              )}
              {canWrite && picking === n.network && !meta && (
                <TargetPicker
                  network={n.network}
                  label={n.label}
                  onDone={chosen => {
                    setPicking(null)
                    if (chosen) onChange()
                  }}
                />
              )}
              {ownApps && APP_FAMILY[n.network] && (APP_FAMILY[n.network] !== 'google' || n.network === lastGoogle) && (
                <OwnAppPanel
                  family={APP_FAMILY[n.network]}
                  title={APP_FAMILY[n.network] === 'google' ? t('socialPosts.accounts.googleClient') : undefined}
                  onChange={onChange}
                />
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function ManualCredentials({
  info,
  onDone,
}: {
  info: NetworkInfo
  onDone: (saved: boolean, warning?: string) => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [f, setF] = useState({
    accessToken: '',
    refreshToken: '',
    clientId: '',
    clientSecret: '',
    targetId: '',
    targetName: '',
  })
  const [saving, setSaving] = useState(false)
  const setError = (text: string) => showToast(text, 'error')
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF(p => ({ ...p, [k]: e.target.value }))
  const target = targetField(info.network, t('socialPosts.accounts.targetId'))
  const pairBroken = !!f.clientId.trim() !== !!f.clientSecret.trim()

  async function save() {
    setSaving(true)
    try {
      const r = await api<{ warning?: string }>(`/api/admin/social/networks/${info.network}/manual`, {
        method: 'POST',
        json: f,
      })
      if (!r.ok) return setError(r.data.error || t('socialPosts.post.saveFailed'))
      showToast(t('socialPosts.accounts.connectedToast', { name: info.label }), 'success')
      onDone(true, r.data.warning)
    } catch (e: any) {
      setError(String(e?.message ?? t('socialPosts.post.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  if (!canWrite) return null
  return (
    <div className="rounded-lg bg-surface-secondary p-3 space-y-2">
      <p className="text-sm">{t('socialPosts.accounts.enterNetworkCredentials', { name: info.label })}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs space-y-1 sm:col-span-2">
          <span className="block">{t('socialPosts.accounts.accessToken')}</span>
          <input
            type="password"
            autoComplete="off"
            className={inputCls}
            value={f.accessToken}
            onChange={set('accessToken')}
          />
        </label>
        <label className="text-xs space-y-1 sm:col-span-2">
          <span className="block">{t('socialPosts.accounts.refreshToken')}</span>
          <input
            type="password"
            autoComplete="off"
            className={inputCls}
            value={f.refreshToken}
            onChange={set('refreshToken')}
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="block">{info.configured ? t('socialPosts.accounts.clientIdOptional') : t('socialPosts.accounts.clientId')}</span>
          <input autoComplete="off" className={inputCls} value={f.clientId} onChange={set('clientId')} />
        </label>
        <label className="text-xs space-y-1">
          <span className="block">{info.configured ? t('socialPosts.accounts.clientSecretOptional') : t('socialPosts.accounts.clientSecret')}</span>
          <input
            type="password"
            autoComplete="off"
            className={inputCls}
            value={f.clientSecret}
            onChange={set('clientSecret')}
          />
        </label>
        <p className="text-xs text-foreground-muted sm:col-span-2">
          {info.configured ? t('socialPosts.accounts.clientHintConfigured') : t('socialPosts.accounts.clientHintRequired')}
        </p>
        <label className="text-xs space-y-1">
          <span className="block">{target.label}</span>
          <input className={inputCls} placeholder={target.placeholder} value={f.targetId} onChange={set('targetId')} />
        </label>
        <label className="text-xs space-y-1">
          <span className="block">{t('socialPosts.accounts.displayName')}</span>
          <input className={inputCls} value={f.targetName} onChange={set('targetName')} />
        </label>
      </div>
      {pairBroken && (
        <p className="text-xs text-red-500">{t('socialPosts.accounts.pairBroken')}</p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={saving || !f.accessToken.trim() || !f.targetId.trim() || pairBroken}
          onClick={save}
        >
          {saving ? tc('status.saving') : tc('actions.save')}
        </button>
        <button type="button" className={btnGhost} onClick={() => onDone(false)}>
          {tc('actions.cancel')}
        </button>
      </div>
    </div>
  )
}

function TargetPicker({
  network,
  label,
  onDone,
}: {
  network: string
  label: string
  onDone: (chosen: boolean) => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [targets, setTargets] = useState<{ id: string; name: string }[] | null>(null)
  const [error, setError] = useState<{ message: string; hint?: string | null } | null>(null)
  const [id, setId] = useState('')
  const [typed, setTyped] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')
  const [saving, setSaving] = useState(false)
  const url = `/api/admin/social/networks/${network}`
  const field = targetField(network, t('socialPosts.accounts.targetId'))

  const load = useCallback(async () => {
    try {
      const r = await api<{ targets: { id: string; name: string }[]; hint?: string | null }>(url)
      if (r.ok) {
        setTargets(r.data.targets ?? [])
        setId(r.data.targets?.[0]?.id ?? '')
      } else setError({ message: r.data.error || t('socialPosts.accounts.loadFailed'), hint: r.data.hint })
    } catch (e: any) {
      setError({ message: String(e?.message ?? t('socialPosts.accounts.loadFailed')) })
    }
  }, [url, t])
  useEffect(() => {
    load()
  }, [load])

  async function save(body: { id: string; name?: string }) {
    setSaving(true)
    try {
      const r = await api(url, { method: 'POST', json: body })
      if (!r.ok) return showToast(r.data.error || t('socialPosts.post.saveFailed'), 'error')
      showToast(t('socialPosts.accounts.connectedToast', { name: label }), 'success')
      onDone(true)
    } catch (e: any) {
      showToast(String(e?.message ?? t('socialPosts.post.saveFailed')), 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!canWrite) return null
  const showManual = typed || !!error || (targets !== null && !targets.length)
  return (
    <div className="rounded-lg bg-surface-secondary p-3 space-y-2">
      <p className="text-sm">{t('socialPosts.accounts.whereToPost', { name: label })}</p>
      {error ? (
        <div className="space-y-1">
          <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error.message}</p>
          {error.hint && <p className="text-sm text-amber-600 [overflow-wrap:anywhere]">{error.hint}</p>}
        </div>
      ) : !targets ? (
        <LoadingLines lines={2} />
      ) : !targets.length ? (
        <p className="text-sm text-foreground-muted">
          {t('socialPosts.accounts.noTargets')}
        </p>
      ) : (
        <div className="flex gap-2 flex-wrap">
          <AdminSelect md
            className="w-full min-w-0 max-w-sm"
            ariaLabel={t('socialPosts.accounts.target')}
            value={id}
            onChange={setId}
            options={targets.map(x => ({ value: x.id, label: x.name }))}
          />
          <button type="button" className={btnPrimary} disabled={saving || !id} onClick={() => save({ id })}>
            {saving ? tc('status.saving') : t('socialPosts.accounts.useThis')}
          </button>
          {!typed && (
            <button type="button" className={btnGhost} onClick={() => setTyped(true)}>
              {t('socialPosts.accounts.enterId')}
            </button>
          )}
        </div>
      )}
      {showManual && (
        <div className="flex gap-2 flex-wrap items-end">
          <label className="text-xs space-y-1">
            <span className="block">{t('socialPosts.accounts.enterFieldInstead', { field: field.label })}</span>
            <input
              className={inputCls + ' max-w-sm'}
              placeholder={field.placeholder}
              value={manualId}
              onChange={e => setManualId(e.target.value)}
            />
          </label>
          <label className="text-xs space-y-1">
            <span className="block">{t('socialPosts.accounts.displayName')}</span>
            <input
              className={inputCls + ' max-w-xs'}
              value={manualName}
              onChange={e => setManualName(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={btnPrimary}
            disabled={saving || !manualId.trim()}
            onClick={() => save({ id: manualId.trim(), name: manualName.trim() || undefined })}
          >
            {saving ? tc('status.saving') : t('socialPosts.accounts.useThisId')}
          </button>
        </div>
      )}
      <button type="button" className={btnGhost} onClick={() => onDone(false)}>
        {tc('actions.cancel')}
      </button>
    </div>
  )
}
