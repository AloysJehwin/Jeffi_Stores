'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Braces, ImageIcon, Link2, MessageCircle } from 'lucide-react'
import { BUILTIN_TEMPLATE_VARIABLES } from '@/lib/templates/variables-shared'
import ImageUrlInput from '@/components/admin/ImageUrlInput'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import type { AiActionScope } from '@/lib/auth/ai-scope'
import type { EnrichFormat } from '@/lib/ai/enrich-field'

// Every parameter an approved WhatsApp template needs on send: body {{n}} slots, plus the header
// image and link button of `_action` templates (their {{n}} sit after a Meta-approved prefix).

const PH = /\{\{\s*(\d+)\s*\}\}/
const PH_G = /\{\{\s*(\d+)\s*\}\}/g

export interface WaParams {
  body: Array<{ n: string; sample: string; context: string }>
  media: { slot: string; prefix: string; sample: string } | null
  button: { slot: string; prefix: string; label: string } | null
}

export function waParams(body: string, blocks: any): WaParams {
  const samples: Record<string, string> = blocks?.variables ?? {}
  const slots = [...new Set([...(body || '').matchAll(PH_G)].map(m => m[1]))].sort((a, b) => +a - +b)
  const context = (n: string) => {
    const i = body.search(new RegExp(`\\{\\{\\s*${n}\\s*\\}\\}`))
    const before = body.slice(Math.max(0, i - 28), i).replace(PH_G, '…')
    const after = body.slice(i).replace(PH, '').slice(0, 28).replace(PH_G, '…')
    return `${i > 28 ? '…' : ''}${before}▢${after}${i + 28 < body.length ? '…' : ''}`
  }
  const media: string = blocks?.types?.['twilio/media']?.media?.[0] ?? ''
  const mSlot = media.match(PH)?.[1]
  const btn = (blocks?.buttons ?? []).find((b: any) => b.type === 'url' && PH.test(b.value ?? ''))
  const bSlot = btn?.value.match(PH)?.[1]
  return {
    body: slots.map(n => ({ n, sample: samples[n] ?? '', context: context(n) })),
    media: mSlot ? { slot: mSlot, prefix: media.slice(0, media.search(PH)), sample: samples[mSlot] ?? '' } : null,
    button: bSlot ? { slot: bSlot, prefix: btn.value.slice(0, btn.value.search(PH)), label: btn.label || '' } : null,
  }
}

// Values the campaign send resolves per customer: its own scenario vars + the registered ones.
// i18n-keys: admin.customers.campaignEditors.wa.var.*
// i18n-keys: admin.customers.campaignEditors.wa.group.*
const VARS: Array<{ token: string; key: string; label?: string; group: string }> = [
  { token: '{firstName}', key: 'firstName', group: 'customer' },
  { token: '{couponCode}', key: 'couponCode', group: 'offer' },
  { token: '{discountPercent}', key: 'discountPercent', group: 'offer' },
  ...BUILTIN_TEMPLATE_VARIABLES.filter(v => v.key !== 'customer_first_name').map(v => ({ token: `{{${v.key}}}`, key: v.key, label: v.label, group: v.group })),
]

