'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { Dialog } from '@/components/admin/kit/dialog'
import { adTextLength } from '@/lib/google-ads/limits'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import type { AiActionScope } from '@/lib/auth/ai-scope'
import type { EnrichFormat } from '@/lib/ai/enrich-field'

// Small form pieces shared by the campaign wizard and the add-assets dialog.

import { inputCls, btnPrimary, btnGhost } from '@/components/admin/kit/core'
export { inputCls, btnPrimary, btnGhost }

export function Field({ label, hint, children, className = '' }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="block text-xs font-medium text-foreground-secondary">{label}</span>
      {children}
      {hint && <span className="block text-xs text-foreground-muted">{hint}</span>}
    </label>
  )
}

export function CharCount({ value, max }: { value: string; max: number }) {
  const t = useTranslations('admin.marketing')
  const n = adTextLength(value)
  return (
    <span className={`text-[11px] tabular-nums ${n > max ? 'text-red-500 font-medium' : 'text-foreground-muted'}`} aria-label={t('googleAds.wizard.fields.charCount', { count: n, max })}>
      {n}/{max}
    </span>
  )
}

/** "Enrich with AI" on an ad text: who may run it, where it is sent and what the ad is about. */
export interface AdTextAi {
  scope: AiActionScope
  endpoint?: string
  context?: string
  format?: EnrichFormat
  label?: string
}

/** The store admin's sparkle for an ad text: its own enrich route, with what this ad is about. */
export const storeAdAi = (format: EnrichFormat, about: (string | false | null | undefined)[]): AdTextAi => ({
  scope: 'google_ads_campaigns:write',
  format,
  context: about.filter(Boolean).join('. '),
})

/** One text input with a live character counter against Google's limit. */
export function LimitedInput({
  value,
  onChange,
  max,
  placeholder,
  ariaLabel,
  ai,
}: {
  value: string
  onChange: (v: string) => void
  max: number
  placeholder?: string
  ariaLabel?: string
  ai?: AdTextAi
}) {
  const over = adTextLength(value) > max
  const input = (
    <input
      className={`${inputCls} min-w-0 ${ai ? 'pr-9' : ''} ${over ? 'border-red-500 focus:ring-red-500/40' : ''}`}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-invalid={over}
      onChange={e => onChange(e.target.value)}
    />
  )
  return (
    <div className="flex items-center gap-2">
      {ai ? (
        <div className="min-w-0 flex-1">
          <AIEnrichButton fieldLabel={ai.label ?? ariaLabel ?? ''} value={value} onChange={onChange} scope={ai.scope} endpoint={ai.endpoint} context={ai.context} format={ai.format ?? 'ad_headline'} maxLength={max} write>
            {input}
          </AIEnrichButton>
        </div>
      ) : (
        input
      )}
      <CharCount value={value} max={max} />
    </div>
  )
}

/** A list of ad texts (headlines, descriptions, callouts) with counters, add/remove and an AI slot. */
export function TextList({
  label,
  items,
  onChange,
  max,
  min = 0,
  maxItems,
  placeholder,
  action,
  ai,
}: {
  label: string
  items: string[]
  onChange: (items: string[]) => void
  max: number
  min?: number
  maxItems: number
  placeholder?: string
  action?: ReactNode
  ai?: AdTextAi
}) {
  const t = useTranslations('admin.marketing')
  const filledCount = items.filter(s => s.trim()).length
  // Each item is written knowing the others, so the AI does not repeat them.
  const itemAi = (i: number): AdTextAi | undefined => {
    if (!ai) return undefined
    const others = items.filter((x, j) => j !== i && x.trim())
    const context = [ai.context, others.length ? `Other ${label.toLowerCase()} in this ad (write a different one): ${others.join(' | ')}` : ''].filter(Boolean).join('. ')
    return { ...ai, label: `${label} ${i + 1}`, context }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="min-w-0 text-xs font-medium text-foreground-secondary">
          {label}{' '}
          <span className={filledCount < min ? 'text-red-500' : 'text-foreground-muted'}>
            {t('googleAds.wizard.fields.listLimits', { filled: filledCount, maxItems, min, max })}
          </span>
        </span>
        {action}
      </div>
      {items.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <LimitedInput value={v} max={max} placeholder={placeholder} ariaLabel={t('googleAds.wizard.fields.itemAria', { label, number: i + 1 })} ai={itemAi(i)} onChange={nv => onChange(items.map((x, j) => (j === i ? nv : x)))} />
          </div>
          <button type="button" aria-label={t('googleAds.wizard.fields.removeItemAria', { label, number: i + 1 })} title={t('googleAds.wizard.fields.removeItemAria', { label, number: i + 1 })} onClick={() => onChange(items.filter((_, j) => j !== i))} className="relative hit-44 shrink-0 p-1.5 text-foreground-muted hover:text-red-500">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}
      {items.length < maxItems && (
        <button type="button" className="text-xs text-accent-600 inline-flex items-center gap-1" onClick={() => onChange([...items, ''])}>
          <Plus className="w-3.5 h-3.5" /> {t('googleAds.wizard.fields.addItem', { label: label.toLowerCase() })}
        </button>
      )}
    </div>
  )
}

export function AiButton({ busy, onClick, label }: { busy: boolean; onClick: () => void; label?: string }) {
  const t = useTranslations('admin.marketing')
  return (
    <button type="button" disabled={busy} onClick={onClick} className="relative hit-44 inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700 disabled:opacity-50">
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
      {label ?? t('googleAds.wizard.fields.writeWithAi')}
    </button>
  )
}

export function Chip({ label, onRemove }: { label: string; onRemove?: () => void }) {
  const t = useTranslations('admin.marketing')
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs">
      <span className="min-w-0 truncate" title={label}>{label}</span>
      {onRemove && (
        <button type="button" aria-label={t('googleAds.wizard.fields.removeChipAria', { label })} title={t('googleAds.wizard.fields.removeChipAria', { label })} onClick={onRemove} className="relative hit-44 shrink-0 text-foreground-muted hover:text-red-500">
          <X className="w-3 h-3" />
        </button>
      )}
    </span>
  )
}

/** Wizard and editor dialog: the kit Dialog, kept open on backdrop click and Esc so a half-filled form is not lost. */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  return (
    <Dialog open onClose={onClose} title={title} size={wide ? 'xl' : 'lg'} footer={footer} dismissible={false}>
      <div className="space-y-4">{children}</div>
    </Dialog>
  )
}

export const num = (s: string): number | null => {
  const n = Number(String(s).replace(/,/g, '').trim())
  return s.trim() === '' || !Number.isFinite(n) ? null : n
}
