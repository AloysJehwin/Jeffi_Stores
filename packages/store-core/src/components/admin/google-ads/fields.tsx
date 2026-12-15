'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { Dialog } from '@/components/admin/kit/dialog'
import { adTextLength } from '@/lib/google-ads/limits'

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

/** One text input with a live character counter against Google's limit. */
export function LimitedInput({
  value,
  onChange,
  max,
  placeholder,
  ariaLabel,
}: {
  value: string
  onChange: (v: string) => void
  max: number
  placeholder?: string
  ariaLabel?: string
}) {
  const over = adTextLength(value) > max
  return (
    <div className="flex items-center gap-2">
      <input
        className={`${inputCls} min-w-0 ${over ? 'border-red-500 focus:ring-red-500/40' : ''}`}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={over}
        onChange={e => onChange(e.target.value)}
      />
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
}: {
  label: string
  items: string[]
  onChange: (items: string[]) => void
  max: number
  min?: number
  maxItems: number
  placeholder?: string
  action?: ReactNode
}) {
  const t = useTranslations('admin.marketing')
  const filledCount = items.filter(s => s.trim()).length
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
            <LimitedInput value={v} max={max} placeholder={placeholder} ariaLabel={t('googleAds.wizard.fields.itemAria', { label, number: i + 1 })} onChange={nv => onChange(items.map((x, j) => (j === i ? nv : x)))} />
          </div>
          <button type="button" aria-label={t('googleAds.wizard.fields.removeItemAria', { label, number: i + 1 })} onClick={() => onChange(items.filter((_, j) => j !== i))} className="p-1.5 text-foreground-muted hover:text-red-500">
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
    <button type="button" disabled={busy} onClick={onClick} className="inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700 disabled:opacity-50">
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
        <button type="button" aria-label={t('googleAds.wizard.fields.removeChipAria', { label })} onClick={onRemove} className="shrink-0 text-foreground-muted hover:text-red-500">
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
