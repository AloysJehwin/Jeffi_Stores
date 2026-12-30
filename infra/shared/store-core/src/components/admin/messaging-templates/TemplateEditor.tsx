'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, formatNumber, isLocale } from '@jeffi/i18n'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import EmailBlockBuilder from '@/components/admin/email-composer/EmailBlockBuilder'
import { renderBlocks } from '@/lib/templates/blocks'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormFooter } from '@/components/admin/kit/form'
import EmojiPicker from './EmojiPicker'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm, usePrompt } from '@/contexts/ConfirmContext'
import { Smile, Link2, ImageIcon, Loader2, Sparkles, Upload, RefreshCw, RotateCcw, Store, Eye, FilePen, Rocket, Save } from 'lucide-react'
import CampaignVariables from '@/components/admin/campaigns/CampaignVariables'
import PhonePreview from './PhonePreview'
import ApiCurlHint from './ApiCurlHint'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import AiVideoButton from '@/components/admin/ai/AiVideoButton'
import { VIDEO_MAX, VIDEO_TYPES, uploadGalleryVideo } from '@/components/admin/media/media-upload'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import ScenarioFillDialog from './ScenarioFillDialog'
import ResetToPlatformDialog from './ResetToPlatformDialog'
import type { EditorFieldSnapshot, UndoHandle } from '@/lib/ai/scenario-fill-apply'
import type {
  TemplateMode,
  TemplateScenarioFill,
  TenantContext as ScenarioTenantContext,
} from '@/lib/ai/template-scenario.schema'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { samplePhone } from '@/lib/shared/phone'
import { campaignSampleVars, emailPreviewDoc, emailBodyDoc, previewSubject } from '@/lib/templates/email-preview'
import { campaignVariables, isCampaignKind, missingRequired } from '@/lib/campaigns/kind-variables'
import { BRAND_VAR, rejectionHints, withBrandToken } from '@jeffi/api-contracts'
import { PAGES, pagesOf, placementTags, scenarioOf, type PageKey } from '@/lib/messaging/placements'

export type Channel = 'email' | 'sms' | 'whatsapp'

export type TemplateLanguage = { locale: string; approval_status?: string; aws_approval_status?: string }

export type EditorTemplate = {
  id?: string
  slug: string
  channel: Channel
  name: string
  category?: string | null
  subject?: string | null
  /** Email: the preview line inboxes show after the subject. */
  preheader?: string | null
  /** Pages/scenarios it is offered on (lib/messaging/placements). */
  tags?: string[]
  body: string
  blocks?: unknown
  blocks_format?: string | null
  meta_category?: string | null
  /** SMS: India DLT content template id. */
  dlt_template_id?: string | null
  media_type?: string | null
  /** WhatsApp approval on Twilio (approval_*) and on AWS End User Messaging (aws_approval_*). */
  approval_status?: string | null
  approval_reason?: string | null
  aws_approval_status?: string | null
  aws_approval_reason?: string | null
  needs_resubmission?: boolean
  /** Email: 'none' = no store layout around the body. */
  layout?: 'store' | 'none'
  /** One per language variant, when the API lists them. Read-only. */
  languages?: TemplateLanguage[]
  /** Controller: a template of the platform that every store has. */
  in_stores?: boolean
}

const waTone = (st?: string | null) =>
  st === 'approved' ? 'bg-green-500/10 text-green-700 dark:text-green-400'
    : st === 'rejected' ? 'bg-red-500/10 text-red-700 dark:text-red-400'
      : st === 'pending' || st === 'received' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
        : 'bg-surface-secondary text-foreground-muted'

// messaging-service nests the published snapshot under current_version; the editor edits a flat shape.
export function toEditorTemplate(api: any): EditorTemplate {
  const v = api?.current_version ?? {}
  const languages: TemplateLanguage[] = (Array.isArray(api?.variants) ? api.variants : [])
    .filter((x: any) => typeof x?.locale === 'string')
    .map(({ locale, approval_status, aws_approval_status }: TemplateLanguage) => ({
      locale,
      ...(approval_status ? { approval_status } : {}),
      ...(aws_approval_status ? { aws_approval_status } : {}),
    }))
  return {
    id: api.id,
    slug: api.slug ?? '',
    channel: api.channel,
    name: api.name ?? '',
    category: api.category ?? null,
    subject: v.subject ?? api.subject ?? '',
    preheader: v.preheader ?? '',
    tags: api.tags ?? [],
    body: api.channel === 'whatsapp' ? withBrandToken(v.body ?? api.body ?? '') : (v.body ?? api.body ?? ''),
    blocks: v.blocks ?? api.blocks,
    blocks_format: v.blocks_format ?? api.blocks_format ?? null,
    meta_category: api.meta_category ?? null,
    dlt_template_id: api.dlt_template_id ?? null,
    media_type: api.media_type ?? null,
    approval_status: api.approval_status ?? null,
    approval_reason: api.approval_reason ?? null,
    aws_approval_status: api.aws_approval_status ?? null,
    aws_approval_reason: api.aws_approval_reason ?? null,
    needs_resubmission: !!api.needs_resubmission,
    layout: v.layout === 'none' ? 'none' : 'store',
    ...(languages.length ? { languages } : {}),
    ...(typeof api.in_stores === 'boolean' ? { in_stores: api.in_stores } : {}),
  }
}

export type WaCarouselCard = {
  title?: string
  body?: string
  media_url?: string
  buttons?: Array<WaButton>
}

export type WaButton = { type: 'quick_reply' | 'url' | 'phone'; label: string; value?: string }

type Props = {
  value: EditorTemplate
  apiBase: string
  assetsBase?: string
  shortLinksBase?: string
  onChange: (t: EditorTemplate) => void
  // Resolves to the saved template (a tenant's first save forks a standard one → new id), or null.
  onSave: (publish: boolean) => Promise<EditorTemplate | null>
  saving?: boolean
  /** Inside another editor (campaigns, Messaging): single column, no preview panel, one save action. */
  embedded?: boolean
  /** Shows Cancel in the bottom action bar (the page closes the editor). */
  onCancel?: () => void
  /** Campaign kind whose variables this template must use (else derived from a campaign/<kind> slug). */
  campaignKind?: string | null
  /** Variables to offer in the insert menu when not a campaign template (e.g. the picked template's own). */
  variableNames?: string[]
  /** Extra line under the "Send via API" curl (e.g. which copy the API uses). */
  apiNote?: string
  /** AI enrich endpoint — admin route by default; the ecom console passes its own. */
  aiEndpoint?: string
  /** When true (and the template has no id yet), show the "Fill from scenario" header CTA.
   *  Admin side: useCanWrite('templates'); tenant side: canEdit. The CTA auto-hides once the
   *  template is saved (value.id present) — editing an existing one uses the per-field sparkles.
   *  The server also gates the endpoint itself. */
  canUseScenarioFill?: boolean
  /** Platform-library templates bill the platform tenant at internal pricing; store templates bill
   *  the caller tenant at tenant pricing. Defaults to false (tenant-owned). */
  isPlatformLibrary?: boolean
  /** Store context handed to the scenario-fill prompt (name, brand accent, …). */
  tenantContext?: ScenarioTenantContext
  /** Pass 'ecom' when this editor is mounted inside the ecom dashboard so the scenario-fill dialog
   *  renders in the ecom portal theme (pill buttons, ecom-accent-bg). Defaults to 'admin'. */
  scenarioFillTheme?: 'admin' | 'ecom'
  /** Scenario-fill API route — admin by default; the ecom console passes its own
   *  (ownerApi + hasService gate). */
  scenarioFillEndpoint?: string
  /** Show "Reset to platform default" for forked tenant templates. Admin side hides it on the
   *  platform-library view (nothing to reset to); ecom side always enables it. */
  canResetToPlatform?: boolean
  /** Header video upload and AI header media from the store gallery. Defaults on unless the
   *  editor uploads to another console's asset route (assetsBase). */
  galleryMedia?: boolean
  /** WhatsApp submit / re-check / reset with Meta. Admin turns it off with Site Controls' WhatsApp switch. */
  metaActions?: boolean
  /** Fields disabled and no save, publish, submit, reset or AI actions (a standard template in a store). */
  readOnly?: boolean
  /** Shown above the editor, e.g. why it is read-only. */
  banner?: React.ReactNode
  /** Word on the main button where saving publishes to nobody. */
  saveLabel?: string
}

