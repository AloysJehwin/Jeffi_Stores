'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, X, Zap } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge } from '@/components/admin/kit/core'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { textKey } from '../workflows/node-text'
import { WF_API } from '../workflows/types'

type Kind = 'header' | 'bearer' | 'basic' | 'query' | 'hmac' | 'oauth2_client_credentials' | 'google_service_account' | 'google_oauth_refresh'
interface View {
  id: string
  name: string
  kind: Kind
  secretNames: string[]
  secrets: { name: string; slot: string; set: boolean }[]
  settings: Record<string, string | undefined>
}
interface Use {
  id: string
  name: string
  status: string
  draft: boolean
  published: boolean
}
interface TestResult {
  ok: boolean
  status: number
  ms: number
  bodyExcerpt: string
  error?: string
}

// A kind's name and its slots' names are keys under connections.kinds and connections.slots.
// i18n-keys: controller.workflows.connections.kinds.*
// i18n-keys: controller.workflows.connections.slots.*
const KINDS: { value: Kind; slots: string[] }[] = [
  { value: 'bearer', slots: ['token'] },
  { value: 'header', slots: ['key'] },
  { value: 'basic', slots: ['username', 'password'] },
  { value: 'query', slots: ['key'] },
  { value: 'hmac', slots: ['signingSecret'] },
  { value: 'oauth2_client_credentials', slots: ['clientId', 'clientSecret'] },
  { value: 'google_service_account', slots: ['serviceAccountKey'] },
  { value: 'google_oauth_refresh', slots: ['clientId', 'clientSecret', 'refreshToken'] },
]
const slotsOf = (k: Kind) => KINDS.find(x => x.value === k)!.slots

interface Draft {
  id: string | null
  name: string
  kind: Kind
  secretNames: string[]
  settings: Record<string, string>
}
const blank = (): Draft => ({ id: null, name: '', kind: 'bearer', secretNames: [''], settings: {} })

