'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Zap } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import {
  ADAPTER_LABEL, GENERIC_TEMPLATES, KIND_ADAPTERS, REGISTRY_URL, suggestEnv,
  type ProviderKind, type RegistryProviderView, type TestOutcome,
} from '@controller/lib/provider-registry/model'
import ModelsEditor, { modelsBody, toModelDraft, type ModelDraft } from './ModelsEditor'

// Add or edit a registry row. A coded provider takes only its label, order, switch and (AI) extra models. The key is
// never typed here: the row names the PROVIDER_* env var it is read from, set with infra/scripts/set-gateway-key.sh.

interface Draft {
  slug: string
  label: string
  adapter: string
  baseUrl: string
  keyEnv: string
  hookEnv: string
  authHeader: string
  apiVersion: string
  timeoutMs: string
  maxTokensParam: string
  headers: string
  config: string
  priority: string
  enabled: boolean
  models: ModelDraft[]
}


function initial(kind: ProviderKind, p: RegistryProviderView | null): Draft {
  const c = (p?.config ?? {}) as Record<string, unknown>
  const headers = (c.headers ?? {}) as Record<string, string>
  return {
    slug: p?.slug ?? '',
    label: p?.label ?? '',
    adapter: p?.adapter ?? KIND_ADAPTERS[kind][0] ?? '',
    baseUrl: p?.baseUrl ?? '',
    keyEnv: p?.credentials.api_key ?? '',
    hookEnv: p?.credentials.webhook_token ?? '',
    authHeader: String(c.authHeader ?? ''),
    apiVersion: String(c.apiVersion ?? ''),
    timeoutMs: c.timeoutMs != null ? String(c.timeoutMs) : '',
    maxTokensParam: String(c.maxTokensParam ?? ''),
    headers: Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n'),
    config: kind === 'ai' ? '' : JSON.stringify(p ? c : GENERIC_TEMPLATES[kind] ?? {}, null, 2),
    priority: String(p?.priority ?? 100),
    enabled: p?.enabled ?? true,
    models: (p?.models ?? []).map(toModelDraft),
  }
}

function aiConfig(d: Draft): Record<string, unknown> {
  const headers = Object.fromEntries(
    d.headers.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const at = l.indexOf(':')
      return at > 0 ? [l.slice(0, at).trim(), l.slice(at + 1).trim()] : [l, '']
    })
  )
  const out: Record<string, unknown> = {}
  if (d.authHeader) out.authHeader = d.authHeader
  if (d.apiVersion.trim()) out.apiVersion = d.apiVersion.trim()
  if (d.timeoutMs.trim()) out.timeoutMs = Number(d.timeoutMs)
  if (d.maxTokensParam) out.maxTokensParam = d.maxTokensParam
  if (Object.keys(headers).length) out.headers = headers
  return out
}

