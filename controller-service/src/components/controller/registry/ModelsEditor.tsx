'use client'

import { useTranslations } from 'next-intl'
import { Plus, Trash2 } from 'lucide-react'
import { FormButton, FormField, MoneyInput, TextArea, TextInput } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { iconBtn } from '@/components/admin/providers/parts'
import { AI_CAPABILITIES, PRICE_UNITS, type AiCapability, type RegistryModelView } from '@controller/lib/provider-registry/model'

// An AI provider's models: what each serves, which it is the default for, and its cost per unit. The wallet price is
// the cost times the AI margin, set on Pricing; nothing here sets a price.

export interface ModelDraft {
  modelId: string
  label: string
  capabilities: AiCapability[]
  defaultFor: AiCapability[]
  enabled: boolean
  config: string
  costs: Record<string, string>
}

export const toModelDraft = (m: RegistryModelView): ModelDraft => ({
  modelId: m.modelId,
  label: m.label === m.modelId ? '' : m.label,
  capabilities: m.capabilities,
  defaultFor: m.defaultFor,
  enabled: m.enabled,
  config: Object.keys(m.config).length ? JSON.stringify(m.config) : '',
  costs: Object.fromEntries(Object.entries(m.costs).map(([u, v]) => [u, String(v)])),
})

const EMPTY: ModelDraft = { modelId: '', label: '', capabilities: ['text'], defaultFor: [], enabled: true, config: '', costs: {} }

/** The body's models, or the first problem to show. */
export function modelsBody(models: ModelDraft[]): { models?: unknown[]; error?: string } {
  const out: unknown[] = []
  for (const m of models) {
    let config: unknown = {}
    if (m.config.trim()) {
      try { config = JSON.parse(m.config) } catch { return { error: m.modelId || '?' } }
    }
    const units = new Set(m.capabilities.flatMap(c => PRICE_UNITS[c]))
    out.push({
      modelId: m.modelId.trim(),
      label: m.label.trim() || m.modelId.trim(),
      capabilities: m.capabilities,
      defaultFor: m.defaultFor.filter(c => m.capabilities.includes(c)),
      enabled: m.enabled,
      config,
      costs: Object.fromEntries(Object.entries(m.costs).filter(([u, v]) => units.has(u) && v.trim() !== '')),
    })
  }
  return { models: out }
}

function Chips({ all, on, label, onChange }: { all: readonly AiCapability[]; on: AiCapability[]; label: string; onChange: (v: AiCapability[]) => void }) {
  const t = useTranslations('controller.console')
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {all.map(c => {
        const pressed = on.includes(c)
        return (
          <button
            key={c}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(pressed ? on.filter(x => x !== c) : [...on, c])}
            className={`h-7 max-md:h-control rounded-md border px-2 text-xs ${pressed ? 'border-accent-500 bg-accent-500 text-white' : 'border-border-default text-foreground hover:bg-surface-secondary'}`}
          >
            {t(`providers.registry.caps.${c}`)}
          </button>
        )
      })}
    </div>
  )
}

export default function ModelsEditor({ models, onChange, custom }: { models: ModelDraft[]; onChange: (m: ModelDraft[]) => void; custom: boolean }) {
  const t = useTranslations('controller.console')
  const caps = custom ? AI_CAPABILITIES.filter(c => c !== 'video') : AI_CAPABILITIES
  const set = (i: number, patch: Partial<ModelDraft>) => onChange(models.map((m, j) => (j === i ? { ...m, ...patch } : m)))
  return (
    <div className="space-y-3">
      {models.map((m, i) => {
        const units = [...new Set(m.capabilities.flatMap(c => PRICE_UNITS[c]))]
        return (
          <fieldset key={i} className="space-y-3 rounded-lg border border-border-default p-3">
            <legend className="sr-only">{m.modelId || t('providers.registry.models.newModel')}</legend>
            <div className="flex items-start gap-2">
              <div className="grid flex-1 gap-3 sm:grid-cols-2">
                <FormField label={t('providers.registry.models.id')} htmlFor={`model-${i}-id`} required>
                  <TextInput id={`model-${i}-id`} value={m.modelId} onChange={e => set(i, { modelId: e.target.value })} placeholder="vendor/model-name" />
                </FormField>
                <FormField label={t('providers.registry.models.label')} htmlFor={`model-${i}-label`}>
                  <TextInput id={`model-${i}-label`} value={m.label} onChange={e => set(i, { label: e.target.value })} />
                </FormField>
              </div>
              <div className="flex items-center gap-1 pt-6">
                <Toggle size="sm" checked={m.enabled} ariaLabel={t('providers.registry.models.enabled', { name: m.modelId })} onChange={v => set(i, { enabled: v })} />
                <button type="button" className={`${iconBtn} relative max-md:hit-44`} aria-label={t('providers.registry.models.remove', { name: m.modelId })} onClick={() => onChange(models.filter((_, j) => j !== i))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <FormField label={t('providers.registry.models.serves')}>
              <Chips all={caps} on={m.capabilities} label={t('providers.registry.models.serves')} onChange={v => set(i, { capabilities: v, defaultFor: m.defaultFor.filter(c => v.includes(c)) })} />
            </FormField>
            {m.capabilities.length > 0 && (
              <FormField label={t('providers.registry.models.defaultFor')} hint={t('providers.registry.models.defaultForHint')}>
                <Chips all={m.capabilities} on={m.defaultFor} label={t('providers.registry.models.defaultFor')} onChange={v => set(i, { defaultFor: v })} />
              </FormField>
            )}
            {units.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {units.map(u => (
                  <FormField key={u} label={t(`providers.registry.units.${u}`)} htmlFor={`model-${i}-${u}`}>
                    <MoneyInput id={`model-${i}-${u}`} inputMode="decimal" value={m.costs[u] ?? ''} onChange={e => set(i, { costs: { ...m.costs, [u]: e.target.value } })} />
                  </FormField>
                ))}
              </div>
            )}
            <FormField label={t('providers.registry.models.config')} htmlFor={`model-${i}-config`} hint={t('providers.registry.models.configHint')}>
              <TextArea id={`model-${i}-config`} rows={2} className="font-mono text-xs" value={m.config} onChange={e => set(i, { config: e.target.value })} placeholder='{"dimensions": 768}' />
            </FormField>
          </fieldset>
        )
      })}
      <p className="text-xs text-foreground-muted">{t('providers.registry.models.priceHint')}</p>
      <FormButton type="button" variant="secondary" icon={Plus} onClick={() => onChange([...models, { ...EMPTY }])}>
        {t('providers.registry.models.add')}
      </FormButton>
    </div>
  )
}