/** Settings → Connections: named HTTP auth for the HTTP request node. Only secret NAMES are typed here; the values stay in the platform secrets. */
export default function ConnectionsPanel() {
  const tc = useTranslations('controller.workflows.connections')
  const toast = useActionToast()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [items, setItems] = useState<View[] | null>(null)
  const [available, setAvailable] = useState<string[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [uses, setUses] = useState<Record<string, Use[]>>({})
  const [testing, setTesting] = useState<{ id: string; url: string; busy: boolean; result?: TestResult } | null>(null)

  const load = useCallback(async () => {
    const [list, names] = await Promise.all([api<{ connections: View[] }>(`${WF_API}/connections`), api<{ secrets: string[] }>(`${WF_API}/secrets`)])
    if (list.ok) setItems(list.data.connections)
    else toast.error(list.data.error || tc('loadFailed'))
    if (names.ok) setAvailable(names.data.secrets)
  }, [toast, tc])
  useEffect(() => {
    void load()
  }, [load])

  async function loadUses(id: string) {
    const { ok, data } = await api<{ usedBy: Use[] }>(`${WF_API}/connections/${id}`)
    if (ok) setUses(u => ({ ...u, [id]: data.usedBy }))
  }

  function edit(c: View) {
    setDraft({ id: c.id, name: c.name, kind: c.kind, secretNames: c.secretNames, settings: Object.fromEntries(Object.entries(c.settings).map(([k, v]) => [k, v ?? ''])) })
  }
  const setKind = (kind: Kind) => setDraft(d => (d ? { ...d, kind, secretNames: slotsOf(kind).map((_, i) => d.secretNames[i] ?? ''), settings: { baseUrl: d.settings.baseUrl ?? '' } } : d))
  const setSetting = (k: string, v: string) => setDraft(d => (d ? { ...d, settings: { ...d.settings, [k]: v } } : d))

  async function save() {
    if (!draft) return
    setSaving(true)
    const settings = Object.fromEntries(Object.entries(draft.settings).filter(([, v]) => v !== ''))
    const json = { name: draft.name, kind: draft.kind, secretNames: draft.secretNames, settings }
    const { ok, data } = draft.id ? await api(`${WF_API}/connections/${draft.id}`, { method: 'PUT', json }) : await api(`${WF_API}/connections`, { method: 'POST', json })
    setSaving(false)
    if (!ok) return toast.error(data.error || tc('saveFailed'))
    toast.success(tc('saved'))
    setDraft(null)
    await load()
  }
  async function remove(c: View) {
    const { ok, data } = await api(`${WF_API}/connections/${c.id}`, { method: 'DELETE' })
    if (!ok) return toast.error(data.error || tc('deleteFailed'))
    toast.success(tc('deleted'))
    await load()
  }
  async function runTest() {
    if (!testing) return
    setTesting({ ...testing, busy: true, result: undefined })
    const { ok, data } = await api<TestResult>(`${WF_API}/connections/${testing.id}/test`, { method: 'POST', json: testing.url ? { url: testing.url } : {} })
    setTesting(t => (t ? { ...t, busy: false, result: ok ? (data as TestResult) : { ok: false, status: 0, ms: 0, bodyExcerpt: '', error: data.error || tc('testFailed') } } : t))
  }

  const kindName = (kind: Kind) => (tc.has(`kinds.${textKey(kind)}`) ? tc(`kinds.${textKey(kind)}`) : kind)
  const resultText = (r: TestResult) => {
    const result = r.ok ? tc('worked') : tc('failed')
    const line = r.status
      ? r.ms ? tc('resultStatusTime', { result, status: r.status, ms: r.ms }) : tc('resultStatus', { result, status: r.status })
      : r.ms ? tc('resultTime', { result, ms: r.ms }) : result
    return r.error ? `${line}: ${r.error}` : line
  }
  const slots = draft ? slotsOf(draft.kind) : []
  const isGoogle = draft?.kind === 'google_service_account' || draft?.kind === 'google_oauth_refresh'
  const complete = !!draft && draft.name.trim() !== '' && draft.secretNames.length === slots.length && draft.secretNames.every(n => /^[A-Z][A-Z0-9_]{0,63}$/.test(n)) && (draft.kind !== 'oauth2_client_credentials' || !!draft.settings.tokenUrl)

  return (
    <Card
      title={tc('title')}
      hint={tc('hint')}
      action={canWrite && !draft ? <IconButton icon={Plus} label={tc('newConnection')} onClick={() => setDraft(blank())} /> : undefined}
    >
      {draft && (
        <div className="mb-4 space-y-3 rounded-lg border border-border-default p-3" data-testid="connection-form">
          <FormField label={tc('name')} htmlFor="conn-name">
            <TextInput id="conn-name" value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          <FormField label={tc('auth')} htmlFor="conn-kind">
            <AdminSelect id="conn-kind" ariaLabel={tc('auth')} className="w-full" value={draft.kind} onChange={v => setKind(v as Kind)} options={KINDS.map(k => ({ value: k.value, label: kindName(k.value) }))} />
          </FormField>
          {slots.map((slot, i) => (
            <FormField key={slot} label={tc('slotLabel', { slot: tc(`slots.${slot}`) })} htmlFor={`conn-secret-${i}`} hint={tc('slotHint')}>
              <TextInput
                id={`conn-secret-${i}`}
                list="conn-secret-names"
                value={draft.secretNames[i] ?? ''}
                onChange={e => setDraft({ ...draft, secretNames: draft.secretNames.map((n, j) => (j === i ? e.target.value.toUpperCase() : n)) })}
              />
            </FormField>
          ))}
          <datalist id="conn-secret-names">
            {available.map(n => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {!isGoogle && (
            <FormField label={tc('baseUrl')} htmlFor="conn-base" hint={tc('baseUrlHint')}>
              <TextInput id="conn-base" value={draft.settings.baseUrl ?? ''} placeholder="https://api.example.com" onChange={e => setSetting('baseUrl', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'google_service_account' && (
            <FormField label={tc('actAs')} htmlFor="conn-act-as" hint={tc('actAsHint')}>
              <TextInput id="conn-act-as" value={draft.settings.actAs ?? ''} placeholder="you@yourdomain.com" onChange={e => setSetting('actAs', e.target.value)} />
            </FormField>
          )}
          {isGoogle && (
            <FormField label={tc('googleScope')} htmlFor="conn-google-scope" hint={tc('googleScopeHint')}>
              <TextInput id="conn-google-scope" value={draft.settings.scope ?? ''} placeholder="https://www.googleapis.com/auth/calendar.readonly" onChange={e => setSetting('scope', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'header' && (
            <FormField label={tc('headerName')} htmlFor="conn-header">
              <TextInput id="conn-header" value={draft.settings.headerName ?? ''} placeholder="X-API-Key" onChange={e => setSetting('headerName', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'query' && (
            <FormField label={tc('parameterName')} htmlFor="conn-query">
              <TextInput id="conn-query" value={draft.settings.queryName ?? ''} placeholder="api_key" onChange={e => setSetting('queryName', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'hmac' && (
            <>
              <FormField label={tc('signatureHeader')} htmlFor="conn-hmac-header">
                <TextInput id="conn-hmac-header" value={draft.settings.hmacHeader ?? ''} placeholder="X-Signature" onChange={e => setSetting('hmacHeader', e.target.value)} />
              </FormField>
              <FormField label={tc('algorithm')} htmlFor="conn-hmac-alg">
                <AdminSelect id="conn-hmac-alg" ariaLabel={tc('algorithm')} className="w-full" value={draft.settings.hmacAlgorithm ?? 'sha256'} onChange={v => setSetting('hmacAlgorithm', v)} options={[{ value: 'sha256', label: 'SHA-256' }, { value: 'sha512', label: 'SHA-512' }, { value: 'sha1', label: 'SHA-1' }]} />
              </FormField>
            </>
          )}
          {draft.kind === 'oauth2_client_credentials' && (
            <>
              <FormField label={tc('tokenUrl')} htmlFor="conn-token-url" required>
                <TextInput id="conn-token-url" value={draft.settings.tokenUrl ?? ''} placeholder="https://auth.example.com/oauth/token" onChange={e => setSetting('tokenUrl', e.target.value)} />
              </FormField>
              <FormField label={tc('scope')} htmlFor="conn-scope">
                <TextInput id="conn-scope" value={draft.settings.scope ?? ''} onChange={e => setSetting('scope', e.target.value)} />
              </FormField>
            </>
          )}
          <div className="flex items-center gap-2">
            <FormButton type="button" pending={saving} pendingLabel={tc('saving')} disabled={!complete} onClick={save}>{tc('save')}</FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setDraft(null)}>{tc('cancel')}</FormButton>
          </div>
        </div>
      )}

      {!items ? (
        <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
      ) : !items.length ? (
        <p className="py-4 text-center text-sm text-foreground-muted">{tc('empty')}</p>
      ) : (
        <ul className="divide-y divide-border-default/60 text-sm">
          {items.map(c => (
            <li key={c.id} className="space-y-2 px-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-words font-medium">{c.name}</span>
                <Badge>{kindName(c.kind)}</Badge>
                <span className="ms-auto flex items-center gap-1">
                  <IconButton icon={Zap} label={tc('test', { name: c.name })} onClick={() => setTesting({ id: c.id, url: c.settings.baseUrl ?? '', busy: false })} disabled={!canWrite} />
                  {canWrite && <IconButton icon={Pencil} label={tc('edit', { name: c.name })} onClick={() => edit(c)} />}
                  {canWrite && <IconButton icon={Trash2} variant="danger" label={tc('delete', { name: c.name })} onClick={() => void remove(c)} />}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {c.secrets.map(s => (
                  <span key={`${s.slot}-${s.name}`} className="flex min-w-0 max-w-full items-center gap-1 font-mono">
                    <span className="min-w-0 break-all">{s.name}</span>
                    <Badge tone={s.set ? 'green' : 'red'}>{s.set ? tc('set') : tc('missing')}</Badge>
                  </span>
                ))}
              </div>
              <p className="break-all font-mono text-[11px] text-foreground-muted">{tc('id', { id: c.id })}</p>
              {uses[c.id] ? (
                <p className="break-words text-xs text-foreground-muted">
                  {uses[c.id].length ? tc('usedBy', { names: uses[c.id].map(u => (u.published ? u.name : tc('draftUse', { name: u.name }))).join(', ') }) : tc('unused')}
                </p>
              ) : (
                <button type="button" className="text-xs text-accent-500 hover:underline max-md:min-h-11" onClick={() => void loadUses(c.id)}>{tc('showUses')}</button>
              )}
              {testing?.id === c.id && (
                <div className="space-y-2 rounded-lg bg-surface-secondary p-2" data-testid="connection-test">
                  <div className="flex items-center gap-2">
                    <TextInput aria-label={tc('testUrlAria')} className="min-w-0 flex-1" value={testing.url} placeholder="https://api.example.com/me" onChange={e => setTesting({ ...testing, url: e.target.value })} />
                    <FormButton type="button" pending={testing.busy} pendingLabel={tc('testing')} onClick={runTest}>{tc('runTest')}</FormButton>
                    <IconButton icon={X} label={tc('closeTest')} onClick={() => setTesting(null)} />
                  </div>
                  {testing.result && (
                    <div role="status" className="text-xs">
                      <p className={`break-words ${testing.result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                        {resultText(testing.result)}
                      </p>
                      {testing.result.bodyExcerpt && <pre dir="ltr" className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{testing.result.bodyExcerpt}</pre>}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
