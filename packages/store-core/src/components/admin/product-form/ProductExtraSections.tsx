'use client'

import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { RequireAi } from '@/contexts/AdminScopesContext'
import AIEnrichButton from '../AIEnrichButton'
import AdminSelect from '../AdminSelect'
import {
  EXTRA_FIELDS,
  extraFieldInput,
  extraGroupLabel,
  type ExtraField,
  type ExtraGroup,
} from '@/lib/catalog/product-extra-fields'

const inputCls =
  'field-normal w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent'
const labelCls = 'mb-1.5 block text-xs font-medium text-foreground-secondary'

/** Uncontrolled textarea with the AI sparkle; an AI rewrite fires a real input event so autosave sees it. */
function AiTextarea({ f, initial, context }: { f: ExtraField; initial: string; context?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(initial)
  const apply = (next: string) => {
    const el = ref.current
    if (!el) return
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, next)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    setValue(next)
  }
  return (
    <AIEnrichButton fieldLabel={f.label} value={value} onChange={apply} scope="products:write" context={context} maxLength={f.max} multiline write>
      <textarea
        ref={ref}
        id={`pf_${f.key}`}
        name={f.key}
        defaultValue={initial}
        placeholder={f.placeholder}
        rows={f.key === 'short_description' ? 2 : 3}
        maxLength={f.max}
        onInput={e => setValue(e.currentTarget.value)}
        className={`${inputCls} resize-y pe-8`}
      />
    </AIEnrichButton>
  )
}

/** A hidden input the form reads, plus a nudge that fires input/change so autosave and dirty tracking see a pick. */
function useFormValue(name: string, initial: string) {
  const ref = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(initial)
  const set = (next: string) => {
    setValue(next)
    setTimeout(() => {
      ref.current?.dispatchEvent(new Event('input', { bubbles: true }))
      ref.current?.dispatchEvent(new Event('change', { bubbles: true }))
    }, 0)
  }
  const input = <input ref={ref} type="hidden" name={name} value={value} readOnly />
  return { value, set, input }
}

function SelectField({ f, initial, options }: { f: ExtraField; initial: string; options: { value: string; label: string }[] }) {
  const { value, set, input } = useFormValue(f.key, initial)
  return (
    <>
      {input}
      <AdminSelect id={`pf_${f.key}`} value={value} onChange={set} options={options} placeholder="—" />
    </>
  )
}

// i18n-keys: admin.commerce.productExtras.months.*
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** YYYY-MM as two admin dropdowns (the calendar picks days; this field stores a month). */
function MonthField({ f, initial }: { f: ExtraField; initial: string }) {
  const t = useTranslations('admin.commerce')
  const { value, set, input } = useFormValue(f.key, initial)
  const [y, m] = value ? value.split('-') : ['', '']
  const now = new Date().getFullYear()
  const years = Array.from({ length: 16 }, (_, i) => String(now + 1 - i))
  if (y && !years.includes(y)) years.push(y)
  const pick = (ny: string, nm: string) => set(ny && nm ? `${ny}-${nm}` : '')
  return (
    <div className="grid grid-cols-2 gap-2">
      {input}
      <AdminSelect
        id={`pf_${f.key}`}
        value={m}
        onChange={nm => pick(y || String(now), nm)}
        placeholder={t('productExtras.month')}
        options={[{ value: '', label: '—' }, ...MONTHS.map((id, i) => ({ value: String(i + 1).padStart(2, '0'), label: t(`productExtras.months.${id}`) }))]}
      />
      <AdminSelect
        value={y}
        onChange={ny => pick(ny, ny ? m || '01' : '')}
        placeholder={t('productExtras.year')}
        options={[{ value: '', label: '—' }, ...years.map(v => ({ value: v, label: v }))]}
      />
    </div>
  )
}

function FieldInput({ f, value, context }: { f: ExtraField; value: unknown; context?: string }) {
  const t = useTranslations('admin.commerce')
  const v = extraFieldInput(f.key, value)
  const common = { id: `pf_${f.key}`, name: f.key, defaultValue: v, placeholder: f.placeholder }
  switch (f.type) {
    case 'textarea':
      return <AiTextarea f={f} initial={String(v ?? '')} context={context} />
    case 'int':
      return <input {...common} type="number" min={0} step={1} className={inputCls} />
    case 'numeric':
      return <input {...common} type="number" min={0} step="any" className={inputCls} />
    case 'month':
      return <MonthField f={f} initial={v} />
    case 'url':
      return <input {...common} type="url" className={inputCls} />
    case 'bool':
      return (
        <SelectField
          f={f}
          initial={v || 'false'}
          options={[
            { value: 'false', label: t('productExtras.no') },
            { value: 'true', label: t('productExtras.yes') },
          ]}
        />
      )
    case 'select':
      return (
        <SelectField
          f={f}
          initial={v}
          options={[
            { value: '', label: '—' },
            ...(f.options ?? []),
            ...(v && !f.options?.some(o => o.value === v) ? [{ value: v, label: v }] : []),
          ]}
        />
      )
    default:
      return <input {...common} type="text" maxLength={f.max} className={inputCls} />
  }
}

