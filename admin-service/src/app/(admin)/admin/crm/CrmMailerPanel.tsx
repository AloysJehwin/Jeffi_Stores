'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Mail, Tag, Package, X, Wand2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { LoadingLines, Sk } from '@/components/admin/kit/skeleton'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import Link from 'next/link'
import { useToast } from '@/contexts/ToastContext'
import { ap } from '@/lib/shared/admin-path'
import { productUrl } from '@/lib/social/product-url'
import { useConfirm } from '@/contexts/ConfirmContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

interface Coupon {
  id: string
  code: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  description: string | null
}

interface Product {
  id: string
  name: string
  base_price: number
  slug: string | null
}

type AttachMode = 'none' | 'coupon' | 'product'

interface Props {
  segmentKey: string
  /** English: it goes into the saved message title and the AI context. */
  segmentLabel: string
  /** The segment as shown on screen. */
  segmentName?: string
  recipientCount: number
  onClose: () => void
}

interface QuickTemplate {
  /** Under crm.mailer.quick; the rest is what the customer is sent. */
  labelKey: string
  subject: string
  headline: string
  body: string
}

const QUICK_TEMPLATES: Record<string, QuickTemplate[]> = {
  at_risk: [
    {
      labelKey: 'winBack',
      subject: "We miss you — here's something special",
      headline: "It's been a while!",
      body: "We noticed you haven't shopped with us recently. We'd love to have you back — here's an exclusive offer just for you.",
    },
    {
      labelKey: 'exclusiveDeal',
      subject: 'An exclusive offer, just for you',
      headline: 'Your exclusive deal is waiting',
      body: "As a valued customer, we've put together a special offer we think you'll love.",
    },
  ],
  dormant: [
    {
      labelKey: 'weMissYou',
      subject: 'We miss you — come back!',
      headline: "It's been too long!",
      body: "We haven't seen you in a while and we miss you. Here's a little something to welcome you back.",
    },
    {
      labelKey: 'comeBack',
      subject: 'Your store is waiting for you',
      headline: "Come back and see what's new",
      body: 'A lot has changed since your last visit. New arrivals, better prices, and an exclusive offer waiting just for you.',
    },
  ],
  vip: [
    {
      labelKey: 'vipExclusive',
      subject: 'An exclusive VIP offer for you',
      headline: "You're one of our best customers",
      body: 'We truly appreciate your loyalty. As a VIP customer, you get first access to our exclusive offers and new arrivals.',
    },
    {
      labelKey: 'thankYou',
      subject: 'Thank you for being amazing',
      headline: 'A special thank you from us',
      body: "Your continued support means everything to us. Here's a small token of our appreciation.",
    },
  ],
  loyal: [
    {
      labelKey: 'loyaltyReward',
      subject: 'Your loyalty reward is here',
      headline: 'Thanks for being a loyal customer!',
      body: "Your consistent support means the world to us. We've put together a special reward just for you.",
    },
    {
      labelKey: 'newArrivals',
      subject: 'New arrivals — first look for loyal customers',
      headline: 'You get first access!',
      body: 'As one of our most loyal customers, you get early access to our latest collection before anyone else.',
    },
  ],
  new: [
    {
      labelKey: 'welcome',
      subject: 'Welcome to {store_name}!',
      headline: 'Welcome to the family!',
      body: "We're thrilled to have you with us. Here's everything you need to know to get started, plus a special first-order offer.",
    },
    {
      labelKey: 'firstOrder',
      subject: 'Your first order discount is waiting',
      headline: 'Special offer for new customers',
      body: "As a new member of our community, we'd like to offer you a special discount on your first purchase.",
    },
  ],
  lead: [
    {
      labelKey: 'firstPurchase',
      subject: 'Ready to make your first purchase?',
      headline: 'Your first order awaits',
      body: "We noticed you haven't placed an order yet. Let us make it easy with a special welcome offer.",
    },
  ],
  b2b: [
    {
      labelKey: 'b2bOffer',
      subject: 'Exclusive B2B pricing for your business',
      headline: 'Special business pricing inside',
      body: 'As a business customer, you have access to our exclusive B2B pricing and bulk order discounts.',
    },
  ],
  repeat: [
    {
      labelKey: 'thankYou',
      subject: 'Thanks for coming back!',
      headline: 'We love having you back',
      body: "Your repeat business means so much to us. Here's a little extra to say thank you.",
    },
  ],
  one_time: [
    {
      labelKey: 'comeBack',
      subject: 'Your next purchase deserves a discount',
      headline: 'Ready for round two?',
      body: "We loved having you shop with us. Here's an exclusive offer to bring you back for more.",
    },
  ],
}