export function InsertVariable({ onInsert, compact }: { onInsert: (token: string) => void; compact?: boolean }) {
  const t = useTranslations('admin.customers')
  const named = (key: string, raw: string) => (t.has(key) ? t(key) : raw)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const groups = [...new Set(VARS.map(v => v.group))]
  return (
    <div ref={ref} className={`relative shrink-0 ${open ? 'z-40' : ''}`}>
      <button type="button" onClick={() => setOpen(o => !o)} title={t('campaignEditors.wa.insertVariable')}
        className={compact
          ? 'inline-flex h-6 w-6 items-center justify-center rounded text-violet-500 hover:bg-violet-100 dark:text-violet-400 dark:hover:bg-violet-800/40'
          : 'inline-flex h-full items-center gap-1 rounded-lg border border-border-default px-2.5 text-xs font-semibold text-violet-600 hover:bg-violet-50 dark:text-violet-400 dark:hover:bg-violet-900/30'}>
        <Braces className="w-3.5 h-3.5" />{!compact && ` ${t('campaignEditors.wa.insertVariable')}`}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 max-h-72 w-64 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated p-1 shadow-lg">
          {groups.map(g => (
            <div key={g}>
              <p className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-foreground-muted">{named(`campaignEditors.wa.group.${g}`, g[0].toUpperCase() + g.slice(1))}</p>
              {VARS.filter(v => v.group === g).map(v => (
                <button key={v.token} type="button" onClick={() => { onInsert(v.token); setOpen(false) }}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 max-md:min-h-11 text-left text-sm hover:bg-surface-secondary">
                  <span>{named(`campaignEditors.wa.var.${v.key}`, v.label ?? v.key)}</span><code className="text-[10px] text-foreground-muted">{v.token}</code>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export interface AiField { label: string; context?: string; scope?: AiActionScope; format?: EnrichFormat; variables?: string[]; endpoint?: string; write?: boolean; maxLength?: number }

/** A text input (or textarea) with an Insert-variable menu (inserts at the cursor) and, with `ai`, Enrich with AI. */
export function VarInput({ value, onChange, placeholder, className, rows, ai }: { value: string; onChange: (v: string) => void; placeholder?: string; className: string; rows?: number; ai?: AiField }) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const insert = (t: string) => {
    const el = ref.current
    const at = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? at
    onChange(value.slice(0, at) + t + value.slice(end))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + t.length, at + t.length) })
  }
  // Controls sit inside the field: right edge for inputs, bottom-right for textareas.
  return (
    <div className="relative">
      {rows
        ? <textarea ref={ref} rows={rows} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={`${className} resize-none pr-16`} />
        : <input ref={ref} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={`${className} pr-16`} />}
      <div className={`absolute right-2 flex items-center gap-0.5 ${rows ? 'bottom-2' : 'inset-y-0'}`}>
        <InsertVariable compact onInsert={insert} />
        {ai && <AIEnrichButton placement="inline" fieldLabel={ai.label} value={value} onChange={onChange} scope={ai.scope ?? 'mailer:write'} context={ai.context}
          format={ai.format ?? 'plain'} variables={ai.variables} endpoint={ai.endpoint} write={ai.write ?? true} maxLength={ai.maxLength} broadcast />}
      </div>
    </div>
  )
}

export default function WaParamsForm({ params, vars, setVars, mediaUrl, setMediaUrl, linkUrl, setLinkUrl, inputClass }: {
  params: WaParams
  vars: Record<string, string>
  setVars: (fn: (p: Record<string, string>) => Record<string, string>) => void
  mediaUrl: string
  setMediaUrl: (v: string) => void
  linkUrl: string
  setLinkUrl: (v: string) => void
  inputClass: string
}) {
  const t = useTranslations('admin.customers')
  const badImage = !!params.media && !!mediaUrl && !mediaUrl.startsWith(params.media.prefix)
  if (!params.body.length && !params.media && !params.button) return null
  return (
    <div className="space-y-4 rounded-lg border border-border-default p-4">
      <p className="text-xs font-semibold text-foreground-secondary flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> {t('campaignEditors.wa.fillTitle')}</p>
      {params.body.map((s, i) => (
        <div key={s.n}>
          <label className="block text-sm font-medium text-foreground">{t('campaignEditors.wa.textSlot', { n: i + 1 })} <code className="ml-1 text-[11px] font-normal text-foreground-muted">{`{{${s.n}}}`}</code></label>
          <p className="mb-1.5 text-[11px] text-foreground-muted">{t('campaignEditors.wa.goesHere', { context: s.context })}</p>
          <VarInput className={inputClass} value={vars[s.n] ?? ''} onChange={v => setVars(p => ({ ...p, [s.n]: v }))}
            placeholder={s.sample ? t('campaignEditors.wa.example', { sample: s.sample }) : t('campaignEditors.wa.fixedOrInsert')}
            ai={{ label: `WhatsApp slot {{${s.n}}}`, context: `A short value for the slot in this approved WhatsApp message: "${s.context}"${s.sample ? ` (example: ${s.sample})` : ''}. A few words, no line breaks.`, maxLength: 120 }} />
        </div>
      ))}
      {params.media && (
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-foreground"><ImageIcon className="w-3.5 h-3.5" /> {t('campaignEditors.wa.headerImage')}</label>
          <p className="mb-1.5 text-[11px] text-foreground-muted">{t.rich('campaignEditors.wa.imageHint', { prefix: params.media.prefix, code: c => <code>{c}</code> })}</p>
          <ImageUrlInput value={mediaUrl} onChange={v => setMediaUrl(v.trim())} placeholder={`${params.media.prefix}${params.media.sample || 'products/…/photo.jpg'}`} className={inputClass}
            ai={{ feature: 'campaign_image', size: ['landscape', 'square'] }} />
          {badImage && <p className="mt-1 text-xs text-red-600">{t('campaignEditors.wa.imageOnly', { prefix: params.media.prefix })}</p>}
        </div>
      )}
      {params.button && (
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-foreground"><Link2 className="w-3.5 h-3.5" /> {t('campaignEditors.wa.buttonLink', { label: params.button.label || t('campaignEditors.wa.button') })}</label>
          <p className="mb-1.5 text-[11px] text-foreground-muted">{t('campaignEditors.wa.buttonHint', { prefix: params.button.prefix })}</p>
          {/* i18n-ignore */}
          <input value={linkUrl} onChange={e => setLinkUrl(e.target.value.trim())} placeholder="https://your-store/products/…" className={inputClass} />
        </div>
      )}
    </div>
  )
}

/** "…text before ▢ text after…" around the first `{name}` / `{{name}}` in the given texts (HTML stripped). */
export function usageContext(name: string, ...texts: Array<string | null | undefined>): string | null {
  const re = new RegExp(`\\{\\{?\\s*${name}\\s*\\}?\\}`)
  for (const raw of texts) {
    const t = (raw ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').replace(/\{\{\s*([a-zA-Z_]\w*)\s*\}\}/g, '{$1}')
    const i = t.search(re)
    if (i < 0) continue
    const m = t.match(re)![0]
    const before = t.slice(Math.max(0, i - 30), i), after = t.slice(i + m.length, i + m.length + 30)
    return `${i > 30 ? '…' : ''}${before}▢${after}${i + m.length + 30 < t.length ? '…' : ''}`
  }
  return null
}
