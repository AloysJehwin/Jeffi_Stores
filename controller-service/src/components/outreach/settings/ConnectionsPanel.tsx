'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, X, Zap } from 'lucide-react'
import { api, Badge } from '@/components/admin/kit/core'
import { fieldInputCls, FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { WF_API } from '../workflows/types'

type Kind = 'header' | 'bearer' | 'basic' | 'query' | 'hmac' | 'oauth2_client_credentials'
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

const KINDS: { value: Kind; label: string; slots: string[] }[] = [
  { value: 'bearer', label: 'Bearer token', slots: ['Token'] },
  { value: 'header', label: 'API key in a header', slots: ['Key'] },
  { value: 'basic', label: 'Basic auth', slots: ['Username', 'Password'] },
  { value: 'query', label: 'API key in the URL', slots: ['Key'] },
  { value: 'hmac', label: 'HMAC-signed body', slots: ['Signing secret'] },
  { value: 'oauth2_client_credentials', label: 'OAuth2 client credentials', slots: ['Client id', 'Client secret'] },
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
    else toast.error(list.data.error || 'Could not load the connections')
    if (names.ok) setAvailable(names.data.secrets)
  }, [toast])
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
    if (!ok) return toast.error(data.error || 'Could not save the connection')
    toast.success('Connection saved')
    setDraft(null)
    await load()
  }
  async function remove(c: View) {
    const { ok, data } = await api(`${WF_API}/connections/${c.id}`, { method: 'DELETE' })
    if (!ok) return toast.error(data.error || 'Could not delete the connection')
    toast.success('Connection deleted')
    await load()
  }
  async function runTest() {
    if (!testing) return
    setTesting({ ...testing, busy: true, result: undefined })
    const { ok, data } = await api<TestResult>(`${WF_API}/connections/${testing.id}/test`, { method: 'POST', json: testing.url ? { url: testing.url } : {} })
    setTesting(t => (t ? { ...t, busy: false, result: ok ? (data as TestResult) : { ok: false, status: 0, ms: 0, bodyExcerpt: '', error: data.error || 'The test failed' } } : t))
  }

  const slots = draft ? slotsOf(draft.kind) : []
  const complete = !!draft && draft.name.trim() !== '' && draft.secretNames.length === slots.length && draft.secretNames.every(n => /^[A-Z][A-Z0-9_]{0,63}$/.test(n)) && (draft.kind !== 'oauth2_client_credentials' || !!draft.settings.tokenUrl)

  return (
    <Card
      title="Connections"
      hint="Named auth for the HTTP request node. A connection names its secrets; the values stay in the platform secrets."
      action={canWrite && !draft ? <IconButton icon={Plus} label="New connection" onClick={() => setDraft(blank())} /> : undefined}
    >
      {draft && (
        <div className="mb-4 space-y-3 rounded-lg border border-border-default p-3" data-testid="connection-form">
          <FormField label="Name" htmlFor="conn-name">
            <TextInput id="conn-name" value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          <FormField label="Auth" htmlFor="conn-kind">
            <select id="conn-kind" className={fieldInputCls} value={draft.kind} onChange={e => setKind(e.target.value as Kind)}>
              {KINDS.map(k => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
          </FormField>
          {slots.map((slot, i) => (
            <FormField key={slot} label={`${slot}: secret name`} htmlFor={`conn-secret-${i}`} hint="The name after WORKFLOW_SECRET_, in capitals.">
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
          <FormField label="Base URL (optional)" htmlFor="conn-base" hint="When set, the node's URL may be a path and the auth only goes to this host.">
            <TextInput id="conn-base" value={draft.settings.baseUrl ?? ''} placeholder="https://api.example.com" onChange={e => setSetting('baseUrl', e.target.value)} />
          </FormField>
          {draft.kind === 'header' && (
            <FormField label="Header name" htmlFor="conn-header">
              <TextInput id="conn-header" value={draft.settings.headerName ?? ''} placeholder="X-API-Key" onChange={e => setSetting('headerName', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'query' && (
            <FormField label="Parameter name" htmlFor="conn-query">
              <TextInput id="conn-query" value={draft.settings.queryName ?? ''} placeholder="api_key" onChange={e => setSetting('queryName', e.target.value)} />
            </FormField>
          )}
          {draft.kind === 'hmac' && (
            <>
              <FormField label="Signature header" htmlFor="conn-hmac-header">
                <TextInput id="conn-hmac-header" value={draft.settings.hmacHeader ?? ''} placeholder="X-Signature" onChange={e => setSetting('hmacHeader', e.target.value)} />
              </FormField>
              <FormField label="Algorithm" htmlFor="conn-hmac-alg">
                <select id="conn-hmac-alg" className={fieldInputCls} value={draft.settings.hmacAlgorithm ?? 'sha256'} onChange={e => setSetting('hmacAlgorithm', e.target.value)}>
                  <option value="sha256">SHA-256</option>
                  <option value="sha512">SHA-512</option>
                  <option value="sha1">SHA-1</option>
                </select>
              </FormField>
            </>
          )}
          {draft.kind === 'oauth2_client_credentials' && (
            <>
              <FormField label="Token URL" htmlFor="conn-token-url" required>
                <TextInput id="conn-token-url" value={draft.settings.tokenUrl ?? ''} placeholder="https://auth.example.com/oauth/token" onChange={e => setSetting('tokenUrl', e.target.value)} />
              </FormField>
              <FormField label="Scope (optional)" htmlFor="conn-scope">
                <TextInput id="conn-scope" value={draft.settings.scope ?? ''} onChange={e => setSetting('scope', e.target.value)} />
              </FormField>
            </>
          )}
          <div className="flex items-center gap-2">
            <FormButton type="button" pending={saving} pendingLabel="Saving…" disabled={!complete} onClick={save}>Save connection</FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setDraft(null)}>Cancel</FormButton>
          </div>
        </div>
      )}

      {!items ? (
        <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
      ) : !items.length ? (
        <p className="py-4 text-center text-sm text-foreground-muted">No connections yet.</p>
      ) : (
        <ul className="divide-y divide-border-default/60 text-sm">
          {items.map(c => (
            <li key={c.id} className="space-y-2 px-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.name}</span>
                <Badge>{KINDS.find(k => k.value === c.kind)?.label ?? c.kind}</Badge>
                <span className="ml-auto flex items-center gap-1">
                  <IconButton icon={Zap} label={`Test ${c.name}`} onClick={() => setTesting({ id: c.id, url: c.settings.baseUrl ?? '', busy: false })} disabled={!canWrite} />
                  {canWrite && <IconButton icon={Pencil} label={`Edit ${c.name}`} onClick={() => edit(c)} />}
                  {canWrite && <IconButton icon={Trash2} variant="danger" label={`Delete ${c.name}`} onClick={() => void remove(c)} />}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {c.secrets.map(s => (
                  <span key={`${s.slot}-${s.name}`} className="flex items-center gap-1 font-mono">
                    {s.name}
                    <Badge tone={s.set ? 'green' : 'red'}>{s.set ? 'set' : 'missing'}</Badge>
                  </span>
                ))}
              </div>
              <p className="break-all font-mono text-[11px] text-foreground-muted">id {c.id}</p>
              {uses[c.id] ? (
                <p className="text-xs text-foreground-muted">
                  {uses[c.id].length ? `Used by ${uses[c.id].map(u => `${u.name}${u.published ? '' : ' (draft)'}`).join(', ')}` : 'Not used by any workflow'}
                </p>
              ) : (
                <button type="button" className="text-xs text-accent-500 hover:underline" onClick={() => void loadUses(c.id)}>Used by…</button>
              )}
              {testing?.id === c.id && (
                <div className="space-y-2 rounded-lg bg-surface-secondary p-2" data-testid="connection-test">
                  <div className="flex items-center gap-2">
                    <TextInput aria-label="Test URL" value={testing.url} placeholder="https://api.example.com/me" onChange={e => setTesting({ ...testing, url: e.target.value })} />
                    <FormButton type="button" pending={testing.busy} pendingLabel="Testing…" onClick={runTest}>Run test</FormButton>
                    <IconButton icon={X} label="Close test" onClick={() => setTesting(null)} />
                  </div>
                  {testing.result && (
                    <div role="status" className="text-xs">
                      <p className={testing.result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                        {testing.result.ok ? 'Worked' : 'Failed'}{testing.result.status ? `: HTTP ${testing.result.status}` : ''}{testing.result.ms ? ` in ${testing.result.ms} ms` : ''}{testing.result.error ? `: ${testing.result.error}` : ''}
                      </p>
                      {testing.result.bodyExcerpt && <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{testing.result.bodyExcerpt}</pre>}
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