const DEFAULT_TEMPLATES: QuickTemplate[] = [
  {
    labelKey: 'promotion',
    subject: 'A special offer just for you',
    headline: "Don't miss this offer!",
    body: "We have something special lined up just for you. Check it out before it's gone.",
  },
  {
    labelKey: 'announcement',
    subject: 'Important update from {store_name}',
    headline: 'Exciting news!',
    body: 'We have some great news to share with you. Read on to find out more.',
  },
]

const EMAIL_TEMPLATES = ['promotion', 'announcement'] as const

const inputCls =
  'w-full px-3 py-1.5 max-md:h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'

export default function CrmMailerPanel({ segmentKey, segmentLabel, segmentName = segmentLabel, recipientCount, onClose }: Props) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const [templateKey, setTemplateKey] = useState<'promotion' | 'announcement'>('promotion')
  const [subject, setSubject] = useState('')
  const [headline, setHeadline] = useState('')
  const [body, setBody] = useState('')
  const [attachMode, setAttachMode] = useState<AttachMode>('none')

  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [couponsLoading, setCouponsLoading] = useState(false)
  const [selectedCoupon, setSelectedCoupon] = useState<Coupon | null>(null)

  const [productQuery, setProductQuery] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [productsLoading, setProductsLoading] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const productDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [tab, setTab] = useState<'compose' | 'preview'>('compose')
  const [previewHtml, setPreviewHtml] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendResult, setSendResult] = useState<{ sent: number; failed: number } | null>(null)
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null)
  const [savingDraft, setSavingDraft] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const { showToast } = useToast()
  const confirm = useConfirm()
  const storeConfig = useStoreConfig()
  const storeName = storeConfig.identity.name || 'this store'

  const quickTemplates = QUICK_TEMPLATES[segmentKey] || DEFAULT_TEMPLATES

  function applyQuickTemplate(tpl: QuickTemplate) {
    setSubject(tpl.subject)
    setHeadline(tpl.headline)
    setBody(tpl.body)
  }

  useEffect(() => {
    if (attachMode !== 'coupon') return
    setCouponsLoading(true)
    fetch('/api/admin/coupons?is_active=true&page=1', { credentials: 'include' })
      .then(r => r.json())
      .then(d => setCoupons(d.coupons || []))
      .catch(() => {})
      .finally(() => setCouponsLoading(false))
  }, [attachMode])

  useEffect(() => {
    if (attachMode !== 'product') return
    if (productDebounce.current) clearTimeout(productDebounce.current)
    productDebounce.current = setTimeout(
      async () => {
        setProductsLoading(true)
        try {
          const qs = productQuery.trim() ? `?q=${encodeURIComponent(productQuery)}&limit=6` : `?featured=true&limit=6`
          const res = await fetch(`/api/admin/quotations/products${qs}`, { credentials: 'include' })
          const d = await res.json()
          const rows: Array<{ product_id: string; name: string; base_price: number; slug: string | null }> =
            Array.isArray(d.products) ? d.products : []
          const seen = new Set<string>()
          const deduped: Product[] = []
          for (const row of rows) {
            if (!seen.has(row.product_id)) {
              seen.add(row.product_id)
              deduped.push({
                id: row.product_id,
                name: row.name,
                base_price: row.base_price || 0,
                slug: row.slug || null,
              })
            }
          }
          setProducts(deduped.slice(0, 6))
        } catch {
          setProducts([])
        } finally {
          setProductsLoading(false)
        }
      },
      productQuery.trim() ? 300 : 0
    )
  }, [productQuery, attachMode])

  const buildTemplateData = useCallback((): Record<string, string> => {
    const data: Record<string, string> = { headline, body }
    if (attachMode === 'product' && selectedProduct) {
      const link = selectedProduct.slug ? productUrl(selectedProduct.slug) : null
      data.body = [
        body,
        // i18n-ignore sent to the customer
        `\nCheck out: <strong>${selectedProduct.name}</strong> — starting at ${india ? `₹${Math.round(selectedProduct.base_price).toLocaleString('en-IN')}` : sf.money(Math.round(selectedProduct.base_price), { fractionDigits: 0 })}${link ? `\n<a href="${link}" style="color:#e07b3f;">View Product →</a>` : ''}`,
      ]
        .filter(Boolean)
        .join('\n')
    }
    return data
  }, [headline, body, attachMode, selectedProduct, india, sf])

  async function loadPreview() {
    setPreviewLoading(true)
    try {
      const res = await fetch('/api/admin/mailer/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template_key: templateKey, template_data: buildTemplateData(), subject }),
      })
      const d = await res.json()
      setPreviewHtml(d.html || '')
    } finally {
      setPreviewLoading(false)
    }
  }

  useEffect(() => {
    if (tab === 'preview') loadPreview()
  }, [tab])

  const messageBody = () => ({
    title: `${segmentLabel} — ${subject}`,
    template_key: templateKey,
    subject,
    template_data: buildTemplateData(),
    audience_type: 'segment',
    audience_filter: {
      segment: segmentKey,
      ...(attachMode === 'coupon' && selectedCoupon ? { couponId: selectedCoupon.id } : {}),
    },
  })

  // An unsent message: a Messaging draft, finished later in the composer.
  async function handleSaveDraft() {
    if (!subject.trim()) {
      setSendError(t('crm.mailer.needSubject'))
      return
    }
    setSendError(null)
    setSavingDraft(true)
    try {
      const res = await fetch('/api/admin/mailer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(messageBody()),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.id) return showToast(j.error || t('crm.mailer.draftFailed'), 'error')
      setSavedDraftId(j.id)
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleSend() {
    if (!subject.trim() || !headline.trim()) {
      setSendError(t('crm.mailer.required'))
      return
    }
    setSendError(null)
    const ok = await confirm({
      title: t('crm.common.sendMessage'),
      message: t('crm.mailer.confirmMessage', { n: recipientCount, segment: segmentName }),
      confirmLabel: t('crm.mailer.send'),
    })
    if (!ok) return
    setSending(true)
    try {
      const createRes = await fetch('/api/admin/mailer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(messageBody()),
      })
      if (!createRes.ok) {
        showToast(t('crm.mailer.createFailed'), 'error')
        return
      }
      const { id } = await createRes.json()
      const sendRes = await fetch(`/api/admin/mailer/${id}/send`, {
        method: 'POST',
        credentials: 'include',
      })
      if (sendRes.ok) {
        const result = await sendRes.json()
        setSendResult(result)
      } else {
        showToast(t('crm.mailer.sendFailed'), 'error')
      }
    } finally {
      setSending(false)
    }
  }

  const aiContext = `Segment: ${segmentLabel}. Email template type: ${templateKey}. Store: ${storeName}.`

  if (savedDraftId) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-3 text-center">
        <div className="w-10 h-10 rounded-full bg-accent-500/10 flex items-center justify-center">
          <Mail className="w-5 h-5 text-accent-500" />
        </div>
        <p className="text-sm font-semibold text-foreground">{t('crm.mailer.draftSaved')}</p>
        <p className="text-xs text-foreground-muted">{t('crm.mailer.draftSavedHelp')}</p>
        <Link
          href={ap(`/admin/marketing/messaging/new?draftId=${savedDraftId}`)}
          className="mt-1 px-3 h-control-sm whitespace-nowrap inline-flex items-center rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold transition-colors"
        >
          {t('crm.mailer.continueInMessaging')}
        </Link>
      </div>
    )
  }

  if (sendResult) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
        <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center">
          <Mail className="w-6 h-6 text-green-600 dark:text-green-400" />
        </div>
        <p className="text-sm font-semibold text-foreground">{t('crm.mailer.sent')}</p>
        <p className="text-xs text-foreground-muted">
          {t('crm.mailer.sentSummary', { sent: sendResult.sent, failed: sendResult.failed })}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-2 px-4 h-control whitespace-nowrap rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
        >
          {t('crm.mailer.close')}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Compose / Preview tabs */}
      <div className="flex items-center gap-1 bg-surface-secondary rounded-lg p-0.5 self-start">
        {(['compose', 'preview'] as const).map(id => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1 max-md:min-h-control rounded-md text-xs font-medium transition-colors ${
              tab === id ? 'bg-surface-elevated shadow text-foreground' : 'text-foreground-muted hover:text-foreground'
            }`}
          >
            {t(id === 'compose' ? 'crm.mailer.compose' : 'crm.mailer.preview')}
          </button>
        ))}
      </div>

      {tab === 'compose' && (
        <>
          {/* Quick templates */}
          <div>
            <label className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <Wand2 className="w-3 h-3" /> {t('crm.mailer.quickTemplates')}
            </label>
            <div className="flex gap-2 flex-wrap">
              {quickTemplates.map(tpl => (
                <button
                  key={tpl.labelKey}
                  type="button"
                  onClick={() => applyQuickTemplate(tpl)}
                  className="px-3 h-control-sm rounded-lg text-xs font-semibold border border-border-secondary bg-surface text-foreground-muted hover:text-foreground hover:border-accent-500 hover:bg-accent-500/5 transition-colors"
                >
                  {/* i18n-keys: admin.customers.crm.mailer.quick.* */}
                  {t(`crm.mailer.quick.${tpl.labelKey}`)}
                </button>
              ))}
            </div>
          </div>

          {/* Email template type */}
          <div className="flex gap-2 flex-wrap">
            {EMAIL_TEMPLATES.map(value => (
              <button
                key={value}
                type="button"
                onClick={() => setTemplateKey(value)}
                className={`px-3 h-control-sm rounded-lg text-xs font-semibold border transition-colors ${
                  templateKey === value
                    ? 'bg-accent-500 border-accent-500 text-white'
                    : 'bg-surface border-border-secondary text-foreground-muted hover:text-foreground'
                }`}
              >
                {t(`crm.mailer.quick.${value}`)}
              </button>
            ))}
          </div>

          {/* Subject */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('crm.mailer.subject')}
            </label>
            <AIEnrichButton
              fieldLabel="Email Subject"
              value={subject}
              onChange={setSubject}
              scope="mailer:write"
              context={aiContext}
            >
              <input
                type="text"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder={t('crm.mailer.subjectPlaceholder', { segment: segmentName })}
                className={`${inputCls} pe-16`}
              />
            </AIEnrichButton>
          </div>

          {/* Headline */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('crm.mailer.headline')}
            </label>
            <AIEnrichButton
              fieldLabel="Email Headline"
              value={headline}
              onChange={setHeadline}
              scope="mailer:write"
              context={aiContext}
            >
              <input
                type="text"
                value={headline}
                onChange={e => setHeadline(e.target.value)}
                placeholder={t('crm.mailer.headlinePlaceholder')}
                className={`${inputCls} pe-16`}
              />
            </AIEnrichButton>
          </div>

          {/* Body */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('crm.mailer.message')}
            </label>
            <div className="relative">
              <EmailComposer value={body} onChange={setBody} placeholder={t('crm.mailer.bodyPlaceholder')} minHeight={180} />
              <AIEnrichButton
                placement="in-field"
                anchorClassName="absolute end-3 bottom-3 z-10"
                fieldLabel="Email message (HTML)"
                value={body}
                onChange={setBody}
                scope="mailer:write"
                format="html"
                write
                broadcast
                context={`${aiContext} Headline: "${headline}". Subject: "${subject}".`}
              />
            </div>
            <p className="text-[11px] text-foreground-muted mt-1.5">
              {t.rich('crm.mailer.tokensHelp', {
                token: '{customer_first_name}',
                code: chunks => <code dir="ltr" className="font-mono bg-surface-secondary px-1 rounded">{chunks}</code>,
              })}
            </p>
          </div>

          {/* Attachment mode */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2">
              {t('crm.mailer.attach')}
            </label>
            <div className="flex gap-2 flex-wrap">
              {[
                { mode: 'none' as AttachMode, icon: <X className="w-3.5 h-3.5" />, label: t('crm.mailer.none') },
                { mode: 'coupon' as AttachMode, icon: <Tag className="w-3.5 h-3.5" />, label: t('crm.mailer.coupon') },
                { mode: 'product' as AttachMode, icon: <Package className="w-3.5 h-3.5" />, label: t('crm.mailer.product') },
              ].map(({ mode, icon, label }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setAttachMode(mode)
                    setSelectedCoupon(null)
                    setSelectedProduct(null)
                    setProductQuery('')
                  }}
                  className={`flex items-center gap-1.5 px-3 h-control-sm rounded-lg text-xs font-semibold border transition-colors ${
                    attachMode === mode
                      ? 'bg-accent-500 border-accent-500 text-white'
                      : 'bg-surface border-border-secondary text-foreground-muted hover:text-foreground'
                  }`}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Coupon picker */}
          {attachMode === 'coupon' && (
            <AdminSelect
              value={selectedCoupon?.id ?? ''}
              onChange={v => setSelectedCoupon(coupons.find(c => c.id === v) ?? null)}
              disabled={couponsLoading || coupons.length === 0}
              placeholder={t(couponsLoading ? 'crm.mailer.loadingCoupons' : coupons.length === 0 ? 'crm.mailer.noCoupons' : 'crm.mailer.selectCoupon')}
              options={coupons.map(c => ({
                value: c.id,
                label: `${t('crm.mailer.couponOption', { code: c.code, discount: c.discount_type === 'percentage' ? `${c.discount_value}%` : india ? `₹${c.discount_value}` : sf.money(Number(c.discount_value)) })}${c.description ? ` · ${c.description}` : ''}`,
              }))}
            />
          )}

          {/* Product picker */}
          {attachMode === 'product' && (
            <div>
              <input
                type="text"
                value={productQuery}
                onChange={e => {
                  setSelectedProduct(null)
                  setProductQuery(e.target.value)
                }}
                placeholder={t('crm.mailer.searchProducts')}
                className={inputCls}
              />
              {selectedProduct ? (
                <div className="mt-1.5 flex items-center justify-between px-3 py-2 bg-surface-secondary rounded-lg text-xs">
                  <span className="min-w-0 font-semibold text-foreground [overflow-wrap:anywhere]">{selectedProduct.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProduct(null)
                      setProductQuery('')
                    }}
                    aria-label={t('composer.products.remove')}
                    className="shrink-0 text-foreground-muted hover:text-foreground ms-2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="mt-1 border border-border-default rounded-lg overflow-hidden bg-surface-elevated">
                  {productsLoading ? (
                    <p className="text-xs text-foreground-muted px-3 py-2">{t('crm.mailer.loading')}</p>
                  ) : products.length === 0 ? (
                    <p className="text-xs text-foreground-muted px-3 py-2">{t('crm.mailer.noProducts')}</p>
                  ) : (
                    products.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProduct(p)}
                        className="w-full text-start px-3 py-2 max-md:min-h-control text-xs [overflow-wrap:anywhere] hover:bg-surface-secondary transition-colors border-b border-border-default last:border-0"
                      >
                        <span className="font-semibold text-foreground">{p.name}</span>
                        <span className="ms-2 text-foreground-muted">
                          {india ? <>₹{formatNumber(Math.round(p.base_price))}</> : sf.money(Math.round(p.base_price), { fractionDigits: 0 })}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'preview' && (
        <div className="border border-border-default rounded-lg overflow-hidden">
          {previewLoading ? (
            <div className="space-y-4 p-4">
              <Sk className="h-4 w-1/2" />
              <LoadingLines lines={6} />
            </div>
          ) : (
            <>
              <div className="px-4 py-2 bg-surface-secondary border-b border-border-default text-xs [overflow-wrap:anywhere]">
                <span className="text-foreground-muted">{t('crm.mailer.subjectPrefix')}</span>{' '}
                <span className="font-semibold text-foreground">{subject || t('crm.mailer.noSubject')}</span>
              </div>
              <div
                className="p-4 bg-white text-zinc-900 text-xs max-h-64 overflow-y-auto"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </>
          )}
        </div>
      )}

      {/* Send */}
      <RequireWrite scope="crm:write">
        <div className="flex flex-col gap-1 pt-1 border-t border-border-default">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft || sending || !subject.trim()}
              className="px-4 h-control-sm whitespace-nowrap rounded-lg border border-border-secondary bg-surface text-xs font-semibold text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-60"
            >
              {t(savingDraft ? 'crm.mailer.saving' : 'crm.mailer.saveDraft')}
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={sending || !subject.trim() || !headline.trim()}
              title={sending ? undefined : t('crm.mailer.sendTo', { n: recipientCount, segment: segmentName })}
              className="flex max-w-full min-w-0 items-center gap-1.5 px-4 h-control-sm whitespace-nowrap rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {sending ? (
                <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Mail className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="min-w-0 truncate">{sending ? t('crm.mailer.sending') : t('crm.mailer.sendTo', { n: recipientCount, segment: segmentName })}</span>
            </button>
            <p className="text-[10px] text-foreground-muted">{t('crm.mailer.requiredHint')}</p>
          </div>
          {sendError && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{sendError}</p>}
        </div>
      </RequireWrite>
    </div>
  )
}