/** Uncontrolled inputs named after their column: autosave and save read them from the form. */
export function ExtraFieldsGroup({
  group,
  product,
  note,
  omit = [],
  aiContext,
}: {
  group: ExtraGroup
  product: Record<string, any> | null | undefined
  note?: string
  omit?: string[]
  /** What the AI sparkle is told about the product (name, brand, category). */
  aiContext?: string
}) {
  const india = useStoreIsIndia()
  const fields = EXTRA_FIELDS.filter(f => f.group === group && !omit.includes(f.key))
  if (fields.length === 0) return null
  return (
    <div>
      <div className="flex items-center px-4 h-10 bg-surface-secondary/30 text-sm font-medium text-foreground">
        <span>{extraGroupLabel(group, india)}</span>
      </div>
      <div className="p-4 space-y-3">
        {note && <p className="text-xs text-foreground-muted">{note}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {fields.map(f => (
            <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2' : undefined}>
              <label htmlFor={`pf_${f.key}`} className={labelCls}>
                {f.label}
              </label>
              <FieldInput f={f} value={product?.[f.key]} context={aiContext ?? (product?.name ? `Product: ${product.name}` : undefined)} />
              {f.hint && <p className="text-xs text-foreground-muted mt-1">{f.hint}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// i18n-keys: admin.commerce.productExtras.aiRows.*
const AI_ROWS: [string, string][] = [
  ['ai_product_type', 'productType'],
  ['ai_description', 'description'],
  ['ai_who_uses_it', 'whoUsesIt'],
  ['ai_application', 'application'],
  ['ai_use_cases', 'useCases'],
  ['ai_features', 'features'],
  ['ai_keywords', 'keywords'],
  ['ai_search_tags', 'searchTags'],
]

/** Read-only view of the AI enrichment columns (written by the enrichment job, not the form). */
export function AiInsightsPanel({ product }: { product: Record<string, any> | null | undefined }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const rows = AI_ROWS.filter(([k]) => {
    const v = product?.[k]
    return Array.isArray(v) ? v.length > 0 : !!v
  })
  return (
    <div className="border border-border-default rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
        <span>{t('productExtras.aiInsights')}</span>
        <span className="text-xs font-normal text-foreground-muted">
          {product?.ai_enriched_at
            ? t('productExtras.enriched', { date: fmt.date(product.ai_enriched_at, { day: 'numeric', month: 'numeric', year: 'numeric' }) })
            : t('productExtras.notEnriched')}
        </span>
      </div>
      <div className="border-t border-border-default p-4">
        {rows.length === 0 ? (
          <p className="text-xs text-foreground-muted">{t('productExtras.enrichPending')}</p>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
            {rows.map(([k, label]) => {
              const v = product?.[k]
              return (
                <div key={k} className="contents">
                  <dt className="text-xs font-medium text-foreground-muted pt-0.5">{t(`productExtras.aiRows.${label}`)}</dt>
                  <dd className="text-foreground">
                    {Array.isArray(v) ? (
                      <span className="flex flex-wrap gap-1">
                        {v.map((tag: string) => (
                          <span key={tag} className="rounded-md bg-surface-secondary px-1.5 py-0.5 text-xs">
                            {tag}
                          </span>
                        ))}
                      </span>
                    ) : (
                      String(v)
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
        )}
      </div>
    </div>
  )
}

export interface FaqRow {
  id?: string
  question: string
  answer: string
  published?: boolean
}

/** Product FAQs, staged in the draft as `_faqs` (posted as JSON in a hidden input). */
export function FaqEditor({
  initial,
  onChange,
  disabled,
  aiContext,
  aiDetails,
}: {
  initial: FaqRow[]
  onChange: () => void
  disabled?: boolean
  aiContext?: string
  /** Description and specs at click time, so generated answers stay factual. */
  aiDetails?: () => string
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [rows, setRows] = useState<FaqRow[]>(initial)
  const [touched, setTouched] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  async function generate() {
    setGenerating(true)
    setAiError(null)
    try {
      const res = await fetch('/api/admin/products/ai-faqs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context: aiContext, details: aiDetails?.(), existing: rows.map(r => r.question).filter(Boolean) }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || t('productExtras.faqFailed'))
      update(rs => [...rs.filter(r => r.question.trim() || r.answer.trim()), ...d.faqs.map((f: FaqRow) => ({ ...f, published: true }))])
    } catch (e: any) {
      setAiError(e.message)
    } finally {
      setGenerating(false)
    }
  }
  const update = (fn: (r: FaqRow[]) => FaqRow[]) => {
    setRows(fn)
    setTouched(true)
    setTimeout(onChange, 0)
  }
  const move = (i: number, d: number) =>
    update(r => {
      const j = i + d
      if (j < 0 || j >= r.length) return r
      const n = [...r]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  return (
    <div className="border border-border-default rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
        <span>{t('productExtras.faqs')}</span>
        <span className="text-xs font-normal text-foreground-muted">{t('productExtras.questionCount', { count: rows.length })}</span>
      </div>
      {/* Only posted once edited: an untouched editor leaves the live FAQs alone. */}
      {touched && <input type="hidden" name="_faqs" value={JSON.stringify(rows)} readOnly />}
      <div className="border-t border-border-default p-4 space-y-3">
        {rows.length === 0 && <p className="text-xs text-foreground-muted">{t('productExtras.noFaqs')}</p>}
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="rounded-lg border border-border-default p-3 space-y-2">
            <div className="flex items-start gap-2">
              <input
                type="text"
                value={r.question}
                disabled={disabled}
                maxLength={300}
                onChange={e => update(rs => rs.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))}
                placeholder={t('productExtras.question')}
                className={inputCls}
              />
              <div className="flex h-control shrink-0 items-center gap-0.5">
                <button type="button" title={t('productExtras.moveUp')} aria-label={t('productExtras.moveUp')} disabled={disabled || i === 0} onClick={() => move(i, -1)} className="p-1.5 text-foreground-muted hover:text-foreground disabled:opacity-30">
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title={t('productExtras.moveDown')}
                  aria-label={t('productExtras.moveDown')}
                  disabled={disabled || i === rows.length - 1}
                  onClick={() => move(i, 1)}
                  className="p-1.5 text-foreground-muted hover:text-foreground disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
                <button type="button" title={tc('actions.remove')} aria-label={tc('actions.remove')} disabled={disabled} onClick={() => update(rs => rs.filter((_, j) => j !== i))} className="p-1.5 text-foreground-muted hover:text-red-500">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <AIEnrichButton
              fieldLabel="FAQ answer"
              value={r.answer}
              onChange={next => update(rs => rs.map((x, j) => (j === i ? { ...x, answer: next } : x)))}
              scope="products:write"
              context={`${aiContext ? `${aiContext}. ` : ''}Question: ${r.question}`}
              maxLength={2000}
              multiline
              write={!!r.question.trim()}
            >
              <textarea
                value={r.answer}
                disabled={disabled}
                rows={2}
                maxLength={2000}
                onChange={e => update(rs => rs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))}
                placeholder={t('productExtras.answer')}
                className={`${inputCls} resize-y pe-8`}
              />
            </AIEnrichButton>
            <label className="flex items-center gap-2 text-xs text-foreground-secondary">
              <input
                type="checkbox"
                checked={r.published !== false}
                disabled={disabled}
                onChange={e => update(rs => rs.map((x, j) => (j === i ? { ...x, published: e.target.checked } : x)))}
              />
              {t('productExtras.showOnPage')}
            </label>
          </div>
        ))}
        <button
          type="button"
          disabled={disabled}
          onClick={() => update(rs => [...rs, { question: '', answer: '', published: true }])}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent-600 hover:text-accent-700"
        >
          <Plus className="h-3.5 w-3.5" /> {t('productExtras.addQuestion')}
        </button>
        <RequireAi scope="products:write">
          <button
            type="button"
            disabled={disabled || generating || !aiContext}
            onClick={generate}
            className="ms-4 inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 disabled:opacity-40 dark:text-violet-400"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {generating ? t('productExtras.writing') : rows.length ? t('productExtras.suggestMore') : t('productExtras.generate')}
          </button>
        </RequireAi>
        {aiError && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{aiError}</p>}
      </div>
    </div>
  )
}
