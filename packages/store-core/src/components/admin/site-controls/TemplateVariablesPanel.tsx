'use client'

import { useEffect, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'
import { SectionCard } from '@/components/admin/site-controls/controls'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { phoneCountry } from '@/lib/shared/phone'
import { ABROAD_NAME_SAMPLES, BUILTIN_VARIABLE_KEYS, VARIABLE_KEY_RE, type TemplateVariableDef } from '@/lib/templates/variables-shared'

interface CustomVar {
  id: string
  key: string
  label: string
  description: string
  value: string
  isEnabled: boolean
}

type Draft = Omit<CustomVar, 'id'>

const EMPTY: Draft = { key: '', label: '', description: '', value: '', isEnabled: true }

// phone-controls: keep (also on the textarea; admin inputs get the control height from globals.css)
const INPUT =
  'w-full min-w-0 px-3 py-2 text-sm border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500'
const BTN_PRIMARY =
  'inline-flex h-control items-center justify-center whitespace-nowrap px-3 bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-sm font-semibold transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed'
const BTN_GHOST =
  'inline-flex h-control items-center justify-center whitespace-nowrap px-3 border border-border-secondary rounded-lg text-sm text-foreground hover:bg-surface transition-colors disabled:opacity-50'

function KeyChip({ k }: { k: string }) {
  return (
    <code className="inline-block px-1.5 py-0.5 rounded bg-surface border border-border-default text-xs font-mono text-foreground">
      {`{${k}}`}
    </code>
  )
}

// Returns the id of admin.core.siteControls.templateVariables.keyErrors.<id>.
function keyError(key: string): '' | 'required' | 'format' | 'builtIn' {
  if (!key) return 'required'
  if (!VARIABLE_KEY_RE.test(key)) return 'format'
  if (BUILTIN_VARIABLE_KEYS.has(key)) return 'builtIn'
  return ''
}

function VariableForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Draft
  busy: boolean
  onSave: (d: Draft) => void
  onCancel?: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [d, setD] = useState<Draft>(initial)
  const err = d.key ? keyError(d.key) : ''
  const canSave = !busy && !keyError(d.key) && d.label.trim().length > 0
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <input
            value={d.key}
            onChange={e => setD({ ...d, key: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
            placeholder={t('siteControls.templateVariables.keyPlaceholder')}
            maxLength={64}
            className={`${INPUT} font-mono`}
          />
          {/* i18n-keys: admin.core.siteControls.templateVariables.keyErrors.* */}
          {err && <p className="text-xs text-red-600 mt-1">{t(`siteControls.templateVariables.keyErrors.${err}`)}</p>}
        </div>
        <input
          value={d.label}
          onChange={e => setD({ ...d, label: e.target.value })}
          placeholder={t('siteControls.templateVariables.labelPlaceholder')}
          maxLength={120}
          className={INPUT}
        />
      </div>
      <input
        value={d.description}
        onChange={e => setD({ ...d, description: e.target.value })}
        placeholder={t('siteControls.templateVariables.descriptionPlaceholder')}
        className={INPUT}
      />
      <textarea
        value={d.value}
        onChange={e => setD({ ...d, value: e.target.value })}
        placeholder={t('siteControls.templateVariables.valuePlaceholder')}
        rows={2}
        className={INPUT}
      />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="inline-flex items-center gap-2 text-sm text-foreground max-md:min-h-11">
          <input type="checkbox" checked={d.isEnabled} onChange={e => setD({ ...d, isEnabled: e.target.checked })} />
          {t('siteControls.templateVariables.enabled')}
        </label>
        <div className="flex gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} className={BTN_GHOST}>
              {tc('actions.cancel')}
            </button>
          )}
          <button type="button" onClick={() => onSave(d)} disabled={!canSave} className={BTN_PRIMARY}>
            {tc('actions.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function TemplateVariablesPanel() {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  // A sample number of the store's country; India's is the variable's own.
  const region = useStoreConfig().region
  const example = region?.isIndia === false ? phoneCountry(region.country) : null
  const phone = example ? `+${example.code} ${example.example ?? ''}`.trim() : null
  const [builtIns, setBuiltIns] = useState<TemplateVariableDef[]>([])
  const [custom, setCustom] = useState<CustomVar[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canWrite = useCanWrite('settings:write')
  const confirm = useConfirm()

  async function remove(v: CustomVar) {
    if (!(await confirm({ title: t('siteControls.templateVariables.deleteTitle'), message: t('siteControls.templateVariables.deleteMessage', { label: v.label }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    await call(`/api/admin/template-variables/${v.id}`, 'DELETE')
  }

  async function load() {
    const res = await fetch('/api/admin/template-variables', { credentials: 'include' })
    if (!res.ok) return
    const d = await res.json()
    setBuiltIns((d.variables || []).filter((v: TemplateVariableDef) => v.builtIn))
    setCustom(d.custom || [])
  }

  useEffect(() => {
    load()
  }, [])

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        const field = d.fields ? Object.values(d.fields)[0] : ''
        throw new Error((field as string) || d.error || t('siteControls.templateVariables.requestFailed'))
      }
      await load()
      return true
    } catch (e: any) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <SectionCard
      title={t('siteControls.templateVariables.title')}
      description={t('siteControls.templateVariables.description')}
    >
      <div className="space-y-5 max-md:space-y-4">
        <div>
          <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2">{t('siteControls.templateVariables.builtIn')}</p>
          <div className="divide-y divide-border-default border border-border-default rounded-lg">
            {/* i18n-keys: admin.core.siteControls.templateVariables.builtins.* */}
            {builtIns.map(v => {
              const known = BUILTIN_VARIABLE_KEYS.has(v.key)
              return (
                <div key={v.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <KeyChip k={v.key} />
                  <span className="text-sm font-medium text-foreground">{known ? t(`siteControls.templateVariables.builtins.${v.key}.label`) : v.label}</span>
                  <span className="text-xs text-foreground-muted flex-1 min-w-[12rem]">{known ? t(`siteControls.templateVariables.builtins.${v.key}.description`) : v.description}</span>
                  <span className="text-xs text-foreground-muted italic [overflow-wrap:anywhere]">{t('siteControls.eg', { value: (v.key === 'store_phone' && phone) || (example && ABROAD_NAME_SAMPLES[v.key]) || v.sample })}</span>
                </div>
              )
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('siteControls.templateVariables.custom')}</p>
            {canWrite && !adding && (
              <button type="button" onClick={() => setAdding(true)} disabled={busy} className={BTN_GHOST}>
                {t('siteControls.templateVariables.addVariable')}
              </button>
            )}
          </div>
          {adding && (
            <div className="border border-border-default rounded-lg p-3 mb-3">
              <VariableForm
                initial={EMPTY}
                busy={busy}
                onCancel={() => setAdding(false)}
                onSave={async d => {
                  if (await call('/api/admin/template-variables', 'POST', d)) setAdding(false)
                }}
              />
            </div>
          )}
          {custom.length === 0 && !adding ? (
            <p className="text-xs text-foreground-muted italic">{t('siteControls.templateVariables.none')}</p>
          ) : (
            <div className="divide-y divide-border-default border border-border-default rounded-lg">
              {custom.map(v =>
                editing === v.id ? (
                  <div key={v.id} className="p-3">
                    <VariableForm
                      initial={v}
                      busy={busy}
                      onCancel={() => setEditing(null)}
                      onSave={async d => {
                        if (await call(`/api/admin/template-variables/${v.id}`, 'PATCH', d)) setEditing(null)
                      }}
                    />
                  </div>
                ) : (
                  <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <KeyChip k={v.key} />
                    <span
                      className={`text-sm font-medium ${v.isEnabled ? 'text-foreground' : 'text-foreground-muted line-through'}`}
                    >
                      {v.label}
                    </span>
                    <span className="text-xs text-foreground-muted flex-1 min-w-[12rem] truncate" title={v.value}>
                      {v.value || <em>{t('siteControls.templateVariables.empty')}</em>}
                    </span>
                    <div className="ms-auto flex shrink-0 items-center gap-1">
                      <label className="me-1 inline-flex items-center gap-1.5 text-xs text-foreground-muted max-md:min-h-11">
                        <input
                          type="checkbox"
                          checked={v.isEnabled}
                          disabled={busy || !canWrite}
                          onChange={e =>
                            call(`/api/admin/template-variables/${v.id}`, 'PATCH', { isEnabled: e.target.checked })
                          }
                        />
                        {t('siteControls.templateVariables.enabled')}
                      </label>
                      {canWrite && (
                        <>
                          <IconButton icon={Pencil} label={tc('actions.edit')} size="sm" onClick={() => setEditing(v.id)} disabled={busy} />
                          <IconButton
                            icon={Trash2}
                            label={tc('actions.delete')}
                            size="sm"
                            variant="danger"
                            onClick={() => remove(v)}
                            disabled={busy}
                          />
                        </>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>
          )}
          {error && <p className="text-xs text-red-600 mt-2 [overflow-wrap:anywhere]">{error}</p>}
        </div>
      </div>
    </SectionCard>
  )
}