export default function ProviderDialog({ kind, provider, onClose, onSaved }: { kind: ProviderKind; provider: RegistryProviderView | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('controller.console')
  const [d, setD] = useState<Draft>(() => initial(kind, provider))
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<TestOutcome | null>(null)
  const set = (patch: Partial<Draft>) => setD(prev => ({ ...prev, ...patch }))
  const builtin = !!provider?.builtin
  const isNew = !provider

  const build = (): Record<string, unknown> | null => {
    const body: Record<string, unknown> = { label: d.label, priority: Number(d.priority), enabled: d.enabled }
    if (kind === 'ai') {
      const m = modelsBody(d.models)
      if (m.error) {
        setError(t('providers.registry.form.badModelConfig', { model: m.error }))
        return null
      }
      body.models = m.models
    }
    if (builtin) return body
    let config: unknown = {}
    if (kind === 'ai') config = aiConfig(d)
    else {
      try { config = d.config.trim() ? JSON.parse(d.config) : {} } catch {
        setError(t('providers.registry.form.badConfig'))
        return null
      }
    }
    const credentials: Record<string, string> = { api_key: d.keyEnv.trim() }
    if (kind !== 'ai' && d.hookEnv.trim()) credentials.webhook_token = d.hookEnv.trim()
    Object.assign(body, { baseUrl: d.baseUrl, config, credentials })
    if (isNew) Object.assign(body, { kind, slug: d.slug.trim(), adapter: d.adapter })
    return body
  }

  const save = async () => {
    setError(null)
    const body = build()
    if (!body) return
    setSaving(true)
    const r = isNew
      ? await api(REGISTRY_URL, { method: 'POST', json: body })
      : await api(`${REGISTRY_URL}/${provider!.id}`, { method: 'PATCH', json: body })
    setSaving(false)
    if (r.ok) onSaved()
    else setError(r.data.error || t('providers.registry.saveFailed'))
  }

  // An AI draft is tested before it is saved, on the gateway, with the key from the gateway's own env.
  const test = async () => {
    setError(null)
    setResult(null)
    const body = build()
    if (!body) return
    setTesting(true)
    const r = await api<TestOutcome>(`${REGISTRY_URL}/test`, { method: 'POST', json: { ...body, kind, slug: d.slug.trim() || provider?.slug, adapter: d.adapter } })
    setTesting(false)
    setResult(r.ok ? r.data : { ok: false, message: r.data.error || t('providers.registry.testFailed') })
  }

  const envHint = d.keyEnv.trim() || (d.slug ? suggestEnv(d.slug) : 'PROVIDER_ACME_API_KEY')
  const title = isNew ? t('providers.registry.form.addTitle', { kind: t(`providers.registry.kinds.${kind}`) }) : t('providers.registry.form.editTitle', { name: provider!.label })

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={builtin ? t('providers.registry.form.codedNote') : undefined}
      size="lg"
      footer={
        <>
          {kind === 'ai' && !builtin && (
            <FormButton type="button" variant="secondary" icon={Zap} pending={testing} onClick={() => void test()}>
              {t('providers.registry.form.test')}
            </FormButton>
          )}
          <FormButton type="button" variant="secondary" onClick={onClose}>{t('providers.registry.form.cancel')}</FormButton>
          <FormButton type="button" pending={saving} onClick={() => void save()}>{t('providers.registry.form.save')}</FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('providers.registry.form.label')} htmlFor="reg-label" required>
            <TextInput id="reg-label" value={d.label} onChange={e => set({ label: e.target.value })} />
          </FormField>
          {!builtin && (
            <FormField label={t('providers.registry.form.slug')} htmlFor="reg-slug" required hint={t('providers.registry.form.slugHint')}>
              <TextInput id="reg-slug" value={d.slug} disabled={!isNew} onChange={e => set({ slug: e.target.value.toLowerCase() })} placeholder="openrouter" />
            </FormField>
          )}
          {!builtin && (
            <FormField label={t('providers.registry.form.adapter')}>
              <AdminSelect value={d.adapter} disabled={!isNew} onChange={v => set({ adapter: v })} options={KIND_ADAPTERS[kind].map(a => ({ value: a, label: ADAPTER_LABEL[a] ?? a }))} />
            </FormField>
          )}
          <FormField label={t('providers.registry.form.priority')} htmlFor="reg-priority" hint={t('providers.registry.form.priorityHint')}>
            <NumberInput id="reg-priority" min={0} max={10000} value={d.priority} onChange={e => set({ priority: e.target.value })} />
          </FormField>
        </div>

        {!builtin && (
          <>
            <FormField label={t('providers.registry.form.baseUrl')} htmlFor="reg-url" required hint={t(`providers.registry.form.baseUrlHint.${kind === 'ai' ? d.adapter : 'generic'}`)}>
              <TextInput id="reg-url" value={d.baseUrl} onChange={e => set({ baseUrl: e.target.value })} placeholder="https://api.example.com/v1" />
            </FormField>
            <FormField label={t('providers.registry.form.keyEnv')} htmlFor="reg-key" hint={t(kind === 'ai' ? 'providers.registry.form.keyEnvHint' : 'providers.registry.form.keyEnvHintStore', { env: envHint })}>
              <TextInput id="reg-key" className="font-mono" value={d.keyEnv} onChange={e => set({ keyEnv: e.target.value.toUpperCase() })} placeholder={envHint} />
            </FormField>
            {kind === 'courier' && (
              <FormField label={t('providers.registry.form.hookEnv')} htmlFor="reg-hook" hint={t('providers.registry.form.hookEnvHint', { slug: d.slug || 'slug' })}>
                <TextInput id="reg-hook" className="font-mono" value={d.hookEnv} onChange={e => set({ hookEnv: e.target.value.toUpperCase() })} placeholder={d.slug ? suggestEnv(d.slug, 'webhook_token') : 'PROVIDER_ACME_WEBHOOK_TOKEN'} />
              </FormField>
            )}
          </>
        )}

        {!builtin && kind === 'ai' && (
          <div className="grid gap-4 sm:grid-cols-2">
            {d.adapter !== 'gemini' && (
              <FormField label={t('providers.registry.form.authHeader')}>
                <AdminSelect
                  value={d.authHeader}
                  onChange={v => set({ authHeader: v })}
                  options={[{ value: '', label: t('providers.registry.form.authDefault') }, ...['bearer', 'api-key', 'x-api-key'].map(v => ({ value: v, label: v }))]}
                />
              </FormField>
            )}
            {d.adapter === 'openai_compatible' && (
              <FormField label={t('providers.registry.form.maxTokensParam')}>
                <AdminSelect
                  value={d.maxTokensParam}
                  onChange={v => set({ maxTokensParam: v })}
                  options={[{ value: '', label: 'max_tokens' }, { value: 'max_completion_tokens', label: 'max_completion_tokens' }]}
                />
              </FormField>
            )}
            <FormField label={t('providers.registry.form.apiVersion')} htmlFor="reg-version" hint={t('providers.registry.form.apiVersionHint')}>
              <TextInput id="reg-version" value={d.apiVersion} onChange={e => set({ apiVersion: e.target.value })} />
            </FormField>
            <FormField label={t('providers.registry.form.timeout')} htmlFor="reg-timeout">
              <NumberInput id="reg-timeout" min={1000} max={600000} value={d.timeoutMs} onChange={e => set({ timeoutMs: e.target.value })} placeholder="120000" />
            </FormField>
            <FormField label={t('providers.registry.form.headers')} htmlFor="reg-headers" span={2} hint={t('providers.registry.form.headersHint')}>
              <TextArea id="reg-headers" rows={2} className="font-mono text-xs" value={d.headers} onChange={e => set({ headers: e.target.value })} placeholder="HTTP-Referer: https://jeffistores.in" />
            </FormField>
          </div>
        )}

        {!builtin && kind !== 'ai' && (
          <FormField label={t('providers.registry.form.config')} htmlFor="reg-config" hint={t('providers.registry.form.configHint')}>
            <TextArea id="reg-config" rows={12} className="font-mono text-xs" value={d.config} onChange={e => set({ config: e.target.value })} />
          </FormField>
        )}

        <div className="flex items-center gap-2">
          <Toggle checked={d.enabled} onChange={v => set({ enabled: v })} label={t('providers.registry.form.enabled')} />
        </div>

        {kind === 'ai' && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">{t('providers.registry.models.title')}</h3>
            <p className="text-xs text-foreground-muted">{t(builtin ? 'providers.registry.models.codedHint' : 'providers.registry.models.hint')}</p>
            <ModelsEditor models={d.models} custom={!builtin} onChange={models => set({ models })} />
          </section>
        )}

        {result && (
          <p role="status" className={`text-sm ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{result.message}</p>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}
