'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import LibraryTemplatePicker, { type PickedTemplate } from '@/components/admin/messaging-templates/LibraryTemplatePicker'
import { campaignVariables } from '@/lib/campaigns/kind-variables'
import { waSlotDefaults } from '@/lib/campaigns/whatsapp-kinds'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import PhonePreview from '@/components/admin/messaging-templates/PhonePreview'

// Campaign WhatsApp = an APPROVED template from the templates library (Meta only delivers approved
// templates to customers who haven't messaged first). The admin fills its numbered {{n}} slots with
// campaign variables; the preview shows the real approved text.

export interface WhatsAppTemplateValue {
  slug: string | null
  variables: Record<string, string> // {"1": "...", "2": "..."}
}

const inputCls =
  'w-full field-normal border border-border-secondary bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-accent-500'
const PH = /\{\{\s*(\d+)\s*\}\}/g

export const waSlots = (body: string) => [...new Set([...(body || '').matchAll(PH)].map(m => m[1]))].sort((a, b) => +a - +b)

/** "…Use code {{2}}" → "Use code". Labels each slot by the words just before it; null when it opens the text. */
function slotLabel(body: string, n: string): string | null {
  const before = body.slice(0, body.search(new RegExp(`\\{\\{\\s*${n}\\s*\\}\\}`))).replace(PH, '…')
  const words = before.split(/\s+/).filter(Boolean).slice(-4).join(' ').replace(/^[^A-Za-z0-9]+/, '')
  return words ? `“…${words}”` : null
}

export default function WhatsAppTemplateEditor({
  kind, value, onChange, needsReview, onReviewed,
}: {
  kind: string
  value: WhatsAppTemplateValue
  onChange: (v: WhatsAppTemplateValue) => void
  /** Set by the template migration: the saved values were written for the old slot layout. */
  needsReview?: boolean
  onReviewed?: () => void
}) {
  const t = useTranslations('admin.customers')
  const [tpl, setTpl] = useState<PickedTemplate | null>(null)
  const slots = tpl ? waSlots(tpl.body) : []
  const samples = ((tpl?.blocks as any)?.variables ?? {}) as Record<string, string>
  const missing = slots.filter(n => !value.variables[n]?.trim())
  const defaults = waSlotDefaults(value.slug)

  return (
    <div className="space-y-3">
      <LibraryTemplatePicker
        channel="whatsapp"
        kind={kind}
        value={value.slug}
        onChange={slug => onChange({ slug, variables: { ...waSlotDefaults(slug) } })}
        noneLabel={t('campaignEditors.waTemplate.builtIn')}
        onLoaded={setTpl}
      />
      {needsReview && value.slug && (
        <div className="rounded-lg border border-yellow-300 bg-yellow-50 dark:bg-yellow-900/20 dark:border-yellow-800 p-2.5 text-xs text-yellow-800 dark:text-yellow-300 flex items-start justify-between gap-3">
          <span>{t('campaignEditors.waTemplate.review')}</span>
          <button type="button" onClick={onReviewed} className="shrink-0 font-semibold underline">{t('campaignEditors.waTemplate.looksRight')}</button>
        </div>
      )}
      {tpl && slots.map(n => (
        <div key={n}>
          <label className="block text-[11px] font-medium text-foreground-muted mb-1">
            {slotLabel(tpl.body, n) ?? t('campaignEditors.waTemplate.opening')} <span className="text-foreground-muted/60">({`{{${n}}}`})</span>
          </label>
          <AIEnrichButton fieldLabel={`WhatsApp slot {{${n}}}`} value={value.variables[n] ?? ''} onChange={v => onChange({ ...value, variables: { ...value.variables, [n]: v } })}
            scope="mailer:write" format="plain" maxLength={120} write broadcast
            context={`A short value for the slot in this approved WhatsApp message: "${(tpl?.body ?? '').slice(0, 400)}"${samples[n] ? ` (example: ${samples[n]})` : ''}. A few words, no line breaks.`}>
            <input
              className={`${inputCls} pr-9`}
              value={value.variables[n] ?? ''}
              onChange={e => onChange({ ...value, variables: { ...value.variables, [n]: e.target.value } })}
              placeholder={defaults[n] ?? (samples[n] ? t('campaignEditors.wa.example', { sample: samples[n] }) : t('campaignEditors.waTemplate.variableOrFixed'))}
            />
          </AIEnrichButton>
          {defaults[n] && value.variables[n]?.trim() !== defaults[n] && (
            <button type="button" onClick={() => onChange({ ...value, variables: { ...value.variables, [n]: defaults[n] } })}
              className="mt-1 text-[11px] text-accent-600 hover:underline">
              {t.rich('campaignEditors.waTemplate.meantFor', { token: defaults[n], code: c => <code>{c}</code> })}
            </button>
          )}
        </div>
      ))}
      {tpl && slots.length > 0 && (
        <p className="text-[10px] text-foreground-muted">
          {t('campaignEditors.waTemplate.fills')} {campaignVariables(kind, 'whatsapp').map(v => <code key={v.key} title={v.label} className="px-1 mr-1 bg-surface-secondary rounded">{`{${v.key}}`}</code>)}
          {t('campaignEditors.waTemplate.tracked')}
        </p>
      )}
      {tpl && missing.length > 0 && (
        <p className="text-[10px] text-yellow-700 dark:text-yellow-300">
          {t('campaignEditors.waTemplate.fillEvery')}
        </p>
      )}
    </div>
  )
}

// ── Preview (right-hand Preview column): the approved template on a phone, slots filled. ──
export function WhatsAppPreview({ value, vars, mediaUrl }: { value: WhatsAppTemplateValue; vars: Record<string, string | number>; mediaUrl?: string | null }) {
  const t = useTranslations('admin.customers')
  const [tpl, setTpl] = useState<{ body: string; blocks: any } | null>(null)
  useEffect(() => {
    let live = true
    if (!value.slug) { setTpl(null); return }
    fetch(`/api/admin/messaging-templates/whatsapp/${encodeURIComponent(value.slug)}`)
      .then(r => (r.ok ? r.json() : null)).then(a => live && setTpl(a ? { body: a.current_version?.body ?? '', blocks: a.current_version?.blocks ?? {} } : null)).catch(() => {})
    return () => { live = false }
  }, [value.slug])
  if (!value.slug || !tpl) {
    return <p className="text-xs text-foreground-muted">{t('campaignEditors.waTemplate.selectToPreview')}</p>
  }
  // Slot values (which may contain {firstName}…) resolved against the sample vars.
  const fill = (s: string) => s.replace(/\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}?\}/g, (_m, k: string) => (vars[k] != null ? String(vars[k]) : ''))
  const slotVars = Object.fromEntries(waSlots(tpl.body).map(n => [n, fill(value.variables[n] ?? '')]))
  return (
    <PhonePreview
      channel="whatsapp"
      body={tpl.body}
      vars={slotVars}
      headerMedia={headerImage(tpl.blocks, mediaUrl)}
      buttons={tpl.blocks?.buttons ?? []}
      cards={tpl.blocks?.carousel?.cards ?? []}
    />
  )
}

// An `_action` header is "<prefix>{{n}}": show the chosen image, else the template's sample one.
function headerImage(blocks: any, chosen?: string | null): string | null {
  const media: string = blocks?.types?.['twilio/media']?.media?.[0] ?? ''
  if (!media) return null
  const slot = media.match(/\{\{\s*(\d+)\s*\}\}/)?.[1]
  if (!slot) return media
  return chosen || media.replace(/\{\{\s*\d+\s*\}\}/, blocks?.variables?.[slot] ?? '')
}
