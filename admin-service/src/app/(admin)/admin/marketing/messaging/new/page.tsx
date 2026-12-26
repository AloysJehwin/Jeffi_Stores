'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, formatDate, zonedWallTime } from '@jeffi/i18n'
import { Bell, Mail, MessageSquare, MessageCircle, Sparkles, Loader2, Pencil, Paperclip, Send, X, Save } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import Popover from '@/components/ui/Popover'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedList } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import DateTimePicker from '@/components/ui/DateTimePicker'
import LibraryTemplatePicker from '@/components/admin/messaging-templates/LibraryTemplatePicker'
import LinkedTemplateEditor from '@/components/admin/messaging-templates/LinkedTemplateEditor'
import PhonePreview from '@/components/admin/messaging-templates/PhonePreview'
import { WhatsAppPreview, waSlots } from '@/components/admin/campaigns/WhatsAppTemplateEditor'
import WaParamsForm, { waParams, VarInput, usageContext } from '@/components/admin/campaigns/WaParamsForm'
import { PushFields, PushPreview } from '@/components/admin/campaigns/PushEditor'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import EmailBlockBuilder from '@/components/admin/email-composer/EmailBlockBuilder'
import { MESSAGING_VARIABLES } from '@/components/admin/email-composer/campaign-variables'
import { EMAIL_LAYOUT_OPTIONS } from '@/lib/templates/email-layouts'
import { renderBlocks, type EmailBlock } from '@/lib/templates/blocks'
import { MAX_ATTACHMENT_BYTES, hasEmailContent, type EmailAttachment, type MessagingEmail } from '@/lib/messaging/broadcast-shared'
import { pushCopyProblem, type PushChannel } from '@/lib/push/copy'
import { ap } from '@/lib/shared/admin-path'
import { formsHostForHost } from '@/lib/tenancy/forms-host'
import { RequireWrite, useCanUseAi } from '@/contexts/AdminScopesContext'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { useToast } from '@/contexts/ToastContext'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { useEditSession } from '@/hooks/useEditSession'
import { useSendMessage } from '@/hooks/useSendMessage'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { INDIA_REGION } from '@/lib/region/store-region'
import { isEuropeanStore } from '@/lib/legals/europe'
import type { AutosaveStatus } from '@/hooks/useAutosaveDraft'
import { BackLink, DraftLockBanner, FormButton, FormFooter, LockedFieldset, fieldInputCls, stickyAboveFooter } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import { assertDraftResponse, isDraftLockedError, lockHeaders } from '@/lib/client/draft-lock-client'
import Ltr from '@/components/ui/Ltr'

type Channel = 'email' | 'sms' | 'whatsapp'
// Push has no library template: its copy is written here and stored as channels.push.
type Tab = Channel | 'push'
type Channels = Partial<
  Record<
    Channel,
    { slug: string; vars?: Record<string, string>; subject?: string; media_url?: string; button_url?: string }
  >
>
type Payload = Omit<Channels, 'email'> & { email?: MessagingEmail; push?: PushChannel }
const TEMPLATE_CHANNELS: Channel[] = ['email', 'sms', 'whatsapp']
type Loaded = { slug: string; subject: string | null; body: string; approval_status: string | null; blocks?: any; layout?: 'store' | 'none' }
type EmailMode = 'template' | 'custom'
type CouponOption = { id: string; code: string; discount_type: string; discount_value: string | number; is_active?: boolean }
// The store layout's themes plus No layout; Custom is the Classic look, so it isn't offered separately.
const LAYOUT_CHOICES = EMAIL_LAYOUT_OPTIONS.filter(l => l.key !== 'custom')
const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

const CHANNELS: Array<{ key: Tab; icon: typeof Mail }> = [
  { key: 'email', icon: Mail },
  { key: 'sms', icon: MessageSquare },
  { key: 'whatsapp', icon: MessageCircle },
  { key: 'push', icon: Bell },
]

// Legacy Mailer drafts → the library templates they were imported as.
const LEGACY_SLUG: Record<string, string> = {
  promotion: 'messaging/promotion',
  announcement: 'messaging/announcement',
  event: 'messaging/event',
  review_form_share: 'messaging/review-form-share',
}

const AUDIENCE_VALUES = ['all', 'order_history', 'segment', 'tag', 'specific_user', 'app_users', 'app_installs']

// Offered only when the store has an app with push on.
const APP_AUDIENCES = new Set(['app_users', 'app_installs'])

const SEGMENT_VALUES = ['vip', 'loyal', 'repeat', 'one_time', 'new', 'at_risk', 'dormant', 'b2b', 'lead']

// Filled per recipient at send time — never asked for in the form.
const AUTO = /^(customer_|store_)|^(firstName|current_year|date)$/
const VAR_RE = /\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}?\}/g
const namedVars = (...texts: Array<string | null | undefined>) =>
  [...new Set(texts.flatMap(t => [...(t ?? '').matchAll(VAR_RE)].map(m => m[1])))].filter(
    v => !AUTO.test(v) && !/^\d+$/.test(v)
  )
const humanize = (v: string) =>
  v
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^\w/, c => c.toUpperCase())

const inputClass = fieldInputCls
const labelClass = 'block text-xs font-medium text-foreground-secondary mb-1.5'