function AIBtn({ hide, ...p }: React.ComponentProps<typeof AIEnrichButton> & { hide?: boolean }) {
  return hide ? null : <AIEnrichButton {...p} />
}

const SMS_GSM_LIMIT = 160
const SMS_UCS2_LIMIT = 70
const hasEmoji = (s: string) => /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(s)

type WaBlocks = {
  types?: Record<string, any>
  variables?: Record<string, string>
  buttons?: WaButton[]
  carousel?: { cards: WaCarouselCard[] }
}

export default function TemplateEditor({
  value,
  apiBase,
  assetsBase,
  shortLinksBase,
  onChange,
  onSave: rawSave,
  saving,
  embedded,
  onCancel,
  campaignKind,
  variableNames,
  apiNote,
  aiEndpoint,
  canUseScenarioFill,
  isPlatformLibrary,
  tenantContext,
  scenarioFillTheme = 'admin',
  scenarioFillEndpoint,
  canResetToPlatform,
  galleryMedia = !assetsBase,
  metaActions = true,
  readOnly = false,
  banner,
  saveLabel,
}: Props) {
  const t = useTranslations('admin.customers')
  const place = useStoreConfig().region
  const samples = campaignSampleVars(place)
  const waStatus = (st?: string | null) => {
    const s = st === 'received' ? 'pending' : st || 'unsubmitted'
    // i18n-keys: admin.customers.templates.editor.waStatus.*
    const key = `templates.editor.waStatus.${s}`
    return t.has(key) ? t(key) : s
  }
  const derived = campaignKind ?? (value.slug?.startsWith('campaign/') ? value.slug.slice('campaign/'.length) : null)
  const kind = isCampaignKind(derived) && value.channel !== 'whatsapp' ? derived : null
  const kindText = `${value.channel === 'email' ? (value.subject ?? '') : ''}\n${value.body ?? ''}`
  const ownVars = useMemo(
    () =>
      [
        ...new Set(
          [...`${value.subject ?? ''} ${value.body ?? ''}`.matchAll(/\{\{?\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}?\}/g)].map(
            m => m[1]
          )
        ),
      ].filter(k => !/^(customer_|store_)|^(current_year|date)$/.test(k)),
    // Recomputed per template, not per keystroke, so the menu doesn't shift while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [value.slug, value.channel]
  )
  const composerVars = useMemo(() => {
    if (kind)
      return campaignVariables(kind, 'email', place?.currency).map(v => ({
        key: v.key,
        label: v.label,
        description: v.description,
        sample: v.sample,
        group: 'order' as const,
        builtIn: true,
        section: t('templates.editor.sectionCampaign'),
      }))
    const names = [...new Set([...(variableNames ?? []), ...ownVars])]
    const human = (k: string) =>
      k
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^\w/, c => c.toUpperCase())
    return names.length
      ? names.map(k => ({
          key: k,
          label: human(k),
          description: t('templates.editor.usedByTemplate'),
          sample: '',
          group: 'order' as const,
          builtIn: true,
          section: t('templates.editor.sectionTemplate'),
        }))
      : undefined
  }, [kind, variableNames, ownVars, t, place?.currency])
  // Everything the AI may use as a merge variable in this template.
  const aiVars = useMemo(
    () => [
      ...new Set([
        ...(variableNames ?? []),
        ...ownVars,
        ...(kind
          ? campaignVariables(kind, value.channel === 'whatsapp' ? 'whatsapp' : value.channel).map(v => v.key)
          : []),
      ]),
    ],
    [variableNames, ownVars, kind, value.channel]
  )
  const ai = {
    scope: 'mailer:write' as const,
    endpoint: aiEndpoint,
    variables: aiVars,
    write: true,
    broadcast: !!kind || value.slug.startsWith('campaign/') || value.slug.startsWith('promo/'),
  }
  const aiCtx = `${value.channel} template "${value.name || value.slug}"${kind ? ` for the ${kind} campaign` : ''}.`
  const aiLabel = ({
    label,
    field,
    value: v,
    onChange: oc,
    format,
    maxLength,
    context,
    children,
    multiline,
  }: {
    label: string
    field: string
    value: string
    onChange: (s: string) => void
    format: 'plain' | 'sms' | 'whatsapp' | 'html' | 'label' | 'subject'
    maxLength?: number
    context?: string
    children: React.ReactNode
    multiline?: boolean
  }) => (
    <>
      <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">
        {label}
      </label>
      <div className="relative">
        {children}
        <AIBtn hide={readOnly}
          placement="in-field"
          anchorClassName={multiline ? 'absolute end-2 bottom-2' : 'absolute end-2 top-1/2 -translate-y-1/2'}
          fieldLabel={field}
          value={v}
          onChange={oc}
          {...ai}
          format={format}
          maxLength={maxLength}
          context={context ?? aiCtx}
        />
      </div>
    </>
  )
  const [preview, setPreview] = useState<{
    subject?: string | null
    body?: string
    missing?: string[]
    renderedFor?: string
  } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // Which provider(s) a submit goes to; '' = the store's active WhatsApp provider.
  const [submitTo, setSubmitTo] = useState<'' | 'twilio' | 'aws' | 'both'>('')
  const [showEmoji, setShowEmoji] = useState(false)
  const { showToast } = useToast()
  // A campaign template can't drop the variables its campaign depends on (e.g. the product gallery).
  const onSave = async (publish: boolean) => {
    const miss = missingRequired(kind, value.channel, kindText)
    if (miss.length) {
      showToast(
        t('templates.editor.mustUse', { names: miss.map(k => `{${k}}`).join(', '), count: miss.length }),
        'error'
      )
      return null
    }
    return rawSave(publish)
  }
  const askText = usePrompt()
  const confirm = useConfirm()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const textRef = useRef<HTMLTextAreaElement | null>(null)
  const emojiBtn = useRef<HTMLButtonElement>(null)

  const uploadUrl = assetsBase ?? `${apiBase}/assets/upload`
  const shortUrl = shortLinksBase ?? `${apiBase}/short-links`

  // Reset-to-platform-default: fetches the platform baseline, opens a diff dialog when the
  // tenant body has drifted; applies platform body/subject/blocks via onChange + onSave(true) on
  // confirm, then re-submits WA templates to Meta.
  const [resetBusy, setResetBusy] = useState(false)
  const [resetDialog, setResetDialog] = useState<null | {
    current: { body: string; subject?: string }
    platform: { body: string; subject?: string; blocks?: unknown; blocks_format?: string | null }
  }>(null)

  // Scenario-fill dialog: opens on the primary header CTA, writes name/body/subject/buttons/header
  // media atomically via a single onChange so the editor's own autosave treats it as one patch.
  const [scenarioOpen, setScenarioOpen] = useState(false)
  const scenarioMode: TemplateMode = useMemo(() => {
    if (value.channel === 'whatsapp') {
      const m = (value.meta_category ?? '').toLowerCase()
      if (m === 'marketing' || m === 'authentication' || m === 'utility') return m as TemplateMode
      return 'utility'
    }
    if (kind) return 'marketing'
    return 'transactional'
  }, [value.channel, value.meta_category, kind])
  const scenarioTenant: ScenarioTenantContext = tenantContext ?? { storeName: 'This store' }
  const scenarioSnapshot = useCallback<() => EditorFieldSnapshot>(() => {
    const wb = (value.blocks as WaBlocks | undefined) ?? {}
    const waButtons = (wb.buttons ?? []).map(b => ({ type: b.type, label: b.label, value: b.value }))
    const waImage = (wb.types as { 'twilio/media'?: { media?: string[] } } | undefined)?.['twilio/media']?.media?.[0] ?? null
    const bodyText = (value.body ?? '').toString()
    const placeholders =
      value.channel === 'whatsapp'
        ? [...new Set([...bodyText.matchAll(/\{\{\s*(\d+|brand_name)\s*\}\}/g)].map(m => m[1]))]
        : [...new Set([...bodyText.matchAll(/\{\{?\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}?\}/g)].map(m => m[1]))]
    return {
      name: value.name ?? '',
      body: bodyText,
      placeholders,
      buttons: value.channel === 'whatsapp' ? waButtons : [],
      subject: value.channel === 'email' ? (value.subject ?? '') : undefined,
      image_url: value.channel === 'whatsapp' ? waImage : undefined,
    }
  }, [value])
  // Reset-to-platform-default: apply, save, re-submit WA for approval. Dialog gates it when the
  // tenant body has drifted; a no-drift click runs this directly (today's UX for un-forked tenants).
  const applyPlatformReset = useCallback(
    async (platform: {
      body: string
      subject?: string
      blocks?: unknown
      blocks_format?: string | null
      media_type?: string | null
    }) => {
      setResetBusy(true)
      try {
        const next: EditorTemplate = {
          ...value,
          body: platform.body,
          subject: platform.subject ?? value.subject,
          blocks: platform.blocks ?? value.blocks,
          blocks_format: platform.blocks_format ?? value.blocks_format,
          media_type: platform.media_type ?? value.media_type,
        }
        onChange(next)
        const saved = await onSave(true)
        if (!saved?.id) return
        if (value.channel !== 'whatsapp') {
          showToast(t('templates.editor.resetDone'), 'success')
          return
        }
        const r = await fetch(`${apiBase}/wa/submit-approval`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ templateId: saved.id, category: saved.meta_category ?? 'UTILITY' }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) {
          showToast(data?.message || data?.error || t('templates.editor.submitFailed', { status: r.status }), 'error')
          return
        }
        onChange({
          ...saved,
          approval_status: data.status ?? 'pending',
          approval_reason: null,
          needs_resubmission: false,
        })
        showToast(t('templates.editor.resetResubmitted'), 'success')
      } finally {
        setResetBusy(false)
        setResetDialog(null)
      }
    },
    [value, onChange, onSave, apiBase, showToast, t]
  )

  const onResetToPlatform = useCallback(async () => {
    setResetBusy(true)
    let platformSnap: {
      body: string
      subject?: string
      blocks?: unknown
      blocks_format?: string | null
      media_type?: string | null
    } | null = null
    try {
      const r = await fetch(
        `${apiBase}/${value.channel}/${encodeURIComponent(value.slug)}?source=platform`
      )
      if (!r.ok) {
        showToast(t('templates.editor.noPlatformDefault'), 'info')
        return
      }
      const api = await r.json()
      const v = api?.current_version ?? {}
      platformSnap = {
        body: value.channel === 'whatsapp' ? withBrandToken(v.body ?? '') : (v.body ?? ''),
        subject: v.subject ?? undefined,
        blocks: v.blocks ?? null,
        blocks_format: v.blocks_format ?? null,
        media_type: api?.media_type ?? null,
      }
    } finally {
      setResetBusy(false)
    }
    if (!platformSnap) return
    // No drift — apply + resubmit without the gating dialog.
    if ((platformSnap.body ?? '') === (value.body ?? '')) {
      await applyPlatformReset(platformSnap)
      return
    }
    setResetDialog({
      current: { body: value.body ?? '', subject: value.subject ?? undefined },
      platform: platformSnap,
    })
  }, [apiBase, value, showToast, applyPlatformReset, t])

  const applyScenarioFill = useCallback(
    async (payload: TemplateScenarioFill): Promise<UndoHandle> => {
      const prev = value
      let next: EditorTemplate
      if (value.channel === 'whatsapp') {
        const wb = (value.blocks as WaBlocks | undefined) ?? {}
        const nextBlocks: WaBlocks = {
          ...wb,
          buttons: (payload.buttons ?? []).map(b => ({ type: b.type, label: b.label, value: b.value })),
        }
        if (payload.image_url) {
          nextBlocks.types = {
            ...(wb.types ?? {}),
            'twilio/media': { body: payload.body, media: [payload.image_url] },
          }
        }
        next = {
          ...value,
          name: payload.name,
          body: payload.body,
          blocks: nextBlocks,
          blocks_format: 'wa-content',
          media_type: payload.image_url ? (value.media_type ?? 'image') : value.media_type,
        }
      } else if (value.channel === 'sms') {
        next = { ...value, name: payload.name, body: payload.body, blocks_format: 'sms-text' }
      } else {
        // email — the AI returns HTML; switch to the Tiptap composer so the body renders as-written.
        next = {
          ...value,
          name: payload.name,
          body: payload.body,
          subject: payload.subject ?? value.subject ?? '',
          blocks: payload.body,
          blocks_format: 'tiptap-html',
        }
      }
      onChange(next)
      return { sessionId: null, undo: () => onChange(prev) }
    },
    [value, onChange]
  )

  const smsStats = useMemo(() => {
    if (value.channel !== 'sms') return null
    const limit = hasEmoji(value.body) ? SMS_UCS2_LIMIT : SMS_GSM_LIMIT
    const segments = Math.max(1, Math.ceil(value.body.length / limit))
    return { limit, segments, encoding: hasEmoji(value.body) ? 'UCS-2' : 'GSM-7', length: value.body.length }
  }, [value.body, value.channel])

  async function uploadFile(file: File): Promise<string | null> {
    const headers: Record<string, string> = {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    }
    if (value.id) headers['X-Upload-TemplateId'] = value.id
    setUploading(true)
    try {
      const r = await fetch(uploadUrl, { method: 'POST', body: file, headers })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        showToast(err?.error || t('templates.editor.uploadFailed', { status: r.status }), 'error')
        return null
      }
      const data = await r.json()
      return data.url as string
    } finally {
      setUploading(false)
    }
  }

  async function createShortLink(destination: string): Promise<string | null> {
    try {
      const r = await fetch(shortUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ destination_url: destination, kind: 'page', variant_id: value.id ?? null }),
      })
      if (!r.ok) return destination
      const data = await r.json()
      return (data.url as string) || destination
    } catch {
      return destination
    }
  }

  function pickFile(accept = 'image/*'): Promise<File | null> {
    return new Promise(resolve => {
      const el = fileRef.current
      if (!el) return resolve(null)
      el.accept = accept
      el.onchange = () => resolve(el.files?.[0] ?? null)
      el.value = ''
      el.click()
    })
  }

  function insertAtCursor(snippet: string) {
    const el = textRef.current
    if (!el) {
      onChange({ ...value, body: value.body + snippet })
      return
    }
    const start = el.selectionStart ?? value.body.length
    const end = el.selectionEnd ?? value.body.length
    const next = value.body.slice(0, start) + snippet + value.body.slice(end)
    onChange({ ...value, body: next })
    requestAnimationFrame(() => {
      el.focus()
      el.selectionStart = el.selectionEnd = start + snippet.length
    })
  }

  async function onInsertShortLink() {
    const dest = await askText({
      title: t('templates.editor.insertShortLink'),
      message: t('templates.editor.shortLinkTarget'),
      placeholder: 'https://…',
      confirmLabel: t('templates.editor.createLink'),
    })
    if (!dest) return
    const u = await createShortLink(dest)
    if (u) insertAtCursor(u)
  }

  async function onPickImageTextual() {
    const file = await pickFile()
    if (!file) return
    const uploaded = await uploadFile(file)
    if (!uploaded) return
    const u = await createShortLink(uploaded)
    insertAtCursor(u ?? uploaded)
  }

  async function runPreview() {
    setPreviewing(true)
    try {
      const res = await fetch(`${apiBase}/preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: value.channel, slug: value.slug, variables: {} }),
      })
      setPreview({ ...(await res.json()), renderedFor: value.body })
    } finally {
      setPreviewing(false)
    }
  }

  const emojiPanel = showEmoji && <EmojiPicker anchor={emojiBtn} onPick={insertAtCursor} onClose={() => setShowEmoji(false)} />

  const TOOL =
    'inline-flex h-control items-center gap-1.5 px-3 bg-surface border border-border-secondary hover:bg-surface-secondary text-foreground rounded-lg font-medium transition-colors disabled:opacity-60'
  const toolbar = (
    <div className="flex flex-wrap gap-1.5 mt-2 text-xs">
      <button ref={emojiBtn} type="button" className={TOOL} onClick={() => setShowEmoji(s => !s)}>
        <Smile className="w-3.5 h-3.5" />
        {t('templates.editor.emoji')}
      </button>
      <button type="button" className={TOOL} onClick={onInsertShortLink}>
        <Link2 className="w-3.5 h-3.5" />
        {t('templates.editor.shortLink')}
      </button>
      {value.channel === 'whatsapp' && (
        <button
          type="button"
          className={TOOL}
          title={t('templates.editor.storeNameTitle')}
          onClick={() => insertAtCursor(`{{${BRAND_VAR}}}`)}
        >
          <Store className="w-3.5 h-3.5" />
          {t('templates.editor.storeName')}
        </button>
      )}
      <button type="button" disabled={uploading} className={TOOL} onClick={onPickImageTextual}>
        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
        {t('templates.editor.imageShortLink')}
      </button>
    </div>
  )

  return (
    <>
    {banner && <div className="mb-4">{banner}</div>}
    <div className={embedded ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-2 gap-6 max-md:gap-4'}>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" />
      {!embedded && (
        <p className="md:hidden text-sm text-foreground-secondary">
          {t('templates.editor.tabletNote')}
        </p>
      )}
      <fieldset disabled={readOnly} className={`m-0 min-w-0 border-0 p-0 ${embedded ? 'space-y-4' : 'hidden md:block space-y-4'}`}>
        {canUseScenarioFill && !readOnly && !value.id && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setScenarioOpen(true)}
              className="inline-flex h-control shrink-0 items-center gap-1.5 rounded-lg border border-border-secondary bg-surface px-3 text-sm font-semibold text-foreground hover:bg-surface-secondary"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent-500" aria-hidden />
              <span className="whitespace-nowrap">{t('templates.editor.fillScenario')}</span>
            </button>
            <span className="min-w-0 text-[11px] text-foreground-muted">
              {/* i18n-keys: admin.customers.templates.editor.scenarioHint.* */}
              {t(`templates.editor.scenarioHint.${value.channel}`)}
            </span>
          </div>
        )}
        <div>
          {aiLabel({
            label: t('templates.editor.name'),
            field: 'Template name',
            value: value.name,
            onChange: name => onChange({ ...value, name }),
            format: 'plain',
            maxLength: 80,
            context: `A short human name for a ${value.channel} template with slug "${value.slug}". Body starts: "${(value.body ?? '').replace(/<[^>]+>/g, ' ').slice(0, 160)}"`,
            children: (
              <input
                className="w-full px-4 py-2 max-md:h-control pe-10 border border-border-default border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                value={value.name}
                onChange={e => onChange({ ...value, name: e.target.value })}
              />
            ),
          })}
        </div>

        {value.channel === 'email' && (
          <>
            <div>
              {aiLabel({
                label: t('templates.editor.subject'),
                field: 'Email subject',
                value: value.subject ?? '',
                onChange: subject => onChange({ ...value, subject }),
                format: 'subject',
                context: `${aiCtx} Email text: "${(value.body ?? '')
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .slice(0, 400)}"`,
                children: (
                  <input
                    className="w-full px-4 py-2 max-md:h-control pe-10 border border-border-default border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                    value={value.subject ?? ''}
                    onChange={e => onChange({ ...value, subject: e.target.value })}
                    placeholder={t('templates.editor.subjectPlaceholder', { token: '{{order_number}}' })}
                  />
                ),
              })}
            </div>
            <div>
              {aiLabel({
                label: t('templates.editor.previewText'),
                field: 'Email preview text',
                value: value.preheader ?? '',
                onChange: preheader => onChange({ ...value, preheader }),
                format: 'plain',
                maxLength: 200,
                context: `${aiCtx} The short preview text shown after the subject in the inbox list. Subject: "${value.subject ?? ''}".`,
                children: (
                  <input
                    className="w-full px-4 py-2 max-md:h-control pe-10 border border-border-default border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                    value={value.preheader ?? ''}
                    maxLength={200}
                    onChange={e => onChange({ ...value, preheader: e.target.value })}
                    placeholder={t('templates.editor.previewTextHint')}
                  />
                ),
              })}
            </div>
            {!kind && <ShowOn tags={value.tags ?? []} onChange={tags => onChange({ ...value, tags })} />}
            {!kind && (
              <div>
                <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">
                  {t('templates.editor.layout')}
                </label>
                <AdminSelect
                  value={value.layout ?? 'store'}
                  onChange={v => onChange({ ...value, layout: v as 'store' | 'none' })}
                  options={[
                    { value: 'store', label: t('templates.editor.storeLayout'), hint: t('templates.editor.storeLayoutHint') },
                    { value: 'none', label: t('templates.editor.noLayout'), hint: t('templates.editor.noLayoutHint') },
                  ]}
                />
              </div>
            )}
            <div>
              <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">
                {t('templates.editor.message')}
              </label>
              {value.blocks_format === 'email-blocks' ? (
                // Block-built emails (imported from campaigns) stay in the block builder; body keeps the rendered HTML.
                <EmailBlockBuilder
                  extraVariables={composerVars}
                  blocks={(value.blocks as any)?.blocks ?? []}
                  onChange={b =>
                    onChange({ ...value, blocks: { blocks: b }, body: renderBlocks(b), blocks_format: 'email-blocks' })
                  }
                />
              ) : (
                <div className="relative">
                  <EmailComposer
                    value={typeof value.body === 'string' ? value.body : ''}
                    onChange={html => onChange({ ...value, body: html, blocks: html, blocks_format: 'tiptap-html' })}
                    minHeight={360}
                    ctaHref={kind ? '{ctaUrl}' : '{storeUrl}'}
                    extraVariables={composerVars}
                  />
                  {/* Bottom corner: the top-right holds the composer's "Edit HTML source" button. */}
                  <AIBtn hide={readOnly}
                    placement="in-field"
                    anchorClassName="absolute end-2 bottom-2 z-10"
                    fieldLabel="Email body (HTML)"
                    value={typeof value.body === 'string' ? value.body : ''}
                    onChange={html => onChange({ ...value, body: html, blocks: html, blocks_format: 'tiptap-html' })}
                    {...ai}
                    format="html"
                    context={`${aiCtx} Subject: "${value.subject ?? ''}". Keep the structure; a single call-to-action button linking to ${kind ? '{ctaUrl}' : '{storeUrl}'}.`}
                  />
                </div>
              )}
              {kind && (
                <div className="mt-2">
                  <CampaignVariables kind={kind} channel="email" text={kindText} />
                </div>
              )}
              <p className="mt-1 text-xs text-foreground-secondary">
                {t.rich('templates.editor.tokensNote', { token: '{customer_first_name}', code: c => <code>{c}</code> })}
              </p>
            </div>
          </>
        )}

        {value.channel === 'sms' && (
          <div className="relative">
            {aiLabel({
              label: t('templates.editor.body'),
              field: 'SMS body',
              value: value.body,
              onChange: body => onChange({ ...value, body, blocks_format: 'sms-text' }),
              format: 'sms',
              multiline: true,
              children: (
                <textarea
                  ref={textRef}
                  className="w-full px-4 py-2 pe-10 border border-border-default border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm font-mono"
                  rows={6}
                  value={value.body}
                  onChange={e => onChange({ ...value, body: e.target.value, blocks_format: 'sms-text' })}
                />
              ),
            })}
            {toolbar}
            {emojiPanel}
            {smsStats && (
              <p className="mt-1 text-xs text-foreground-secondary">
                {t('templates.editor.smsStats', {
                  length: smsStats.length,
                  limit: smsStats.limit,
                  encoding: smsStats.encoding,
                  count: smsStats.segments,
                  n: formatNumber(smsStats.segments),
                })}
                {smsStats.encoding === 'UCS-2' && ` · ${t('templates.editor.ucs2Note')}`}
              </p>
            )}
            <div className="mt-3">
              <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5" htmlFor="dlt-template-id">
                {t('templates.editor.dltId')}
              </label>
              <input
                id="dlt-template-id"
                className="w-full px-4 py-2 max-md:h-control border border-border-default rounded-lg bg-surface text-foreground text-sm font-mono"
                placeholder={t('templates.editor.dltPlaceholder')}
                maxLength={40}
                value={value.dlt_template_id ?? ''}
                onChange={e => onChange({ ...value, dlt_template_id: e.target.value })}
              />
              <p className="mt-1 text-xs text-foreground-secondary">{t('templates.editor.dltNote')}</p>
            </div>
            {kind && (
              <div className="mt-2">
                <CampaignVariables kind={kind} channel="sms" text={kindText} />
              </div>
            )}
          </div>
        )}

        {value.channel === 'whatsapp' &&
          (() => {
            const waBlocks = (value.blocks as WaBlocks | undefined) ?? {}
            const cards = waBlocks.carousel?.cards ?? []
            const buttons = waBlocks.buttons ?? []
            const isApproved = value.approval_status === 'approved' || value.aws_approval_status === 'approved'
            const mediaLocked = isApproved && !!value.media_type

            const setBlocks = (patch: Partial<WaBlocks>) =>
              onChange({ ...value, blocks: { ...waBlocks, ...patch }, blocks_format: 'wa-content' })

            const setCards = (next: WaCarouselCard[]) => setBlocks({ carousel: { cards: next } })
            const addCard = () => setCards([...cards, { title: '', body: '', buttons: [] }])
            const removeCard = (i: number) => setCards(cards.filter((_, idx) => idx !== i))
            const updateCard = (i: number, patch: Partial<WaCarouselCard>) =>
              setCards(cards.map((c, idx) => (idx === i ? { ...c, ...patch } : c)))

            const setButtons = (next: WaButton[]) => setBlocks({ buttons: next })
            const addButton = () => setButtons([...buttons, { type: 'quick_reply', label: '' }])
            const removeButton = (i: number) => setButtons(buttons.filter((_, idx) => idx !== i))
            const updateButton = (i: number, patch: Partial<WaButton>) =>
              setButtons(buttons.map((b, idx) => (idx === i ? { ...b, ...patch } : b)))

            const onPickCardMedia = async (i: number) => {
              const file = await pickFile()
              if (!file) return
              const url = await uploadFile(file)
              if (url) updateCard(i, { media_url: url })
            }

            const setHeaderMedia = (url: string) => {
              const types = { ...(waBlocks.types ?? {}), 'twilio/media': { body: value.body, media: [url] } }
              onChange({
                ...value,
                blocks: { ...waBlocks, types },
                blocks_format: 'wa-content',
                media_type: value.media_type ?? 'image',
              })
            }

            // A video header goes to the gallery (the template asset route takes images only).
            const uploadHeaderVideo = async (file: File): Promise<string | null> => {
              if (!VIDEO_TYPES.includes(file.type)) {
                showToast(t('templates.editor.videoType'), 'error')
                return null
              }
              if (file.size > VIDEO_MAX) {
                showToast(t('templates.editor.videoTooBig'), 'error')
                return null
              }
              setUploading(true)
              try {
                return (await uploadGalleryVideo(file)).video.url
              } catch (e) {
                showToast((e as Error).message || t('templates.editor.videoUploadFailed'), 'error')
                return null
              } finally {
                setUploading(false)
              }
            }

            const onPickHeaderMedia = async () => {
              if (mediaLocked) {
                showToast(
                  t('templates.editor.mediaLocked', { type: value.media_type ?? '' }),
                  'info'
                )
              }
              const isVideo = galleryMedia && value.media_type === 'video'
              const file = await pickFile(isVideo ? VIDEO_TYPES.join(',') : 'image/*')
              if (!file) return
              const url = isVideo ? await uploadHeaderVideo(file) : await uploadFile(file)
              if (url) setHeaderMedia(url)
            }

            async function onSubmitForApproval() {
              const ok = await confirm({
                title: t('templates.editor.submitTitle'),
                message: t('templates.editor.submitMessage', {
                  name: value.name || value.slug,
                  category: (value.meta_category ?? 'UTILITY').toLowerCase(),
                }),
                confirmLabel: t('templates.editor.saveSubmit'),
              })
              if (!ok) return
              setSubmitting(true)
              try {
                const saved = await onSave(true)
                if (!saved?.id) return
                const r = await fetch(`${apiBase}/wa/submit-approval`, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ templateId: saved.id, category: saved.meta_category ?? 'UTILITY', ...(submitTo ? { provider: submitTo } : {}) }),
                })
                const data = await r.json().catch(() => ({}))
                if (!r.ok) {
                  showToast(data?.message || data?.error || t('templates.editor.submitFailed', { status: r.status }), 'error')
                  return
                }
                // Only the provider(s) submitted to change; the other keeps its status.
                const res = data.results ?? { [data.provider === 'aws' ? 'aws' : 'twilio']: { status: data.status } }
                onChange({
                  ...saved,
                  ...(res.twilio ? { approval_status: res.twilio.status ?? 'pending', approval_reason: null } : {}),
                  ...(res.aws ? { aws_approval_status: res.aws.status ?? 'pending', aws_approval_reason: null } : {}),
                  needs_resubmission: false,
                })
                const failedOn = Object.entries(data.errors ?? {}).map(([k, m]) => `${k === 'aws' ? 'AWS' : 'Twilio'}: ${m}`)
                const name = String(data.name)
                if (failedOn.length) showToast(t('templates.editor.submittedPartly', { name, errors: failedOn.join('; ') }), 'error')
                else showToast(t('templates.editor.submitted', { name }), 'success')
              } finally {
                setSubmitting(false)
              }
            }

            async function onReCheckApproval() {
              setSubmitting(true)
              try {
                const r = await fetch(`${apiBase}/wa/sync-approval`, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: '{}',
                })
                if (!r.ok) {
                  showToast(t('templates.editor.recheckFailed', { status: r.status }), 'error')
                  return
                }
                const fresh = await fetch(`${apiBase}/${value.channel}/${encodeURIComponent(value.slug)}`).then(x =>
                  x.ok ? x.json() : null
                )
                if (fresh) onChange(toEditorTemplate(fresh))
                showToast(t('templates.editor.refreshed'), 'success')
              } finally {
                setSubmitting(false)
              }
            }

            const rejectedReason = value.approval_status === 'rejected' ? value.approval_reason : value.aws_approval_reason
            const vars = [...new Set([...(value.body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m => m[1]))].sort(
              (x, y) => +x - +y
            )
            const samples = waBlocks.variables ?? {}

            return (
              <>
                <div>
                  <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">
                    {t('templates.editor.metaCategory')}
                  </label>
                  <AdminSelect
                    value={value.meta_category ?? 'UTILITY'}
                    onChange={v => onChange({ ...value, meta_category: v })}
                    options={[
                      { value: 'MARKETING', label: t('templates.mode.marketing') },
                      { value: 'UTILITY', label: t('templates.mode.utility') },
                      { value: 'AUTHENTICATION', label: t('templates.mode.authentication') },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">
                    {t('templates.editor.headerMediaType')}{' '}
                    {mediaLocked && <span className="text-xs text-foreground-muted">{t('templates.editor.lockedAfterApproval')}</span>}
                  </label>
                  <div className="flex flex-wrap gap-2 items-center">
                    <AdminSelect
                      className="w-48"
                      disabled={mediaLocked}
                      value={value.media_type ?? ''}
                      onChange={v => onChange({ ...value, media_type: v || null })}
                      options={[
                        { value: '', label: t('templates.editor.media.none') },
                        { value: 'image', label: t('templates.editor.media.image') },
                        { value: 'video', label: t('templates.editor.media.video') },
                        { value: 'document', label: t('templates.editor.media.document') },
                      ]}
                    />
                    {value.media_type && (
                      <button
                        type="button"
                        disabled={uploading}
                        className={`${TOOL} text-xs`}
                        onClick={onPickHeaderMedia}
                      >
                        {uploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        {t('templates.editor.uploadHeader')}
                      </button>
                    )}
                    {galleryMedia && value.media_type === 'image' && (
                      <AiMediaButton
                        feature="template_image"
                        sizes={[AI_SIZE_PRESETS.landscape, AI_SIZE_PRESETS.square]}
                        defaultPrompt={value.name ? `WhatsApp header image for "${value.name}", clean composition, no text` : undefined}
                        usageRef={value.id}
                        triggerClassName={`${TOOL} text-xs`}
                        onPick={img => setHeaderMedia(img.url)}
                      />
                    )}
                    {galleryMedia && value.media_type === 'video' && (
                      <AiVideoButton
                        feature="template_video"
                        defaultPrompt={value.name ? `Short header video for "${value.name}", no text` : undefined}
                        defaultAspect="16:9"
                        usageRef={value.id}
                        triggerClassName={`${TOOL} text-xs`}
                        onPick={v => setHeaderMedia(v.url)}
                      />
                    )}
                  </div>
                  {(waBlocks.types as any)?.['twilio/media']?.media?.[0] && (
                    <p className="mt-1 text-xs text-foreground-secondary truncate" title={(waBlocks.types as any)['twilio/media'].media[0]}>
                      {t('templates.editor.currentMedia', { url: (waBlocks.types as any)['twilio/media'].media[0] })}
                    </p>
                  )}
                </div>

                <div className="relative">
                  {aiLabel({
                    label: t('templates.editor.waBodyLabel', { one: '{{1}}', two: '{{2}}', token: '{{brand_name}}' }),
                    field: 'WhatsApp body',
                    value: value.body,
                    onChange: body => onChange({ ...value, body, blocks_format: 'wa-content' }),
                    format: 'whatsapp',
                    multiline: true,
                    children: (
                      <textarea
                        ref={textRef}
                        className="w-full px-4 py-2 pe-10 border border-border-default border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm font-mono"
                        rows={6}
                        value={value.body}
                        onChange={e => onChange({ ...value, body: e.target.value, blocks_format: 'wa-content' })}
                      />
                    ),
                  })}
                  {toolbar}
                  {emojiPanel}
                </div>

                <div className="border border-border-default rounded-lg p-3 bg-surface-elevated">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-foreground">{t('templates.editor.actionButtons', { n: buttons.length })}</span>
                    <button
                      type="button"
                      disabled={buttons.length >= 3}
                      className="px-2 py-1 max-md:min-h-control text-xs border border-border-default rounded-lg hover:bg-surface-secondary disabled:opacity-50"
                      onClick={addButton}
                    >
                      {t('templates.editor.addButton')}
                    </button>
                  </div>
                  <p className="text-xs text-foreground-muted mb-2">
                    {t('templates.editor.chipsNote')}
                  </p>
                  <div className="space-y-2">
                    {buttons.map((btn, i) => (
                      <div
                        key={i}
                        className="flex flex-wrap items-center gap-2 border border-border-default rounded-lg p-2 bg-surface-secondary"
                      >
                        <AdminSelect
                          sm
                          className="w-36"
                          value={btn.type}
                          onChange={v => updateButton(i, { type: v as WaButton['type'], value: '' })}
                          options={[
                            { value: 'quick_reply', label: t('templates.editor.button.quickReply') },
                            { value: 'url', label: t('templates.editor.button.url') },
                            { value: 'phone', label: t('templates.editor.button.phone') },
                          ]}
                        />
                        <div className="relative flex-1 min-w-[8rem]">
                          <input
                            className="field-sm w-full pe-9 border border-border-secondary rounded-lg bg-surface text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                            placeholder={t('templates.editor.buttonLabel')}
                            maxLength={25}
                            value={btn.label}
                            onChange={e => updateButton(i, { label: e.target.value })}
                          />
                          <AIBtn hide={readOnly}
                            placement="in-field"
                            anchorClassName="absolute end-1 top-1/2 -translate-y-1/2"
                            fieldLabel="WhatsApp button label"
                            value={btn.label}
                            onChange={label => updateButton(i, { label })}
                            {...ai}
                            format="label"
                            maxLength={25}
                            context={`${aiCtx} Button type: ${btn.type}.`}
                          />
                        </div>
                        {btn.type !== 'quick_reply' && (
                          <input
                            className="field-sm border border-border-secondary rounded-lg bg-surface text-sm text-foreground flex-1 min-w-[10rem] focus:outline-none focus:ring-2 focus:ring-accent-500"
                            placeholder={btn.type === 'url' ? t('templates.editor.urlPlaceholder', { token: '{{1}}' }) : place?.isIndia === false ? samplePhone(place.country).replace(/\s/g, '') : '+911234567890'}
                            value={btn.value ?? ''}
                            onChange={e => updateButton(i, { value: e.target.value })}
                          />
                        )}
                        <button
                          type="button"
                          className="text-xs text-red-600 hover:underline"
                          onClick={() => removeButton(i)}
                        >
                          {t('templates.editor.remove')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border border-border-default rounded-lg p-3 bg-surface-elevated">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-foreground">{t('templates.editor.carousel', { n: cards.length })}</span>
                    <button
                      type="button"
                      disabled={cards.length >= 10}
                      className="px-2 py-1 max-md:min-h-control text-xs border border-border-default rounded-lg hover:bg-surface-secondary disabled:opacity-50"
                      onClick={addCard}
                    >
                      {t('templates.editor.addCard')}
                    </button>
                  </div>
                  {cards.length === 0 && (
                    <p className="text-xs text-foreground-muted">
                      {t('templates.editor.noCards')}
                    </p>
                  )}
                  <div className="space-y-3">
                    {cards.map((card, i) => (
                      <div
                        key={i}
                        className="border border-border-default rounded-lg p-2 bg-surface-secondary relative"
                      >
                        <button
                          type="button"
                          className="absolute top-1 end-1 text-xs text-red-600 hover:underline"
                          onClick={() => removeCard(i)}
                        >
                          {t('templates.editor.remove')}
                        </button>
                        <div className="text-xs text-foreground-secondary mb-1">{t('templates.editor.card', { n: i + 1 })}</div>
                        <div className="relative mb-1">
                          <input
                            className="w-full pe-9 border border-border-default rounded-lg px-2 py-1 max-md:h-control text-sm"
                            placeholder={t('templates.editor.cardTitle')}
                            value={card.title ?? ''}
                            onChange={e => updateCard(i, { title: e.target.value })}
                          />
                          <AIBtn hide={readOnly}
                            placement="in-field"
                            anchorClassName="absolute end-1 top-1/2 -translate-y-1/2"
                            fieldLabel={`Carousel card ${i + 1} title`}
                            value={card.title ?? ''}
                            onChange={title => updateCard(i, { title })}
                            {...ai}
                            format="label"
                            maxLength={60}
                          />
                        </div>
                        <div className="relative">
                          <textarea
                            className="w-full pe-9 border border-border-default rounded-lg px-2 py-1 text-sm font-mono"
                            rows={2}
                            placeholder={t('templates.editor.cardBody', { one: '{{1}}', two: '{{2}}' })}
                            value={card.body ?? ''}
                            onChange={e => updateCard(i, { body: e.target.value })}
                          />
                          <AIBtn hide={readOnly}
                            placement="in-field"
                            anchorClassName="absolute end-1 bottom-1"
                            fieldLabel={`Carousel card ${i + 1} body`}
                            value={card.body ?? ''}
                            onChange={body => updateCard(i, { body })}
                            {...ai}
                            format="whatsapp"
                            maxLength={160}
                          />
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <button
                            type="button"
                            disabled={uploading}
                            className={`${TOOL} text-xs`}
                            onClick={() => onPickCardMedia(i)}
                          >
                            {uploading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : card.media_url ? (
                              <RefreshCw className="w-3.5 h-3.5" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5" />
                            )}
                            {card.media_url ? t('templates.editor.replaceMedia') : t('templates.editor.addMedia')}
                          </button>
                          {galleryMedia && (
                            <AiMediaButton
                              feature="template_image"
                              sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.landscape]}
                              defaultPrompt={card.title || undefined}
                              usageRef={value.id}
                              triggerClassName={`${TOOL} text-xs`}
                              onPick={img => updateCard(i, { media_url: img.url })}
                            />
                          )}
                          {card.media_url && (
                            <span className="min-w-0 text-xs text-foreground-secondary truncate flex-1" title={card.media_url}>{card.media_url}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {vars.length > 0 && (
                  <div className="border border-border-default rounded-lg p-3 bg-surface-elevated">
                    <div className="text-sm font-medium text-foreground mb-1">{t('templates.editor.samplesTitle')}</div>
                    <p className="text-xs text-foreground-muted mb-2">
                      {t('templates.editor.samplesNote')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {vars.map(v => (
                        <label key={v} className="flex items-center gap-2 text-xs">
                          <code className="shrink-0 text-foreground-secondary">{`{{${v}}}`}</code>
                          <input
                            className="w-full px-3 py-1.5 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent text-xs"
                            placeholder={t('templates.editor.autoFilled')}
                            value={samples[v] ?? ''}
                            onChange={e => setBlocks({ variables: { ...samples, [v]: e.target.value } })}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border border-border-default rounded-lg p-3 bg-surface-elevated space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground me-auto">{t('templates.editor.metaApproval')}</span>
                    {(['twilio', 'aws'] as const).map(p => {
                      const st = p === 'aws' ? value.aws_approval_status : value.approval_status
                      return (
                        <span key={p} className="inline-flex items-center gap-1 text-xs text-foreground-muted">
                          {p === 'aws' ? 'AWS' : 'Twilio'}
                          <span className={`inline-block px-1.5 py-0.5 text-[11px] font-medium rounded ${waTone(st)}`}>
                            {waStatus(st)}
                          </span>
                        </span>
                      )
                    })}
                    {metaActions && !readOnly && (
                      <>
                        <AdminSelect
                          ariaLabel={t('templates.editor.submitProvider')}
                          sm
                          className="w-40"
                          value={submitTo}
                          disabled={submitting}
                          onChange={v => setSubmitTo(v as typeof submitTo)}
                          options={[
                            { value: '', label: t('templates.editor.activeProvider') },
                            { value: 'twilio', label: 'Twilio' },
                            { value: 'aws', label: 'AWS' },
                            { value: 'both', label: 'Twilio + AWS' },
                          ]}
                        />
                        <button
                          type="button"
                          disabled={submitting || !value.slug}
                          className={`${TOOL} text-xs`}
                          onClick={onSubmitForApproval}
                        >
                          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          {t('templates.editor.saveSubmitMeta')}
                        </button>
                        <button
                          type="button"
                          disabled={submitting || !value.id}
                          className={`${TOOL} text-xs`}
                          onClick={onReCheckApproval}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {t('templates.editor.recheck')}
                        </button>
                      </>
                    )}
                    {metaActions && !readOnly && canResetToPlatform && value.id && (
                      <button
                        type="button"
                        disabled={resetBusy || submitting}
                        className={`${TOOL} text-xs`}
                        onClick={onResetToPlatform}
                        title={t('templates.editor.overwriteTitle')}
                      >
                        {resetBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        {t('templates.reset.title')}
                      </button>
                    )}
                  </div>
                  {!!value.languages?.length && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                      <span>{t('templates.editor.languages')}</span>
                      {value.languages.map(l => {
                        const sent = [['Twilio', l.approval_status], ['AWS', l.aws_approval_status]].filter(([, st]) => st)
                        return (
                          <span key={l.locale} className="inline-flex items-center gap-1 rounded border border-border-default px-1.5 py-0.5">
                            <span className="text-foreground">{isLocale(l.locale) ? LOCALE_INFO[l.locale].label : l.locale}</span>
                            {(sent.length ? sent : [['', undefined]]).map(([provider, st]) => (
                              <span key={provider} className={`inline-block px-1.5 py-0.5 text-[11px] font-medium rounded ${waTone(st)}`}>
                                {provider ? `${provider} ${waStatus(st)}` : waStatus(st)}
                              </span>
                            ))}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  {value.needs_resubmission && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {t('templates.editor.unreviewed')}
                    </p>
                  )}
                  {[value.approval_status, value.aws_approval_status].some(x => x === 'pending' || x === 'received') && (
                    <p className="text-xs text-foreground-muted">
                      {t('templates.editor.waiting')}
                    </p>
                  )}
                  {(value.approval_status === 'rejected' || value.aws_approval_status === 'rejected') &&
                    (rejectedReason && !/unknown/i.test(rejectedReason) ? (
                      <p className="text-xs text-red-700 dark:text-red-400">
                        {t.rich('templates.editor.rejectedFor', { reason: rejectedReason, b: c => <b>{c}</b> })}
                      </p>
                    ) : (
                      <div className="text-xs text-red-700 dark:text-red-400">
                        <p>
                          {t.rich('templates.editor.rejectedNoReason', { b: c => <b>{c}</b> })}
                        </p>
                        <ul className="mt-1 list-disc ps-4 space-y-0.5">
                          {rejectionHints(value.body ?? '', value.blocks as WaBlocks, value.meta_category).map(h => (
                            <li key={h}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </div>
              </>
            )
          })()}

        {embedded && !readOnly && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onSave(true)}
              disabled={saving}
              className="px-5 h-control bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold transition-colors text-sm disabled:opacity-60"
            >
              {saving ? t('templates.editor.saving') : t('templates.editor.saveTemplate')}
            </button>
            <span className="text-[11px] text-foreground-muted">
              {t('templates.editor.savedToLibrary')}
            </span>
          </div>
        )}
      </fieldset>

      {!embedded && (
        <div className="admin-sticky-pane bg-surface-secondary/50 rounded-lg border border-border-default p-4">
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm font-semibold text-foreground-secondary uppercase tracking-wide">{t('templates.editor.preview')}</div>
            {value.channel === 'email' && (
              <button
                type="button"
                onClick={runPreview}
                disabled={previewing || !value.slug}
                className="text-xs px-3 py-1.5 max-md:min-h-control bg-surface border border-border-default border-border-secondary hover:bg-surface-secondary text-foreground rounded-lg font-medium transition-colors disabled:opacity-60"
              >
                {previewing ? t('templates.editor.rendering') : t('templates.editor.renderSample')}
              </button>
            )}
          </div>
          {value.channel !== 'email' ? (
            (() => {
              // SMS / WhatsApp: live handset preview of what's being edited (buttons, carousel, media included).
              const wb = (value.blocks as WaBlocks | undefined) ?? {}
              return (
                <PhonePreview
                  channel={value.channel}
                  body={value.body}
                  vars={value.channel === 'whatsapp' ? { ...(wb.variables ?? {}), [BRAND_VAR]: tenantContext?.storeName ?? t('templates.editor.thisStore') } : {}}
                  headerMedia={
                    value.channel === 'whatsapp' ? ((wb.types as any)?.['twilio/media']?.media?.[0] ?? null) : null
                  }
                  buttons={value.channel === 'whatsapp' ? (wb.buttons ?? []) : []}
                  cards={value.channel === 'whatsapp' ? (wb.carousel?.cards ?? []) : []}
                />
              )
            })()
          ) : (
            <>
              {/* Branded server render while it matches the editor; otherwise a live render of what's being typed. */}
              {(() => {
                const server = preview?.body && preview.renderedFor === value.body ? preview : null
                // Same renderer + sample data as the campaign editor's preview, so both pages match.
                const subject = server ? server.subject : previewSubject(value.subject ?? '', samples, place)
                const empty = `<p style="color:#999">${t('templates.editor.startWriting')}</p>`
                const html = server
                  ? server.body!
                  : value.layout === 'none'
                    ? emailBodyDoc(value.body || empty, samples, place)
                    : emailPreviewDoc(value.body || empty, undefined, samples, place)
                return (
                  <>
                    {subject && <div className="font-semibold mb-2">{subject}</div>}
                    <iframe
                      title={t('templates.editor.emailPreview')}
                      srcDoc={html}
                      sandbox=""
                      className="w-full bg-surface-elevated border border-border-default rounded-lg"
                      style={{ minHeight: 520 }}
                    />
                    {!server && (
                      <p className="mt-2 text-[11px] text-foreground-muted">
                        {t('templates.editor.livePreview')}
                      </p>
                    )}
                  </>
                )
              })()}
            </>
          )}
          {preview?.missing && preview.missing.length > 0 && (
            <p className="mt-3 text-xs text-foreground-secondary">
              {t('templates.editor.sampleUsed', { names: preview.missing.join(', ') })}
            </p>
          )}
          {value.slug && (
            <div className="mt-4">
              <ApiCurlHint value={value} note={apiNote} />
            </div>
          )}
        </div>
      )}

      {/* Own row below editor and preview, not beside the preview. */}
      {!embedded && (
        <div className="hidden md:block lg:col-span-2">
          <FormFooter sticky={false} onCancel={onCancel}>
            {value.channel === 'email' && (
              <FormButton type="button" variant="secondary" icon={Eye} onClick={runPreview} disabled={previewing}>
                {t('templates.editor.preview')}
              </FormButton>
            )}
            {!readOnly && (
              <>
                <FormButton type="button" variant="secondary" icon={FilePen} onClick={() => onSave(false)} disabled={saving}>
                  {t('templates.editor.saveDraft')}
                </FormButton>
                <FormButton type="button" icon={saveLabel ? Save : Rocket} onClick={() => onSave(true)} disabled={saving}>
                  {saveLabel ?? t('templates.editor.publish')}
                </FormButton>
              </>
            )}
          </FormFooter>
        </div>
      )}
    </div>
    {canUseScenarioFill && (
      <ScenarioFillDialog
        open={scenarioOpen}
        onClose={() => setScenarioOpen(false)}
        channel={value.channel}
        templateMode={scenarioMode}
        tenantContext={scenarioTenant}
        current={scenarioSnapshot()}
        isPlatformLibrary={isPlatformLibrary ?? false}
        applyFill={applyScenarioFill}
        theme={scenarioFillTheme}
        apiEndpoint={scenarioFillEndpoint}
      />
    )}
    {resetDialog && (
      <ResetToPlatformDialog
        open
        onClose={() => (resetBusy ? undefined : setResetDialog(null))}
        onConfirm={() => applyPlatformReset(resetDialog.platform)}
        busy={resetBusy}
        channel={value.channel}
        current={resetDialog.current}
        platform={{ body: resetDialog.platform.body, subject: resetDialog.platform.subject }}
        theme={scenarioFillTheme}
      />
    )}
    </>
  )
}

// Which admin pages offer this template, and on the order page, the situation it is for.
function ShowOn({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const t = useTranslations('admin.customers')
  const pages = pagesOf(tags)
  const scenario = scenarioOf('order', tags)?.id ?? null
  const keep = tags.filter(tag => !tag.startsWith('page:') && !tag.startsWith('scenario:'))
  const set = (p: PageKey[], s: string | null) => onChange([...keep, ...placementTags(p, s)])
  return (
    <div>
      <label className="block text-sm font-semibold text-foreground-secondary uppercase tracking-wide mb-1.5">{t('templates.editor.showOn')}</label>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {(Object.keys(PAGES) as PageKey[]).map(p => (
          <label key={p} className="flex items-center gap-2 text-sm text-foreground" title={PAGES[p].hint}>
            <input
              type="checkbox"
              checked={pages.includes(p)}
              onChange={e => set(e.target.checked ? [...pages, p] : pages.filter(x => x !== p), scenario)}
            />
            {PAGES[p].label}
          </label>
        ))}
      </div>
      {pages.includes('order') && (
        <div className="mt-2 max-w-sm">
          <AdminSelect
            value={scenario ?? ''}
            onChange={v => set(pages, v || null)}
            options={[
              { value: '', label: t('templates.editor.anyOrder'), hint: t('templates.editor.anyOrderHint') },
              ...PAGES.order.scenarios.map(s => ({ value: s.id, label: s.label, hint: t('templates.editor.scenarioOffered') })),
            ]}
          />
        </div>
      )}
    </div>
  )
}