interface ReviewFormOption {
  id: string
  title: string
  slug: string
}
interface Recipient {
  email: string | null
  phone: string | null
  first_name: string | null
  /** cooldown: had the day's offer pushes, so push is skipped; opted_out: listed, never messaged. */
  status?: 'cooldown' | 'opted_out'
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'locked'

const DRAFT_STORAGE_KEY = 'mailer_draft_id'

export default function NewMessagePage() {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const locale = useLocale()
  // Counts in the store's grouping; a schedule time is the store's wall clock, as the mailer routes read it.
  const { number: formatNumber, money: formatMoney } = useStoreFormatters()
  const storeRegion = useStoreConfig().region
  const india = useStoreIsIndia()
  const zone = storeRegion?.timeZone || INDIA_REGION.timeZone
  const clockNow = zonedWallTime(zone, new Date())
  // VIP and loyal are cut at 50,000 and 25,000 of the store's own money (filters/entities/customers.ts); abroad the label says so in its currency.
  const shortMoney = (n: number) => formatNumber(n, { style: 'currency', currency: storeRegion?.currency || DEFAULT_CURRENCY, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
  const segmentLabel = (v: string) =>
    india || (v !== 'vip' && v !== 'loyal')
      ? t(`messaging.new.segmentOption.${v}`)
      : v === 'vip'
        ? t('messaging.abroad.vip', { amount: shortMoney(50000) })
        : t('messaging.abroad.loyal', { amount: shortMoney(25000) })
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const [step, setStep] = useState(1)
  const [picked, setChannels] = useState<Channels>({})
  const [pickedPush, setPush] = useState<PushChannel | null>(null)
  const [vars, setVars] = useState<Record<string, string>>({})
  const [waVars, setWaVars] = useState<Record<string, string>>({})
  // _action WhatsApp templates: the header image and the button's destination for this send.
  const [waMedia, setWaMedia] = useState('')
  const [waLink, setWaLink] = useState('')
  const [loaded, setLoaded] = useState<Partial<Record<Channel, Loaded>>>({})
  const [editing, setEditing] = useState<Channel | null>(null)
  const [previewTab, setPreviewTab] = useState<Tab>('email')
  const [subject, setSubject] = useState('')
  const [title, setTitle] = useState('')
  // Email: a library template, or one written here (rich text or blocks) with its own layout, coupon and files.
  const [emailMode, setEmailMode] = useState<EmailMode>('template')
  const [emailFormat, setEmailFormat] = useState<'richtext' | 'blocks'>('blocks')
  const [emailBody, setEmailBody] = useState('')
  const [emailBlocks, setEmailBlocks] = useState<EmailBlock[]>([])
  const [emailLayout, setEmailLayout] = useState('')
  const [preheader, setPreheader] = useState('')
  const [replyTo, setReplyTo] = useState('')
  const [attachments, setAttachments] = useState<EmailAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [couponId, setCouponId] = useState('')
  const [coupons, setCoupons] = useState<CouponOption[] | null>(null)
  const [testSending, setTestSending] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [sendRate, setSendRate] = useState(14)
  const [audienceType, setAudienceType] = useState('all')
  const [daysSinceOrder, setDaysSinceOrder] = useState('30')
  const [segment, setSegment] = useState('vip')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [tagDefs, setTagDefs] = useState<string[]>([])
  const [specificUser, setSpecificUser] = useState<{ id: string; label: string } | null>(null)
  const [customerQuery, setCustomerQuery] = useState('')
  const customerBox = useRef<HTMLDivElement>(null)
  const [customerResults, setCustomerResults] = useState<{ id: string; full_name: string; email: string }[]>([])
  const [scheduledAt, setScheduledAt] = useState('')
  const [previewHtml, setPreviewHtml] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const setError = (text: string) => void (text && showToast(text, 'error'))
  const [reviewForms, setReviewForms] = useState<ReviewFormOption[]>([])
  const [audienceCount, setAudienceCount] = useState<number | null>(null)
  const [withPhone, setWithPhone] = useState(0)
  const [withEmail, setWithEmail] = useState(0)
  const [pushReach, setPushReach] = useState<{ devices: number; people: number; signedOut: number } | null>(null)
  // App audiences: signed-in customers left out because they opted out of marketing.
  const [optedOut, setOptedOut] = useState(0)
  const [audienceKey, setAudienceKey] = useState<string | null>(null)
  const previewDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const audienceDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [scenarioPrompt, setScenarioPrompt] = useState('')
  const [scenarioLoading, setScenarioLoading] = useState(false)
  const setScenarioError = (text: string | null) => void (text && showToast(text, 'error'))
  const canUseAi = useCanUseAi('mailer:write')

  const [draftId, setDraftId] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  // Per-admin draft lock: a non-holder sees the draft read-only and nothing autosaves.
  const lock = useDraftLock({ resourceType: 'mailer', resourceId: draftId })
  const lockRef = useRef(lock)
  lockRef.current = lock
  const edit = useEditSession({ resourceType: 'mailer', resourceId: draftId, lock })
  const [showRestoreBanner, setShowRestoreBanner] = useState(false)
  const draftIdRef = useRef<string | null>(null)
  // ?draftId= names a saved draft: no autosave (which would create a blank one) until it is loaded.
  const restoringRef = useRef(typeof window !== 'undefined' && !!new URLSearchParams(window.location.search).get('draftId'))
  const [restoreDone, setRestoreDone] = useState(!restoringRef.current)

  // Site Controls' SMS/WhatsApp/app push switches: an off channel is hidden and left out of what's saved/sent.
  const { sms: smsOn, whatsapp: waOn, push: pushOn } = useMessagingChannels()
  const shown = (k: Tab) => (k === 'sms' ? smsOn : k === 'whatsapp' ? waOn : k === 'push' ? pushOn : true)
  const push = pushOn ? pickedPush : null
  const channels = useMemo<Channels>(() => {
    const { sms, whatsapp, ...rest } = picked
    return { ...rest, ...(smsOn && sms ? { sms } : {}), ...(waOn && whatsapp ? { whatsapp } : {}) }
  }, [picked, smsOn, waOn])

  const tplActive = TEMPLATE_CHANNELS.filter(k => channels[k])
  const active: Tab[] = [...tplActive, ...(push ? (['push'] as const) : [])]
  const isOn = (k: Tab) => (k === 'push' ? !!push : !!channels[k])
  const pushProblem = push ? pushCopyProblem(push) : null
  const customEmail = emailMode === 'custom'
  const chosen = (k: Channel) => (k === 'email' ? customEmail || !!channels.email?.slug : !!channels[k]?.slug)
  const step1Ready = active.length > 0 && tplActive.every(chosen)

  // What the send stores: shared named vars for email/SMS, numbered slots for WhatsApp, push copy.
  const payloadChannels = useMemo<Payload>(() => {
    const out: Payload = {}
    if (channels.email && (customEmail || channels.email.slug))
      out.email = {
        ...(customEmail
          ? { mode: 'custom' as const, format: emailFormat, ...(emailFormat === 'blocks' ? { blocks: emailBlocks } : { body: emailBody }) }
          : { slug: channels.email.slug, vars }),
        ...(subject ? { subject } : {}),
        ...(preheader ? { preheader } : {}),
        ...(emailLayout ? { layout: emailLayout } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(replyTo.trim() ? { reply_to: replyTo.trim() } : {}),
      }
    if (channels.sms?.slug) out.sms = { slug: channels.sms.slug, vars }
    if (channels.whatsapp?.slug)
      out.whatsapp = {
        slug: channels.whatsapp.slug,
        vars: waVars,
        ...(waMedia ? { media_url: waMedia } : {}),
        ...(waLink ? { button_url: waLink } : {}),
      }
    if (push) out.push = push
    return out
  }, [channels, vars, waVars, waMedia, waLink, subject, push, customEmail, emailFormat, emailBlocks, emailBody, preheader, emailLayout, attachments, replyTo])
  const emailReady = !channels.email || hasEmailContent(payloadChannels.email)
  const ready = active.length > 0 && tplActive.every(chosen) && emailReady && !pushProblem

  useEffect(() => {
    fetch('/api/admin/review-forms?page=1')
      .then(r => r.json())
      .then(d => setReviewForms(d.forms || []))
      .catch(() => {})
    fetch('/api/admin/coupons?is_active=true', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setCoupons(d?.coupons ?? []))
      .catch(() => setCoupons([]))
    fetch('/api/admin/customer-tag-definitions', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setTagDefs((d?.definitions || []).map((x: { tag: string }) => x.tag)))
      .catch(() => {})
    const fromUrl = new URLSearchParams(window.location.search).get('draftId')
    if (fromUrl) {
      localStorage.setItem(DRAFT_STORAGE_KEY, fromUrl)
      void loadDraftFromUrl(fromUrl)
      return
    }
    if (localStorage.getItem(DRAFT_STORAGE_KEY)) setShowRestoreBanner(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    draftIdRef.current = draftId
  }, [draftId])

  // The coupon rides in the audience filter, where the send reads it (and makes each recipient eligible).
  const buildAudienceFilter = useCallback((): Record<string, unknown> => {
    const c = couponId ? { couponId } : {}
    if (audienceType === 'order_history') return { ...c, daysSinceOrder: parseInt(daysSinceOrder, 10) || 30 }
    if (audienceType === 'segment') return { ...c, segment }
    if (audienceType === 'tag') return { ...c, tags: selectedTags }
    if (audienceType === 'specific_user') return { ...c, userId: specificUser?.id }
    return c
  }, [audienceType, daysSinceOrder, segment, selectedTags, specificUser, couponId])

  // Picked templates' current content (drives the variable inputs and previews).
  const slugKey = tplActive.map(k => `${k}:${channels[k]?.slug ?? ''}`).join('|')
  useEffect(() => {
    let live = true
    for (const k of tplActive) {
      const slug = channels[k]?.slug
      if (!slug || loaded[k]?.slug === slug) continue
      fetch(`/api/admin/messaging-templates/${k}/${encodeURIComponent(slug)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(a => {
          if (!live || !a) return
          const v = a.current_version ?? {}
          setLoaded(p => ({
            ...p,
            [k]: {
              slug,
              subject: v.subject ?? null,
              body: v.body ?? '',
              approval_status: a.approval_status ?? null,
              blocks: v.blocks ?? null,
              layout: v.layout === 'none' ? 'none' : 'store',
            },
          }))
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugKey])

  const fields = useMemo(
    () =>
      namedVars(
        channels.email && !customEmail ? loaded.email?.subject : '',
        channels.email && !customEmail ? loaded.email?.body : '',
        channels.sms ? loaded.sms?.body : ''
      ).filter(f => !(couponId && /^(couponCode|discountPercent|discountLabel)$/.test(f))),
    [channels.email, channels.sms, loaded, customEmail, couponId]
  )
  const slots = channels.whatsapp && loaded.whatsapp ? waSlots(loaded.whatsapp.body) : []
  const waP = useMemo(
    () => (channels.whatsapp && loaded.whatsapp ? waParams(loaded.whatsapp.body, loaded.whatsapp.blocks) : null),
    [channels.whatsapp, loaded.whatsapp]
  )

  // Opening the page leaves no draft behind: the first one is made once something is entered.
  const untouched = !title && !subject && !Object.keys(payloadChannels).length && audienceType === 'all' && !couponId && !scheduledAt

  const triggerAutoSave = useCallback(() => {
    if (lockRef.current.readOnly || restoringRef.current || (untouched && !draftIdRef.current)) return
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current)
    setSaveState('saving')
    autoSaveRef.current = setTimeout(async () => {
      if (lockRef.current.readOnly || restoringRef.current) return setSaveState('idle')
      try {
        const payload = {
          draft_id: draftIdRef.current,
          template_key: 'library',
          title: title || subject || 'Draft',
          subject,
          channels: payloadChannels,
          audience_type: audienceType,
          audience_filter: buildAudienceFilter(),
          scheduled_at: scheduledAt || null,
          wizard_step: step,
        }
        const res = await fetch('/api/admin/mailer/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('mailer', draftIdRef.current) },
          credentials: 'include',
          body: JSON.stringify(payload),
        })
        if (res.status === 423) {
          // Someone else holds the draft: stop autosaving; offer the edits only if this tab held it.
          setSaveState('locked')
          lockRef.current.markLocked(lockRef.current.isMine ? payload : undefined)
          return
        }
        if (!res.ok) throw new Error()
        const data = await res.json()
        if (!draftIdRef.current) {
          setDraftId(data.id)
          localStorage.setItem(DRAFT_STORAGE_KEY, data.id)
        }
        setSaveState('saved')
        setTimeout(() => setSaveState('idle'), 2500)
      } catch {
        setSaveState('error')
      }
    }, 1500)
  }, [step, title, subject, payloadChannels, audienceType, buildAudienceFilter, scheduledAt, restoreDone, untouched])

  useEffect(() => {
    triggerAutoSave()
  }, [triggerAutoSave])

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (saveState === 'saving' || saveState === 'error') {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [saveState])

  async function restoreDraftFromId(id: string) {
    try {
      const res = await fetch(`/api/admin/mailer/${id}`, { credentials: 'include' })
      const campaign = res.ok ? (await res.json()).campaign : null
      if (!campaign || campaign.status !== 'draft') {
        localStorage.removeItem(DRAFT_STORAGE_KEY)
        setShowRestoreBanner(false)
        return
      }
      setDraftId(id)
      setTitle(campaign.title || '')
      setSubject(campaign.subject || '')
      const { push: savedPush, ...ch }: Payload = campaign.channels ?? {}
      if (campaign.template_key !== 'library' && LEGACY_SLUG[campaign.template_key]) {
        setChannels({ email: { slug: LEGACY_SLUG[campaign.template_key] } })
        setVars(campaign.template_data || {})
      } else {
        const em = ch.email
        setChannels({ ...ch, ...(em ? { email: { slug: em.slug ?? '' } } : {}) } as Channels)
        if (em) {
          setEmailMode(em.mode === 'custom' ? 'custom' : 'template')
          if (em.format) setEmailFormat(em.format)
          setEmailBody(em.body ?? '')
          setEmailBlocks(Array.isArray(em.blocks) ? (em.blocks as EmailBlock[]) : [])
          setEmailLayout(em.layout ?? '')
          setPreheader(em.preheader ?? '')
          setReplyTo(em.reply_to ?? '')
          setAttachments(em.attachments ?? [])
        }
        setCouponId(typeof campaign.audience_filter?.couponId === 'string' ? campaign.audience_filter.couponId : '')
        setPush(savedPush ?? null)
        setVars(ch.email?.vars ?? ch.sms?.vars ?? {})
        setWaVars(ch.whatsapp?.vars ?? {})
        setWaMedia(ch.whatsapp?.media_url ?? '')
        setWaLink(ch.whatsapp?.button_url ?? '')
      }
      setAudienceType(campaign.audience_type || 'all')
      const dso = campaign.audience_filter?.daysSinceOrder
      if (dso != null) setDaysSinceOrder(String(dso))
      if (campaign.audience_filter?.segment) setSegment(campaign.audience_filter.segment)
      if (Array.isArray(campaign.audience_filter?.tags)) setSelectedTags(campaign.audience_filter.tags)
      if (campaign.audience_filter?.userId)
        setSpecificUser({ id: campaign.audience_filter.userId, label: '' })
      if (campaign.scheduled_at) setScheduledAt(zonedWallTime(zone, new Date(campaign.scheduled_at)))
      const savedStep = Number(campaign.wizard_step)
      setStep(Number.isFinite(savedStep) ? Math.min(3, Math.max(1, savedStep)) : 2)
    } catch {
      /* ignore */
    }
    setShowRestoreBanner(false)
  }

  async function loadDraftFromUrl(id: string) {
    try {
      await restoreDraftFromId(id)
    } finally {
      restoringRef.current = false
      setRestoreDone(true)
    }
  }

  function discardDraft() {
    localStorage.removeItem(DRAFT_STORAGE_KEY)
    setShowRestoreBanner(false)
    setDraftId(null)
  }

  // Read-only footer: owner roles may discard another admin's draft (audited server-side).
  async function discardLockedDraft() {
    if (!draftId) return
    const ok = await showConfirm({
      title: t('messaging.new.discard.title'),
      message: t('messaging.new.discard.message', { name: lock.lock?.ownerName ?? t('messaging.new.discard.anotherAdmin') }),
      confirmText: t('messaging.new.discard.confirm'),
      type: 'danger',
    })
    if (!ok) return
    const res = await fetch(`/api/admin/mailer/${draftId}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error || t('messaging.new.discard.failed'))
    localStorage.removeItem(DRAFT_STORAGE_KEY)
    router.push(ap('/admin/marketing/messaging'))
  }

  const loadPreview = useCallback(async () => {
    if (!payloadChannels.email) return setPreviewHtml('')
    setPreviewLoading(true)
    try {
      const res = await fetch('/api/admin/mailer/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template_key: 'library', channels: payloadChannels, subject, coupon_id: couponId || undefined }),
      })
      setPreviewHtml((await res.json()).html || '')
    } finally {
      setPreviewLoading(false)
    }
  }, [payloadChannels, subject, couponId])

  useEffect(() => {
    if (step !== 2) return
    if (previewDebounceRef.current) clearTimeout(previewDebounceRef.current)
    previewDebounceRef.current = setTimeout(loadPreview, 600)
    return () => {
      if (previewDebounceRef.current) clearTimeout(previewDebounceRef.current)
    }
  }, [step, loadPreview, loaded])

  const audienceQuery = useCallback(
    () => JSON.stringify({ audience_type: audienceType, audience_filter: buildAudienceFilter(), push: !!push }),
    [audienceType, buildAudienceFilter, push]
  )
  // Recipients, one page of 10 at a time; count/withPhone come with the first page.
  const audience = usePagedList<Recipient>({
    key: step === 3 ? audienceKey : null,
    fetchPage: async (p, signal) => {
      const body = { ...JSON.parse(audienceKey || '{}'), offset: (p - 1) * EMBEDDED_PAGE_SIZE, limit: EMBEDDED_PAGE_SIZE }
      const data = await fetchJson('/api/admin/mailer/audience-preview', signal, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (p === 1) {
        setAudienceCount(data.count ?? 0)
        setWithPhone(data.withPhone ?? 0)
        setWithEmail(data.withEmail ?? data.count ?? 0)
        if (data.emailRate) setSendRate(data.emailRate)
        setPushReach(data.push ?? null)
        setOptedOut(data.optedOut ?? 0)
      }
      return { rows: data.recipients || [], total: data.listed ?? data.count ?? 0 }
    },
  })
  const audienceRecipients = audience.rows
  const audienceLoading = audience.loading
  // A reopened draft knows its customer's id only; the name comes with the recipients.
  const [first] = audienceType === 'specific_user' ? audienceRecipients : []
  const specificName =
    specificUser?.label || (first ? [first.first_name, first.email].filter(Boolean).join(' · ') : '') || t('messaging.new.audience.selectedCustomer')
  const loadAudience = useCallback(() => setAudienceKey(audienceQuery()), [audienceQuery])

  useEffect(() => {
    if (step !== 3) return
    if (audienceDebounceRef.current) clearTimeout(audienceDebounceRef.current)
    audienceDebounceRef.current = setTimeout(loadAudience, 400)
    return () => {
      if (audienceDebounceRef.current) clearTimeout(audienceDebounceRef.current)
    }
  }, [step, loadAudience])

  // Live customer search for the "specific customer" audience.
  useEffect(() => {
    if (audienceType !== 'specific_user' || customerQuery.trim().length < 2) {
      setCustomerResults([])
      return
    }
    const timer = setTimeout(() => {
      fetch(`/api/admin/customers/search?q=${encodeURIComponent(customerQuery.trim())}`, { credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => setCustomerResults(d?.results || []))
        .catch(() => {})
    }, 300)
    return () => clearTimeout(timer)
  }, [audienceType, customerQuery])

  function toggleChannel(k: Tab) {
    if (k === 'push') return setPush(p => (p ? null : { title: '', body: '', link: '/' }))
    setChannels(p => {
      const n = { ...p }
      if (n[k]) delete n[k]
      else n[k] = { slug: '' }
      return n
    })
  }

  function pickTemplate(k: Channel, slug: string | null) {
    setChannels(p => ({ ...p, [k]: { slug: slug ?? '' } }))
    if (k === 'whatsapp') {
      setWaVars({})
      setWaMedia('')
      setWaLink('')
    }
    if (k === 'email') {
      setSubject('')
      setEmailLayout('')
    }
    setEditing(null)
  }

  // AI writes the email straight into the composer; "Save as template" keeps it in the library if wanted.
  async function generateFromScenario() {
    if (scenarioPrompt.trim().length < 10 || scenarioLoading) return
    setScenarioLoading(true)
    setScenarioError(null)
    try {
      const res = await fetch('/api/admin/ai-generate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: scenarioPrompt, subject, variables: ['firstName', ...(couponId ? ['couponCode', 'discountLabel'] : [])], campaign: true }),
      })
      const data = (await res.json()) as { html?: string; error?: string }
      if (!res.ok || !data.html) return setScenarioError(data.error || t('messaging.new.ai.failed'))
      const h2 = data.html
        .match(/<h2[^>]*>(.*?)<\/h2>/i)?.[1]
        ?.replace(/<[^>]+>/g, '')
        .trim()
      setEmailMode('custom')
      setEmailFormat('richtext')
      setEmailBody(data.html)
      if (!subject && h2) setSubject(h2)
      showToast(t('messaging.new.ai.written'), 'success')
    } catch {
      setScenarioError(t('messaging.new.networkError'))
    } finally {
      setScenarioLoading(false)
    }
  }

  // Keeps an email written here in the library, so it can be reused.
  async function saveAsTemplate() {
    const email = payloadChannels.email
    if (!email || !hasEmailContent(email) || savingTemplate) return
    setSavingTemplate(true)
    try {
      const name = subject || title || 'Message email'
      const res = await fetch('/api/admin/messaging-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `messaging/${Date.now().toString(36)}`,
          channel: 'email',
          name,
          category: 'messaging',
          subject: subject || name,
          ...(preheader ? { preheader } : {}),
          ...(emailFormat === 'blocks'
            ? { body: renderBlocks(emailBlocks), blocks: { blocks: emailBlocks }, blocks_format: 'email-blocks' }
            : { body: emailBody, blocks_format: 'tiptap-html' }),
          ...(emailLayout === 'none' ? { layout: 'none' } : {}),
          publish: true,
        }),
      })
      if (!res.ok) return setError((await res.json().catch(() => ({}))).error || t('messaging.new.templateSaveFailed'))
      showToast(t('messaging.new.templateSaved'), 'success')
    } catch {
      setError(t('messaging.new.networkError'))
    } finally {
      setSavingTemplate(false)
    }
  }

  async function addAttachments(files: FileList | null) {
    if (!files?.length) return
    setUploading(true)
    try {
      let total = attachments.reduce((n, a) => n + a.size, 0)
      const added: EmailAttachment[] = []
      for (const file of Array.from(files)) {
        if (total + file.size > MAX_ATTACHMENT_BYTES) {
          setError(t('messaging.new.attachments.tooBig', { name: file.name }))
          continue
        }
        const form = new FormData()
        form.append('file', file)
        const res = await fetch('/api/admin/mailer/attachments', { method: 'POST', body: form, credentials: 'include' })
        const d = await res.json().catch(() => ({}))
        if (!res.ok) {
          setError(d.error || t('messaging.new.attachments.failed', { name: file.name }))
          continue
        }
        total += d.size
        added.push({ url: d.url, name: file.name, size: d.size, mime: d.mime })
      }
      if (added.length) setAttachments(p => [...p, ...added])
    } finally {
      setUploading(false)
    }
  }

  async function sendTest() {
    if (testSending || !payloadChannels.email) return
    setTestSending(true)
    try {
      const res = await fetch('/api/admin/mailer/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ channels: { email: payloadChannels.email }, subject: subject || title, coupon_id: couponId || undefined }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return setError(d.error || t('messaging.new.testFailed'))
      showToast(t('messaging.new.testSent', { to: String(d.to) }), 'success')
    } finally {
      setTestSending(false)
    }
  }

  const sending = useSendMessage()
  const emailSubject = subject || (customEmail ? '' : loaded.email?.subject) || title || 'Message'
  const timeOver = !!scheduledAt && scheduledAt <= clockNow

  // draftOnly: save and leave without scheduling (Save as Draft before the last step).
  async function handleSubmit(sendNow: boolean, draftOnly = false) {
    setSubmitting(true)
    setError('')
    try {
      const audienceFilter = buildAudienceFilter()
      const fields = {
        title: title || emailSubject,
        template_key: 'library',
        subject: emailSubject,
        template_data: {},
        channels: payloadChannels,
        audience_type: audienceType,
        audience_filter: audienceFilter,
      }
      let id = draftId
      if (id) {
        const r = await fetch(`/api/admin/mailer/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('mailer', id) },
          credentials: 'include',
          body: JSON.stringify({ ...fields, scheduled_at: scheduledAt || null }),
        })
        await assertDraftResponse(r, t('messaging.new.errors.update'))
      } else {
        const createRes = await fetch('/api/admin/mailer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(fields),
        })
        if (!createRes.ok) throw new Error((await createRes.json()).error || t('messaging.new.errors.create'))
        id = (await createRes.json()).id
      }
      if (!draftOnly && (sendNow || scheduledAt)) {
        // Only the draft's holder may send it (423 otherwise).
        const sent = await fetch(`/api/admin/mailer/${id}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('mailer', id) },
          credentials: 'include',
          body: JSON.stringify(sendNow ? { dispatchNow: true } : { dispatchNow: false, scheduled_at: scheduledAt }),
        })
        await assertDraftResponse(sent, t('messaging.new.errors.send'))
      }
      localStorage.removeItem(DRAFT_STORAGE_KEY)
      // Done editing: close the session so Cancel no longer reverts it.
      if (edit.sessionId) await edit.save().catch(() => false)
      router.push(ap('/admin/marketing/messaging'))
    } catch (err) {
      if (isDraftLockedError(err)) lock.markLocked()
      setError(isDraftLockedError(err) ? err.message : String(err))
      setSubmitting(false)
    }
  }

  const waProblem =
    channels.whatsapp?.slug && loaded.whatsapp && loaded.whatsapp.approval_status !== 'approved'
      ? t('messaging.new.waNotApproved')
      : channels.whatsapp && slots.some(n => !waVars[n]?.trim())
        ? t('messaging.new.waFillSlots')
        : null
  const previewVars = { firstName: india ? 'Priya' : 'Alex', ...vars }
  const statusBadge: Record<NonNullable<Recipient['status']>, { label: string; title: string }> = {
    cooldown: { label: t('messaging.new.badge.cooldownLabel'), title: t('messaging.new.badge.cooldownTitle') },
    opted_out: { label: t('messaging.new.badge.optedOutLabel'), title: t('messaging.new.badge.optedOutTitle') },
  }

  return (
    <MobileEditBlock>
      <div className="p-4 sm:p-6">
        <div className="flex flex-wrap items-end gap-3 mb-6">
          <div className="flex-1 min-w-0 space-y-1.5">
            <BackLink href={ap('/admin/marketing/messaging')} label={t('messaging.title')} />
            <h1 className="text-2xl font-bold text-foreground">{t('messaging.newMessage')}</h1>
            <p className="text-sm text-foreground-muted mt-0.5">
              {t('messaging.new.stepOf', { step, name: t(`messaging.new.stepName.${['channels', 'content', 'audience'][step - 1]}`) })}
            </p>
          </div>
        </div>

        <DraftLockBanner lock={lock} scope="mailer:write" className="mb-4" />

        {/* Read-only viewers step through the draft here; the step buttons are disabled for them. */}
        <div className="flex gap-1 mb-6">
          {[1, 2, 3].map(s => (
            <button
              key={s}
              type="button"
              aria-label={t('messaging.new.stepAria', { step: s })}
              disabled={!lock.readOnly}
              onClick={() => setStep(s)}
              className={`h-1.5 flex-1 rounded-full transition-colors ${s <= step ? 'bg-accent-500' : 'bg-border-default'}`}
            />
          ))}
        </div>

        {/* ── Step 1: channels + a library template per channel ── */}
        {step === 1 && (
          <LockedFieldset readOnly={lock.readOnly} className="space-y-4">
            <p className="text-sm text-foreground-secondary">
              {t.rich('messaging.new.intro', {
                link: chunks => (
                  <Link href={ap('/admin/marketing/messaging-templates')} className="text-accent-500 hover:underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
            {CHANNELS.filter(c => shown(c.key)).map(c => {
              const on = isOn(c.key)
              const Icon = c.icon
              return (
                <div
                  key={c.key}
                  className={`rounded-lg border p-4 transition-colors ${on ? 'border-accent-500 bg-accent-50/40 dark:bg-accent-900/10' : 'border-border-default bg-surface-elevated'}`}
                >
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggleChannel(c.key)}
                      className="mt-1 shrink-0 text-accent-500"
                    />
                    <Icon className="w-4 h-4 mt-0.5 shrink-0 text-foreground-muted" />
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-foreground">{t(`messaging.channels.${c.key}`)}</p>
                      <p className="text-xs text-foreground-muted mt-0.5">{t(`messaging.new.channelNote.${c.key}`)}</p>
                    </div>
                  </label>
                  {on && c.key === 'push' && (
                    <p className="mt-2 ps-7 text-[11px] text-foreground-muted">{t('messaging.new.pushNextStep')}</p>
                  )}
                  {on && c.key === 'email' && (
                    <div className="mt-3 ps-7 flex flex-wrap gap-2" role="radiogroup" aria-label={t('messaging.new.emailContentAria')}>
                      {(
                        [
                          ['template', t('messaging.new.useTemplate'), t('messaging.new.useTemplateHint')],
                          ['custom', t('messaging.new.writeHere'), t('messaging.new.writeHereHint')],
                        ] as const
                      ).map(([m, label, hint]) => (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={emailMode === m}
                          onClick={() => setEmailMode(m)}
                          className={`flex-1 min-w-[220px] rounded-lg border px-3 py-2 max-md:min-h-control text-start transition-colors ${emailMode === m ? 'border-accent-500 bg-surface-elevated' : 'border-border-default hover:bg-surface-secondary'}`}
                        >
                          <span className="block text-sm font-medium text-foreground">{label}</span>
                          <span className="block text-[11px] text-foreground-muted">{hint}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {on && c.key !== 'push' && !(c.key === 'email' && customEmail) && (
                    <div className="mt-3 ps-7">
                      <LibraryTemplatePicker
                        channel={c.key}
                        kind="messaging"
                        value={channels[c.key]!.slug || null}
                        onChange={slug => pickTemplate(c.key as Channel, slug)}
                        allowNone={false}
                      />
                    </div>
                  )}
                  {on && c.key === 'email' && customEmail && (
                    <p className="mt-2 ps-7 text-[11px] text-foreground-muted">
                      {t(canUseAi ? 'messaging.new.writeNextStepAi' : 'messaging.new.writeNextStep')}
                    </p>
                  )}
                </div>
              )
            })}

          </LockedFieldset>
        )}

        {/* ── Step 2: fill the templates' variables, edit them, preview ── */}
        {step === 2 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 max-md:gap-4 xl:gap-8 items-start">
            <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
              {canUseAi && channels.email && customEmail && (
                <div className="bg-violet-500/5 border border-violet-500/40 rounded-lg p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-500 shrink-0" />
                    <p className="text-sm font-semibold text-violet-700 dark:text-violet-400">
                      {t('messaging.new.ai.title')}
                    </p>
                  </div>
                  <textarea
                    value={scenarioPrompt}
                    onChange={e => setScenarioPrompt(e.target.value)}
                    rows={2}
                    className={`${inputClass} resize-none`}
                    placeholder={t('messaging.new.ai.placeholder')}
                  />
                  <div className="flex items-center gap-2">
                    <RequireWrite scope="mailer:write">
                      <button
                        type="button"
                        onClick={generateFromScenario}
                        disabled={scenarioLoading || scenarioPrompt.trim().length < 10}
                        className="inline-flex items-center gap-2 px-4 h-control-sm whitespace-nowrap bg-violet-500 hover:bg-violet-600 text-white rounded-lg font-medium text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {scenarioLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {scenarioLoading ? t('messaging.new.ai.writing') : t('messaging.new.ai.write')}
                      </button>
                    </RequireWrite>
                  </div>
                </div>
              )}
              <div>
                <label className={labelClass}>{t('messaging.new.internalTitle')}</label>
                <AIEnrichButton
                  fieldLabel="Internal title"
                  value={title}
                  onChange={setTitle}
                  scope="mailer:write"
                  write
                  context={`A short internal name for this message (channels: ${active.join(', ')}${channels.email?.slug ? `; email template ${channels.email.slug}` : ''}${subject ? `; subject "${subject}"` : ''}).`}
                >
                  <input
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className={inputClass}
                    placeholder={t('messaging.new.internalTitlePlaceholder')}
                  />
                </AIEnrichButton>
              </div>
              {channels.email && (
                <div>
                  <label className={labelClass}>{t('messaging.new.emailSubject')}</label>
                  <AIEnrichButton
                    fieldLabel="Email subject"
                    value={subject}
                    onChange={setSubject}
                    scope="mailer:write"
                    format="subject"
                    write
                    broadcast
                    variables={fields}
                    context={`Subject line for a broadcast email to customers.${loaded.email?.subject ? ` Template's default subject: "${loaded.email.subject}".` : ''}${
                      loaded.email?.body
                        ? ` Email text starts: "${loaded.email.body
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/\s+/g, ' ')
                            .slice(0, 300)}"`
                        : ''
                    }`}
                  >
                    <input
                      value={subject}
                      onChange={e => setSubject(e.target.value)}
                      className={inputClass}
                      placeholder={
                        !customEmail && loaded.email?.subject
                          ? t('messaging.new.templateSubject', { subject: loaded.email.subject })
                          : t('messaging.new.subjectPlaceholder')
                      }
                    />
                  </AIEnrichButton>
                </div>
              )}

              {channels.email && (
                <div>
                  <label className={labelClass}>{t('messaging.new.previewText')}</label>
                  <AIEnrichButton
                    fieldLabel="Email preview text"
                    value={preheader}
                    onChange={setPreheader}
                    scope="mailer:write"
                    format="plain"
                    maxLength={200}
                    write
                    broadcast
                    context={`The short preview text shown after the subject in the inbox list of a marketing email.${subject ? ` Subject: "${subject}".` : ''}`}
                  >
                    <input
                      value={preheader}
                      onChange={e => setPreheader(e.target.value)}
                      maxLength={200}
                      className={`${inputClass} pe-9`}
                      placeholder={t('messaging.new.previewTextPlaceholder')}
                    />
                  </AIEnrichButton>
                </div>
              )}

              {channels.email && customEmail && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className={labelClass + ' !mb-0'}>{t('messaging.channels.email')}</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex h-control items-center gap-1 bg-surface-secondary rounded-lg p-0.5">
                        {(['blocks', 'richtext'] as const).map(f => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => {
                              // Text keeps the blocks' content when switching; blocks start from the text.
                              if (f === 'richtext' && emailFormat === 'blocks' && !emailBody && emailBlocks.length) setEmailBody(renderBlocks(emailBlocks))
                              if (f === 'blocks' && emailFormat === 'richtext' && !emailBlocks.length && emailBody) setEmailBlocks([{ type: 'text', html: emailBody }])
                              setEmailFormat(f)
                            }}
                            className={`px-3 h-full rounded-md text-xs font-semibold transition-colors ${emailFormat === f ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
                          >
                            {f === 'blocks' ? t('messaging.new.blocks') : t('messaging.new.richText')}
                          </button>
                        ))}
                      </div>
                      <RequireWrite scope="templates:write">
                        <button
                          type="button"
                          onClick={saveAsTemplate}
                          disabled={savingTemplate || !hasEmailContent(payloadChannels.email)}
                          className="inline-flex items-center gap-1.5 px-3 h-control-sm whitespace-nowrap rounded-lg border border-border-secondary text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
                        >
                          {savingTemplate ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} {t('messaging.new.saveAsTemplate')}
                        </button>
                      </RequireWrite>
                    </div>
                  </div>
                  {emailFormat === 'blocks' ? (
                    <EmailBlockBuilder
                      blocks={emailBlocks}
                      onChange={setEmailBlocks}
                      extraVariables={MESSAGING_VARIABLES}
                      hideTypes={['product_rows', 'product_card']}
                    />
                  ) : (
                    <div className="relative">
                      <EmailComposer value={emailBody} onChange={setEmailBody} extraVariables={MESSAGING_VARIABLES} minHeight={280} />
                      <AIEnrichButton
                        placement="in-field"
                        anchorClassName="absolute end-3 bottom-3 z-10"
                        fieldLabel="Email body (HTML)"
                        value={emailBody}
                        onChange={setEmailBody}
                        scope="mailer:write"
                        format="html"
                        variables={MESSAGING_VARIABLES.map(v => v.key)}
                        write
                        broadcast
                        context={`A broadcast email to customers.${subject ? ` Subject: "${subject}".` : ''}${couponId ? ' Mention the coupon {couponCode} ({discountLabel}).' : ''}`}
                      />
                    </div>
                  )}
                  <p className="text-[11px] text-foreground-muted">
                    {t(couponId ? 'messaging.new.nameCouponHint' : 'messaging.new.nameHint', {
                      nameToken: '{firstName}',
                      codeToken: '{couponCode}',
                      discountToken: '{discountLabel}',
                    })}
                  </p>
                </div>
              )}

              {channels.email && (
                <div>
                  <AdminSelect
                    label={t('messaging.new.layout.label')}
                    value={emailLayout}
                    onChange={setEmailLayout}
                    options={[
                      ...(!customEmail
                        ? [{ value: '', label: t(loaded.email?.layout === 'none' ? 'messaging.new.layout.templateNone' : 'messaging.new.layout.templateStore') }]
                        : []),
                      ...LAYOUT_CHOICES.map(l => ({
                        value: l.key,
                        label: l.key === 'none'
                          ? t('messaging.new.layout.none')
                          : t('messaging.new.layout.store', { name: t.has(`messaging.new.layoutName.${l.key}`) ? t(`messaging.new.layoutName.${l.key}`) : l.label }),
                      })),
                    ]}
                  />
                  <p className="mt-1 text-[11px] text-foreground-muted">
                    {(() => {
                      const key = emailLayout || (!customEmail && loaded.email?.layout === 'none' ? 'none' : 'classic')
                      return key === 'none'
                        ? t('messaging.new.layout.noneHelp')
                        : t('messaging.new.layout.storeHelp')
                    })()}
                  </p>
                </div>
              )}

              {coupons && coupons.length > 0 && (
                <div>
                  <AdminSelect
                    label={t('messaging.new.coupon.label')}
                    value={couponId}
                    onChange={setCouponId}
                    options={[
                      { value: '', label: t('messaging.new.coupon.none') },
                      ...coupons.map(c => ({
                        value: c.id,
                        label:
                          india || c.discount_type === 'percentage'
                            ? t(c.discount_type === 'percentage' ? 'messaging.new.coupon.percentOff' : 'messaging.new.coupon.amountOff', {
                                code: c.code,
                                value: Number(c.discount_value),
                              })
                            : t('messaging.abroad.amountOff', { code: c.code, amount: formatMoney(Number(c.discount_value)) }),
                      })),
                    ]}
                  />
                  {couponId && (
                    <p className="mt-1 text-[11px] text-foreground-muted">
                      {t(customEmail && emailFormat === 'blocks' ? 'messaging.new.coupon.helpBlocks' : 'messaging.new.coupon.help', {
                        codeToken: '{couponCode}',
                        discountToken: '{discountLabel}',
                      })}
                    </p>
                  )}
                </div>
              )}

              {fields.includes('formUrl') && (
                <AdminSelect
                  label={t('messaging.new.reviewForm.label')}
                  placeholder={reviewForms.length === 0 ? t('messaging.new.reviewForm.none') : t('messaging.new.reviewForm.select')}
                  options={reviewForms.map(f => ({ value: f.id, label: f.title }))}
                  value={vars.formId || ''}
                  onChange={formId => {
                    const f = reviewForms.find(x => x.id === formId)
                    if (!f) return
                    setVars(p => ({
                      ...p,
                      formId: f.id,
                      formTitle: f.title,
                      formUrl: `https://${formsHostForHost(window.location.host)}/${f.slug}`,
                    }))
                  }}
                  disabled={reviewForms.length === 0}
                />
              )}

              {fields
                .filter(f => !(fields.includes('formUrl') && (f === 'formUrl' || f === 'formTitle')))
                .map(f => {
                  // Where the variable sits in each chosen message, so the value reads right in context.
                  const where = [
                    channels.email && usageContext(f, loaded.email?.subject, loaded.email?.body)
                      ? { id: 'email', ch: 'Email', ctx: usageContext(f, loaded.email?.subject, loaded.email?.body)! }
                      : null,
                    channels.sms && usageContext(f, loaded.sms?.body)
                      ? { id: 'sms', ch: 'SMS', ctx: usageContext(f, loaded.sms?.body)! }
                      : null,
                  ].filter(Boolean) as Array<{ id: 'email' | 'sms'; ch: string; ctx: string }>
                  return (
                    <div key={f}>
                      <label className={labelClass}>{humanize(f)}</label>
                      {where.map(w => (
                        <p key={w.ch} className="-mt-1 mb-1.5 text-[11px] text-foreground-muted">
                          {t('messaging.new.whereValue', { channel: t(`messaging.channels.${w.id}`), context: w.ctx })}
                        </p>
                      ))}
                      <VarInput
                        value={vars[f] ?? ''}
                        onChange={v => setVars(p => ({ ...p, [f]: v }))}
                        className={inputClass}
                        rows={/body|details|message/i.test(f) ? 4 : undefined}
                        ai={{
                          label: humanize(f),
                          variables: fields,
                          context: `Value for the {${f}} variable of a broadcast message.${where.length ? ` It appears here: ${where.map(w => `${w.ch}: "${w.ctx}"`).join('; ')}` : ''}`,
                        }}
                      />
                    </div>
                  )
                })}
              {fields.length > 0 && (
                <p className="text-[11px] text-foreground-muted">
                  {t('messaging.new.sharedVars')}
                </p>
              )}

              {channels.whatsapp && waP && (
                <WaParamsForm
                  params={waP}
                  vars={waVars}
                  setVars={setWaVars}
                  mediaUrl={waMedia}
                  setMediaUrl={setWaMedia}
                  linkUrl={waLink}
                  setLinkUrl={setWaLink}
                  inputClass={inputClass}
                />
              )}
              {waProblem && <p className="text-xs text-amber-700 dark:text-amber-400">{waProblem}</p>}

              {push && (
                <PushFields
                  value={push}
                  onChange={setPush}
                  inputClass={inputClass}
                  labelClass={labelClass}
                  context={title || subject || undefined}
                />
              )}
              {pushProblem && <p className="text-xs text-amber-700 dark:text-amber-400">{pushProblem}</p>}

              {channels.email && (
                <div className="space-y-3 rounded-lg border border-border-default p-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label className={labelClass + ' !mb-0'}>{t('messaging.new.attachments.label')}</label>
                      <label className={`inline-flex items-center gap-1.5 px-3 h-control-sm whitespace-nowrap rounded-lg border border-border-secondary text-xs font-medium text-foreground-secondary hover:bg-surface-secondary cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                        {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Paperclip className="w-3 h-3" />} {t('messaging.new.attachments.attach')}
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.csv,.txt,.doc,.docx,.xls,.xlsx,.pptx"
                          onChange={e => {
                            void addAttachments(e.target.files)
                            e.target.value = ''
                          }}
                        />
                      </label>
                    </div>
                    {attachments.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {attachments.map((a, i) => (
                          <li key={a.url} className="flex items-center gap-2 text-xs text-foreground">
                            <Paperclip className="w-3 h-3 shrink-0 text-foreground-muted" />
                            <span className="flex-1 min-w-0 truncate" title={a.name}>{a.name}</span>
                            <span className="shrink-0 text-foreground-muted">{fmtBytes(a.size)}</span>
                            <button type="button" aria-label={t('messaging.new.attachments.remove', { name: a.name })} onClick={() => setAttachments(p => p.filter((_, x) => x !== i))} className="text-foreground-muted hover:text-red-500">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-[11px] text-foreground-muted">{t('messaging.new.attachments.help')}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>{t('messaging.new.replyTo')}</label>
                    <input
                      type="email"
                      value={replyTo}
                      onChange={e => setReplyTo(e.target.value)}
                      className={inputClass}
                      placeholder={t('messaging.new.replyToPlaceholder')}
                    />
                  </div>
                  <RequireWrite scope="mailer:write">
                    <button
                      type="button"
                      onClick={sendTest}
                      disabled={testSending || !hasEmailContent(payloadChannels.email)}
                      className="inline-flex items-center gap-1.5 px-3 h-control-sm whitespace-nowrap rounded-lg border border-border-secondary text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
                    >
                      {testSending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />} {t('messaging.new.sendTest')}
                    </button>
                  </RequireWrite>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {tplActive
                  .filter(k => k !== 'whatsapp' && !(k === 'email' && customEmail))
                  .map(k => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setEditing(editing === k ? null : k)}
                      className={`inline-flex items-center gap-1.5 px-3 h-control-sm rounded-lg border text-xs font-medium transition-colors ${editing === k ? 'border-accent-500 text-accent-600' : 'border-border-secondary text-foreground-secondary hover:bg-surface-secondary'}`}
                    >
                      <Pencil className="w-3 h-3" /> {t(k === 'email' ? 'messaging.new.editEmailTemplate' : 'messaging.new.editSmsTemplate')}
                    </button>
                  ))}
              </div>
              {editing && channels[editing]?.slug && !(editing === 'email' && customEmail) && (
                <LinkedTemplateEditor
                  variableNames={fields}
                  channel={editing}
                  slug={channels[editing]!.slug}
                  onCopied={s => pickTemplate(editing, s)}
                  onMirror={tpl =>
                    setLoaded(p => ({
                      ...p,
                      [editing]: {
                        slug: channels[editing]!.slug,
                        subject: tpl.subject ?? null,
                        body: tpl.body ?? '',
                        approval_status: null,
                      },
                    }))
                  }
                />
              )}

            </LockedFieldset>

            <div className="min-w-0 sticky top-6 admin-sticky-pane max-xl:!max-h-none max-xl:!overflow-visible" style={stickyAboveFooter}>
              <div className="flex flex-wrap gap-1 mb-2">
                {active.map(k => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPreviewTab(k)}
                    className={`px-3 h-control-sm rounded-md text-xs font-medium ${previewTab === k || (!isOn(previewTab) && k === active[0]) ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:bg-surface-secondary'}`}
                  >
                    {t(`messaging.channels.${k}`)}
                  </button>
                ))}
              </div>
              {(isOn(previewTab) ? previewTab : active[0]) === 'email' && (
                <div
                  className="border border-border-default rounded-lg overflow-hidden bg-surface-elevated"
                  style={{ minHeight: '520px' }}
                >
                  {previewLoading ? (
                    <div className="flex items-center justify-center h-[520px] text-foreground-muted text-sm gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> {t('messaging.new.preview.rendering')}
                    </div>
                  ) : previewHtml ? (
                    <iframe
                      srcDoc={previewHtml}
                      className="w-full h-[600px] bg-surface-elevated"
                      title={t('messaging.new.preview.frame')}
                    />
                  ) : (
                    <div className="flex items-center justify-center h-[520px] text-foreground-muted text-sm">
                      {customEmail ? t('messaging.new.preview.writeFirst') : t('messaging.new.preview.pickFirst')}
                    </div>
                  )}
                </div>
              )}
              {(isOn(previewTab) ? previewTab : active[0]) === 'sms' && (
                <PhonePreview channel="sms" body={loaded.sms?.body ?? ''} vars={previewVars} />
              )}
              {(isOn(previewTab) ? previewTab : active[0]) === 'whatsapp' && (
                <WhatsAppPreview
                  value={{ slug: channels.whatsapp?.slug || null, variables: waVars }}
                  vars={previewVars}
                  mediaUrl={waMedia || null}
                />
              )}
              {(isOn(previewTab) ? previewTab : active[0]) === 'push' && push && (
                <PushPreview title={push.title} body={push.body} image={push.image_url} vars={previewVars} />
              )}
            </div>
          </div>
        )}

        {/* ── Step 3: audience + schedule ── */}
        {step === 3 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 max-md:gap-4 xl:gap-8 items-start">
            <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
              <AdminSelect
                label={t('messaging.columns.audience')}
                options={AUDIENCE_VALUES.filter(v => pushOn || !APP_AUDIENCES.has(v) || v === audienceType).map(v => ({
                  value: v,
                  label: t(`messaging.new.audienceOption.${v}`),
                }))}
                value={audienceType}
                onChange={setAudienceType}
              />
              {audienceType === 'order_history' && (
                <div>
                  <label className={labelClass}>{t('messaging.new.audience.orderedWithin')}</label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={daysSinceOrder}
                    onChange={e => setDaysSinceOrder(e.target.value)}
                    className={inputClass}
                    style={{ maxWidth: '140px' }}
                  />
                </div>
              )}
              {audienceType === 'segment' && (
                <AdminSelect
                  label={t('messaging.new.audience.segment')}
                  options={SEGMENT_VALUES.map(v => ({ value: v, label: segmentLabel(v) }))}
                  value={segment}
                  onChange={setSegment}
                />
              )}
              {audienceType === 'tag' && (
                <div>
                  <label className={labelClass}>
                    {selectedTags.length > 0
                      ? t('messaging.new.audience.tagsSelected', { count: selectedTags.length })
                      : t('messaging.new.audience.tags')}
                  </label>
                  {tagDefs.length === 0 ? (
                    <p className="text-xs text-foreground-muted">
                      {t('messaging.new.audience.noTags')}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {tagDefs.map(tag => {
                        const on = selectedTags.includes(tag)
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSelectedTags(p => (on ? p.filter(x => x !== tag) : [...p, tag]))}
                            title={tag}
                            className={`max-w-full truncate px-2.5 h-control-sm rounded-full text-xs font-semibold border transition-colors ${on ? 'bg-accent-500 border-accent-500 text-white' : 'border-border-default text-foreground hover:bg-surface-secondary'}`}
                          >
                            {tag}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <p className="mt-1.5 text-[11px] text-foreground-muted">
                    {t('messaging.new.audience.tagsHint')}
                  </p>
                </div>
              )}
              {audienceType === 'specific_user' && (
                <div>
                  <label className={labelClass}>{t('messaging.new.audience.findCustomer')}</label>
                  {specificUser ? (
                    <div className="flex items-center gap-2">
                      <span className="px-3 h-control min-w-0 inline-flex items-center rounded-lg border border-border-default bg-surface-secondary text-sm">
                        <span className="truncate" title={specificName}>{specificName}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSpecificUser(null)
                          setCustomerQuery('')
                        }}
                        className="shrink-0 text-xs text-accent-500 hover:underline"
                      >
                        {t('messaging.new.audience.change')}
                      </button>
                    </div>
                  ) : (
                    <div ref={customerBox} className="relative">
                      <input
                        value={customerQuery}
                        onChange={e => setCustomerQuery(e.target.value)}
                        placeholder={t('messaging.new.audience.findPlaceholder')}
                        className={inputClass}
                      />
                      <Popover open={customerResults.length > 0} anchor={customerBox} placement="bottom-start" sameWidth className="max-h-56 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
                          {customerResults.map(c => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSpecificUser({ id: c.id, label: `${c.full_name || c.email} · ${c.email}` })
                                setCustomerResults([])
                              }}
                              className="flex w-full flex-col items-start px-3 py-2 max-md:min-h-control text-start hover:bg-surface-secondary"
                            >
                              <span className="max-w-full truncate text-sm text-foreground">{c.full_name || c.email}</span>
                              <span className="max-w-full truncate text-xs text-foreground-muted"><Ltr>{c.email}</Ltr></span>
                            </button>
                          ))}
                      </Popover>
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className={labelClass}>{t('messaging.new.schedule.label')}</label>
                <DateTimePicker
                  value={scheduledAt}
                  onChange={setScheduledAt}
                  min={clockNow}
                  defaultTime="10:00"
                  className="w-full"
                  placeholder={t('messaging.new.schedule.placeholder')}
                />
                {timeOver && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t('messaging.new.schedule.over')}</p>}
              </div>
              <p className="text-xs text-foreground-muted">{t('messaging.new.optOutNote')}</p>
              {isEuropeanStore(storeRegion?.country) && <p className="text-xs text-foreground-muted">{t('messaging.abroad.europeOptIn')}</p>}
              {push && (
                <p className="text-xs text-foreground-muted">
                  {t('messaging.new.pushNote')}
                </p>
              )}
              {channels.email && withEmail > 0 && (
                <p className="text-xs text-foreground-muted">
                  {t(withEmail / sendRate < 60 ? 'messaging.new.rateSeconds' : 'messaging.new.rateMinutes', {
                    rate: sendRate,
                    shown: formatNumber(withEmail),
                    seconds: Math.max(1, Math.ceil(withEmail / sendRate)),
                    minutes: Math.ceil(withEmail / sendRate / 60),
                  })}
                </p>
              )}
              {scheduledAt && !timeOver && (
                <p className="text-xs text-foreground-muted">
                  {/* the picker's value is a wall-clock time: shown as typed */}
                  {t('messaging.new.schedule.sendingAt', {
                    date: formatDate(`${scheduledAt}Z`, locale, { dateStyle: 'medium', timeStyle: 'short' }, 'UTC', storeRegion?.country),
                  })}
                </p>
              )}
            </LockedFieldset>

            <div className="min-w-0 sticky top-6 admin-sticky-pane max-xl:!max-h-none max-xl:!overflow-visible" style={stickyAboveFooter}>
              <div className="flex items-center justify-between gap-3 mb-2">
                <p className="shrink-0 text-xs font-medium text-foreground-muted uppercase tracking-wide">{t('messaging.columns.recipients')}</p>
                {audienceCount !== null && !audienceLoading && (
                  <span className="min-w-0 text-end text-xs font-semibold text-accent-500">
                    {[
                      channels.email && t('messaging.new.reach.email', { shown: formatNumber(withEmail) }),
                      (channels.sms || channels.whatsapp) && t('messaging.new.reach.phone', { shown: formatNumber(withPhone) }),
                      push &&
                        pushReach &&
                        t(pushReach.signedOut ? 'messaging.new.reach.devicesSignedOut' : 'messaging.new.reach.devices', {
                          shown: formatNumber(pushReach.devices),
                          signedOut: formatNumber(pushReach.signedOut),
                        }),
                      optedOut > 0 && t('messaging.new.reach.optedOut', { shown: formatNumber(optedOut) }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
              <div
                className="border border-border-default rounded-lg overflow-hidden bg-surface-elevated"
                style={{ minHeight: '400px' }}
              >
                {audienceLoading && (
                  <div className="divide-y divide-border-default" aria-busy="true">
                    {Array.from({ length: EMBEDDED_PAGE_SIZE }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                        <Sk className="h-7 w-7 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Sk className="h-3.5 w-1/3" />
                          <Sk className="h-3 w-1/2" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!audienceLoading && audienceRecipients.length === 0 && audienceCount !== null && (
                  <div className="flex items-center justify-center h-[400px] text-foreground-muted text-sm">
                    {t('messaging.new.recipients.noMatch')}
                  </div>
                )}
                {!audienceLoading && audienceRecipients.length > 0 && (
                  <div className="divide-y divide-border-default">
                    {audienceRecipients.map((r, i) => (
                      <div key={i} className={`flex items-center gap-3 px-4 py-2.5 ${r.status === 'opted_out' ? 'opacity-60' : ''}`}>
                        <div className="w-7 h-7 rounded-full bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center shrink-0">
                          <span className="text-xs font-semibold text-accent-500">
                            {(r.first_name?.[0] || r.email?.[0] || '?').toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          {r.first_name && (
                            <p className="text-sm font-medium text-foreground truncate" title={r.first_name}>{r.first_name}</p>
                          )}
                          <p className="text-xs text-foreground-muted truncate" title={r.email || r.phone || undefined}>{r.email || r.phone || t('messaging.new.recipients.noContact')}</p>
                        </div>
                        {r.status && (
                          <span
                            title={statusBadge[r.status].title}
                            className={`shrink-0 ${badgeCls('amber')}`}
                          >
                            {statusBadge[r.status].label}
                          </span>
                        )}
                        {(channels.sms || channels.whatsapp) && (
                          <span
                            className={`shrink-0 text-[10px] ${r.phone ? 'text-foreground-muted' : 'text-amber-700 dark:text-amber-400'}`}
                          >
                            {r.phone || t('messaging.new.recipients.noPhone')}
                          </span>
                        )}
                      </div>
                    ))}
                    <Pager className="px-4 pb-3" control={audience.pager} noun={t('messaging.new.recipients.noun')} />
                  </div>
                )}
                {!audienceLoading && !audienceRecipients.length && audience.error && (
                  <p role="alert" className="flex items-center gap-2 p-4 text-sm text-red-600 [overflow-wrap:anywhere] dark:text-red-400">
                    {audience.error}
                    <button type="button" onClick={audience.reload} className="control-xs shrink-0 border border-red-500/40 hover:bg-red-500/10">
                      {t('messaging.new.retry')}
                    </button>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* The composer's only action bar: every step's Back / Save as Draft / Continue / Send. */}
        <FormFooter
          lock={lock}
          autosave={draftId ? (saveState as AutosaveStatus) : undefined}
          banner={showRestoreBanner ? t('messaging.new.footer.unsaved') : undefined}
          restore={
            showRestoreBanner
              ? () => {
                  const id = localStorage.getItem(DRAFT_STORAGE_KEY)
                  if (id) void restoreDraftFromId(id)
                }
              : undefined
          }
          secondary={
            showRestoreBanner ? (
              <button type="button" onClick={discardDraft} className="text-xs font-medium text-foreground-muted hover:text-foreground">
                {t('messaging.new.footer.dismiss')}
              </button>
            ) : undefined
          }
          discard={lock.readOnly ? discardLockedDraft : undefined}
          cancel={
            edit.sessionId
              ? async () => {
                  if (await edit.cancel()) router.push(ap('/admin/marketing/messaging'))
                }
              : undefined
          }
          cancelHref={ap('/admin/marketing/messaging')}
        >
          {step > 1 && (
            <FormButton type="button" variant="secondary" onClick={() => setStep(step - 1)}>
              {tc('actions.back')}
            </FormButton>
          )}
          <RequireWrite scope="mailer:write">
            {step < 3 ? (
              <>
                <FormButton type="button" variant="secondary" onClick={() => handleSubmit(false, true)} disabled={submitting}>
                  {submitting ? t('messaging.new.footer.saving') : t('messaging.new.footer.saveDraft')}
                </FormButton>
                <FormButton type="button" onClick={() => setStep(step + 1)} disabled={step === 1 ? !step1Ready : !ready}>
                  {tc('actions.continue')}
                </FormButton>
              </>
            ) : (
              <>
                <FormButton type="button" variant="secondary" onClick={() => handleSubmit(false)} disabled={submitting || (!!scheduledAt && (!ready || timeOver))}>
                  {submitting ? '…' : scheduledAt ? t('messaging.new.footer.schedule') : t('messaging.new.footer.saveDraft')}
                </FormButton>
                <FormButton
                  type="button"
                  onClick={async () => {
                    if (await sending.ask(title || emailSubject, JSON.parse(audienceQuery()))) await handleSubmit(true)
                  }}
                  disabled={submitting || sending.busy || !!scheduledAt || !ready}
                >
                  {submitting ? t('messaging.new.footer.queuing') : t('messaging.new.footer.sendNow')}
                </FormButton>
              </>
            )}
          </RequireWrite>
        </FormFooter>
      </div>
    </MobileEditBlock>
  )
}
