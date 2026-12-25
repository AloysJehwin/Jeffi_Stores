'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Mail, Tag, Package, X, Wand2, LayoutTemplate } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import Link from 'next/link'
import { useToast } from '@/contexts/ToastContext'
import { ap } from '@/lib/shared/admin-path'
import { productUrl } from '@/lib/social/product-url'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingLines } from '@/components/admin/kit/skeleton'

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

interface RecentOrder {
  id: string
  order_number: string | null
  total_amount: number
  status: string
  payment_status: string
  created_at: string
}

type AttachMode = 'none' | 'coupon' | 'product'

interface CustomerContext {
  customerId: string
  customerName: string
  customerEmail: string
  segments: string[]
  healthScore: number | null
  totalOrders: number
  lifetimeValue: number
  daysSinceLastOrder: number | null
  lastOrderAt: string | null
  recentOrders: RecentOrder[]
}

interface QuickTemplate {
  id: string
  subject: string
  headline: string
  body: string
}

type StoreTemplate = { slug: string; name: string; subject: string; preheader: string; body: string; layout: 'store' | 'none' }

// The layout adds its own headline, so a library template's first <h2> becomes the Headline field.
function splitHeadline(html: string): { headline: string; body: string } {
  const m = html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)
  if (!m) return { headline: '', body: html }
  return { headline: m[1].replace(/<[^>]+>/g, '').trim(), body: html.replace(m[0], '').trim() }
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

type MailFormats = { money: (n: number) => string; day: (iso: string) => string; off: (v: number | string) => string }
const INDIA_MAIL: MailFormats = { money: n => `₹${Math.round(n).toLocaleString('en-IN')}`, day: fmtDate, off: v => `₹${v} off` }

function buildQuickTemplates(ctx: CustomerContext, fmt: MailFormats = INDIA_MAIL): QuickTemplate[] {
  const { segments, healthScore, daysSinceLastOrder, totalOrders, lifetimeValue, customerName, recentOrders } = ctx
  const first = customerName.split(' ')[0] || 'there'
  const templates: QuickTemplate[] = []

  // ── Order-status-aware templates ────────────────────────────────────────────

  const processingOrder = recentOrders.find(o => ['confirmed', 'processing'].includes(o.status))
  if (processingOrder) {
    const ref = processingOrder.order_number
      ? `#${processingOrder.order_number}`
      : `placed on ${fmt.day(processingOrder.created_at)}`
    templates.push({
      id: 'orderProcessing',
      subject: `Your order ${ref} is being prepared`,
      headline: `We're working on your order!`,
      body: `Hi ${first}, your order ${ref} is currently being processed by our team. We're carefully preparing your items and will dispatch them as soon as possible. We'll send you a tracking update once your order is on its way. Thank you for your patience!`,
    })
  }

  const shippedOrder = recentOrders.find(o => ['dispatched', 'shipped', 'out_for_delivery'].includes(o.status))
  if (shippedOrder) {
    const ref = shippedOrder.order_number
      ? `#${shippedOrder.order_number}`
      : `placed on ${fmt.day(shippedOrder.created_at)}`
    const statusLabel = shippedOrder.status === 'out_for_delivery' ? 'out for delivery' : 'on its way'
    templates.push({
      id: 'orderShipped',
      subject: `Great news — your order ${ref} is ${statusLabel}!`,
      headline: `Your order is heading your way`,
      body: `Hi ${first}, exciting news! Your order ${ref} is now ${statusLabel}. You should receive it soon. If you have any questions about your delivery, feel free to reply to this email and we'll help you out right away.`,
    })
  }

  const deliveredOrder = recentOrders.find(o => o.status === 'delivered')
  if (deliveredOrder) {
    const ref = deliveredOrder.order_number
      ? `#${deliveredOrder.order_number}`
      : `placed on ${fmt.day(deliveredOrder.created_at)}`
    templates.push({
      id: 'postDelivery',
      subject: `How's your order ${ref} going?`,
      headline: `How are you enjoying your purchase?`,
      body: `Hi ${first}, we hope your order ${ref} arrived in perfect condition! We'd love to hear how you're getting on with your purchase. If you need any help, have questions, or just want to share feedback — we're always here for you.`,
    })
    templates.push({
      id: 'reviewRequest',
      subject: `${first}, share your experience with us`,
      headline: `How did we do?`,
      body: `Hi ${first}, thank you for your recent order ${ref}! Your feedback helps us improve and helps other customers make better decisions. We'd love it if you could take a moment to share your experience. It means a lot to us!`,
    })
  }

  const pendingPaymentOrder = recentOrders.find(
    o => o.payment_status === 'pending' && !['cancelled', 'refunded'].includes(o.status)
  )
  if (pendingPaymentOrder) {
    const ref = pendingPaymentOrder.order_number
      ? `#${pendingPaymentOrder.order_number}`
      : `placed on ${fmt.day(pendingPaymentOrder.created_at)}`
    templates.push({
      id: 'paymentPending',
      subject: `Action needed — payment pending for order ${ref}`,
      headline: `Your payment is still pending`,
      body: `Hi ${first}, we noticed the payment for your order ${ref} (${fmt.money(Number(pendingPaymentOrder.total_amount))}) is still pending. Please complete your payment at your earliest convenience so we can process and dispatch your order without delay. Reply to this email if you need any help.`,
    })
  }

  const returnOrder = recentOrders.find(o =>
    ['return_requested', 'return_approved', 'return_picked_up'].includes(o.status)
  )
  if (returnOrder) {
    const ref = returnOrder.order_number
      ? `#${returnOrder.order_number}`
      : `placed on ${fmt.day(returnOrder.created_at)}`
    const statusMsg =
      returnOrder.status === 'return_requested'
        ? 'we have received your return request and are reviewing it'
        : returnOrder.status === 'return_approved'
          ? 'your return has been approved and we are arranging a pickup'
          : 'your return has been picked up and is on its way back to us'
    templates.push({
      id: 'returnUpdate',
      subject: `Update on your return for order ${ref}`,
      headline: `Your return is in progress`,
      body: `Hi ${first}, just a quick update — ${statusMsg} for order ${ref}. We're working hard to make this as smooth as possible for you. Your refund or replacement will be processed as soon as we complete our inspection. Thank you for your patience!`,
    })
  }

  const cancelledOrder = recentOrders.find(o => o.status === 'cancelled')
  if (cancelledOrder) {
    const ref = cancelledOrder.order_number
      ? `#${cancelledOrder.order_number}`
      : `placed on ${fmt.day(cancelledOrder.created_at)}`
    templates.push({
      id: 'postCancellation',
      subject: `${first}, we're sorry about order ${ref}`,
      headline: `We're sorry your order was cancelled`,
      body: `Hi ${first}, we understand cancellations can be frustrating and we're sorry if this caused any inconvenience. Your order ${ref} has been cancelled. If there's anything we can do to make this right, or if you'd like to re-order, please don't hesitate to reach out — we're here to help.`,
    })
  }

  const codOrder = recentOrders.find(o => o.payment_status === 'cod')
  if (codOrder) {
    const ref = codOrder.order_number ? `#${codOrder.order_number}` : `placed on ${fmt.day(codOrder.created_at)}`
    templates.push({
      id: 'codReminder',
      subject: `Reminder — please keep ${fmt.money(Number(codOrder.total_amount))} ready for order ${ref}`,
      headline: `Your cash-on-delivery order is on its way`,
      body: `Hi ${first}, your order ${ref} is being dispatched with cash-on-delivery payment. Please keep ${fmt.money(Number(codOrder.total_amount))} ready at the time of delivery. If you have any questions before your delivery arrives, feel free to reply to this email!`,
    })
  }

  // ── Segment-based templates ──────────────────────────────────────────────────

  if (segments.includes('dormant')) {
    templates.push({
      id: 'winBack',
      subject: `${first}, we miss you`,
      headline: `It's been a while, ${first}!`,
      body: `We noticed you haven't shopped with us in a while and we genuinely miss having you around. We'd love to welcome you back — there's a lot that's new since your last visit!`,
    })
  }

  if (segments.includes('at_risk')) {
    templates.push({
      id: 'reEngage',
      subject: `${first}, your exclusive offer is waiting`,
      headline: `Don't let this slip away, ${first}`,
      body: `It's been ${daysSinceLastOrder ?? 'a while'} days since your last order and we don't want to lose you. We've put together something exclusive just for you — check it out before it expires!`,
    })
  }

  if (segments.includes('vip') || segments.includes('loyal')) {
    templates.push({
      id: 'vipReward',
      subject: `A personal thank you, ${first}`,
      headline: `You're one of our most valued customers!`,
      body: `With ${fmt.money(lifetimeValue)} in lifetime purchases, you truly are one of our most valued customers. Your trust means everything to us and we want to say thank you with something special.`,
    })
    templates.push({
      id: 'earlyAccess',
      subject: `${first}, you get early access to our new arrivals`,
      headline: `First look — just for you`,
      body: `As one of our best customers, you get exclusive early access to our latest products before they go live for everyone. We thought you'd appreciate the first pick!`,
    })
  }

  if (segments.includes('lead') || totalOrders === 0) {
    templates.push({
      id: 'firstOrder',
      subject: `${first}, ready to place your first order?`,
      headline: `Your first order offer is here`,
      body: `We're really glad you're with us, ${first}! To help you get started, we've put together a special welcome offer exclusively for new customers. Don't miss it — it won't last forever!`,
    })
    templates.push({
      id: 'welcome',
      subject: `Welcome, ${first}!`,
      headline: `Welcome to the family!`,
      body: `Hi ${first}, welcome! We're your one-stop destination for quality products and service. Whether you're a professional or a DIY enthusiast, we've got exactly what you need. We're excited to have you with us!`,
    })
  }

  if (segments.includes('b2b')) {
    templates.push({
      id: 'b2bOffer',
      subject: `Exclusive business pricing for ${first}`,
      headline: `Special B2B pricing inside`,
      body: `Hi ${first}, as a business customer you have access to our exclusive B2B pricing, bulk order discounts, and dedicated account support. Let us know what you need and we'll put together the best deal for your business.`,
    })
    templates.push({
      id: 'bulkQuote',
      subject: `${first}, let us quote your next bulk order`,
      headline: `Need a bulk order? We've got you covered`,
      body: `Hi ${first}, if you have upcoming bulk requirements, we'd love to put together a custom quote for you. Our B2B team is ready to offer the best pricing and fastest turnaround. Just reply to this email with your requirements and we'll get back to you quickly!`,
    })
  }

  if (segments.includes('repeat')) {
    templates.push({
      id: 'thankYou',
      subject: `Thank you for coming back, ${first}!`,
      headline: `We love having you back`,
      body: `Hi ${first}, thank you for being a repeat customer — it really means a lot to us! We're always working to make your experience better. Here's a little something to say thank you for your continued trust in us.`,
    })
  }

  if (segments.includes('one_time')) {
    templates.push({
      id: 'secondOrder',
      subject: `${first}, your second order deserves a reward`,
      headline: `Ready for round two?`,
      body: `Hi ${first}, we loved having you shop with us! We'd love to make your second order even more rewarding. Here's an exclusive offer just for returning customers — we hope to see you again soon!`,
    })
  }

  if (segments.includes('new')) {
    templates.push({
      id: 'newCustomer',
      subject: `${first}, here's everything you need to get started`,
      headline: `Let's make your first experience great!`,
      body: `Hi ${first}, welcome aboard! As a new customer, we want to make sure your first experience with us is nothing short of excellent. Here's a quick guide on what we offer and a special new-customer discount just for you.`,
    })
  }

  // ── Health-score templates ───────────────────────────────────────────────────

  if (healthScore !== null && healthScore < 30) {
    templates.push({
      id: 'criticalCheckIn',
      subject: `${first}, we really want to hear from you`,
      headline: `Is there anything we can do better?`,
      body: `Hi ${first}, we've noticed you haven't been engaging with us recently and we're concerned we may have let you down somewhere. Your satisfaction matters deeply to us. Please reply to this email and let us know if there's anything we can improve — we'd love the chance to make things right.`,
    })
  } else if (healthScore !== null && healthScore < 50) {
    templates.push({
      id: 'checkIn',
      subject: `${first}, just checking in`,
      headline: `How's everything going?`,
      body: `Hi ${first}, we wanted to reach out personally and check in. We always want to make sure you're getting the best from us. If there's anything on your mind — questions, feedback, or anything else — we're all ears!`,
    })
  }

  // ── Always-available universal templates ────────────────────────────────────

  templates.push({
    id: 'promotion',
    subject: `${first}, a special offer just for you`,
    headline: `Something special just for you`,
    body: `Hi ${first}, we've put together an exclusive offer that we think you'll love. Don't miss out — this is only available for a limited time!`,
  })

  templates.push({
    id: 'newArrivals',
    subject: `${first}, check out our latest arrivals`,
    headline: `New products just landed!`,
    body: `Hi ${first}, we've just added exciting new products to our range! From tools to hardware essentials, there's something for everyone. Come take a first look — we think you'll love what we've got in store.`,
  })

  templates.push({
    id: 'stockAlert',
    subject: `${first}, items are going fast!`,
    headline: `Don't miss out — limited stock`,
    body: `Hi ${first}, some of our most popular items are selling out quickly. If there's something you've had your eye on, now's the time to grab it before it's gone!`,
  })

  templates.push({
    id: 'festivalOffer',
    subject: `${first}, celebrate with exclusive festival deals`,
    headline: `Festival special — just for you!`,
    body: `Hi ${first}, it's the season to celebrate! We've put together some amazing festival deals on our best products. Whether it's for yourself or as a gift, we've got great options at unbeatable prices.`,
  })

  templates.push({
    id: 'followUp',
    subject: `${first}, is there anything we can help with?`,
    headline: `We're here to help`,
    body: `Hi ${first}, we just wanted to reach out and let you know we're always here if you need anything. Whether it's product advice, an order update, or anything else — don't hesitate to reply to this email. We're happy to help!`,
  })

  return templates
}

// i18n-keys: admin.customers.customers.mailer.kind.*
// i18n-keys: admin.customers.customers.mailer.quick.*
const EMAIL_TEMPLATES = ['promotion', 'announcement'] as const

const inputCls =
  'w-full px-3 py-2 max-md:h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'

export default function CustomerMailerPanel({
  customerId,
  customerName,
  customerEmail,
  segments,
  healthScore,
  totalOrders,
  lifetimeValue,
  daysSinceLastOrder,
  lastOrderAt,
  recentOrders,
  displayName,
}: CustomerContext & { displayName?: string }) {
  const t = useTranslations('admin.customers')
  // Mails and the AI brief name amounts and days as the store does: India's exactly as before, abroad in its currency.
  const india = useStoreIsIndia()
  const sf = useStoreFormatters()
  const mailFmt = useMemo<MailFormats>(
    () =>
      india
        ? INDIA_MAIL
        : {
            money: n => sf.money(Math.round(n), { fractionDigits: 0 }),
            day: iso => sf.date(iso, { day: '2-digit', month: 'short', year: 'numeric' }),
            off: v => `${sf.money(Number(v))} off`,
          },
    [india, sf]
  )
  // The name on screen; `customerName` is what goes into the message.
  const shownName = displayName ?? customerName
  const ctx: CustomerContext = {
    customerId,
    customerName,
    customerEmail,
    segments,
    healthScore,
    totalOrders,
    lifetimeValue,
    daysSinceLastOrder,
    lastOrderAt,
    recentOrders,
  }
  const quickTemplates = buildQuickTemplates(ctx, mailFmt)

  const [templateKey, setTemplateKey] = useState<'promotion' | 'announcement'>('promotion')
  const [subject, setSubject] = useState('')
  const [headline, setHeadline] = useState('')
  const [body, setBody] = useState('')
  const [preheader, setPreheader] = useState('')
  // Off: the body goes out exactly as written, without the store's header, headline and footer.
  const [storeLayout, setStoreLayout] = useState(true)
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

  const { showToast, showConfirm } = useToast()
  const [storeTemplates, setStoreTemplates] = useState<StoreTemplate[]>([])

  useEffect(() => {
    fetch('/api/admin/customers/mail-templates', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { templates: [] }))
      .then(d => setStoreTemplates(d.templates ?? []))
      .catch(() => {})
  }, [])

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
    if (!storeLayout) {
      // The send only adds the coupon line to the layout's body, so a raw body carries its own.
      const extra: string[] = []
      if (attachMode === 'product' && selectedProduct) {
        const link = selectedProduct.slug ? productUrl(selectedProduct.slug) : null
        extra.push(
          // i18n-ignore: goes into the mail
          `<p>Check out: <strong>${selectedProduct.name}</strong> — starting at ${mailFmt.money(selectedProduct.base_price)}${link ? `<br><a href="${link}" style="color:#e07b3f;">View Product →</a>` : ''}</p>`
        )
      }
      if (attachMode === 'coupon' && selectedCoupon) {
        const valLabel =
          selectedCoupon.discount_type === 'percentage' ? `${selectedCoupon.discount_value}% off` : mailFmt.off(selectedCoupon.discount_value)
        extra.push(`<p>Use coupon code <strong>${selectedCoupon.code}</strong> for ${valLabel} on your next order.</p>`)
      }
      return { body: [body, ...extra].filter(Boolean).join('\n'), preheader }
    }
    const data: Record<string, string> = { headline, body }
    if (attachMode === 'product' && selectedProduct) {
      const link = selectedProduct.slug ? productUrl(selectedProduct.slug) : null
      data.body = [
        body,
        // i18n-ignore: goes into the mail
        `\nCheck out: <strong>${selectedProduct.name}</strong> — starting at ${mailFmt.money(selectedProduct.base_price)}${link ? `\n<a href="${link}" style="color:#e07b3f;">View Product →</a>` : ''}`,
      ]
        .filter(Boolean)
        .join('\n')
    }
    return data
  }, [headline, body, preheader, storeLayout, attachMode, selectedProduct, selectedCoupon, mailFmt])

  async function loadPreview() {
    setPreviewLoading(true)
    try {
      const res = await fetch('/api/admin/mailer/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template_key: templateKey, template_data: buildTemplateData(), subject, ...(storeLayout ? {} : { layout: 'raw' }) }),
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
    title: `${customerName} — ${subject}`,
    template_key: templateKey,
    subject,
    template_data: buildTemplateData(),
    ...(storeLayout ? {} : { layout: 'raw' }),
    audience_type: 'specific_user',
    audience_filter: {
      userId: customerId,
      ...(attachMode === 'coupon' && selectedCoupon ? { couponId: selectedCoupon.id } : {}),
    },
  })

  // An unsent message: a Messaging draft, finished later in the composer.
  async function handleSaveDraft() {
    if (!subject.trim()) {
      setSendError(t('customers.mailer.needSubject'))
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
      if (!res.ok || !j.id) return showToast(j.error || t('customers.mailer.draftFailed'), 'error')
      setSavedDraftId(j.id)
    } finally {
      setSavingDraft(false)
    }
  }

  function changeStoreLayout(on: boolean) {
    setStoreLayout(on)
    // The layout adds the headline, so it moves between its own field and the body's first <h2>.
    if (on) {
      const split = splitHeadline(body)
      setHeadline(split.headline)
      setBody(split.body)
    } else if (headline.trim()) {
      setBody(`<h2>${headline}</h2>\n${body}`)
      setHeadline('')
    }
  }

  const ready = !!subject.trim() && (storeLayout ? !!headline.trim() : !!body.trim())

  async function handleSend() {
    if (!ready) {
      setSendError(storeLayout ? t('customers.mailer.needSubjectHeadline') : t('customers.mailer.needSubjectMessage'))
      return
    }
    setSendError(null)
    const ok = await showConfirm({
      title: t('customers.mailer.title'),
      message: t('customers.mailer.confirm', { name: shownName, email: customerEmail }),
      confirmText: t('customers.mailer.send'),
      type: 'info',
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
        showToast(t('customers.mailer.createFailed'), 'error')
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
        showToast(t('customers.mailer.sendFailed'), 'error')
      }
    } finally {
      setSending(false)
    }
  }

  const segmentLabel = segments.length > 0 ? segments.map(s => s.replace(/_/g, ' ')).join(', ') : 'customer'

  const storeConfig = useStoreConfig()
  const storeName = storeConfig.identity.name || 'this store'

  const aiContext = [
    `Customer: ${customerName}.`,
    `Segment: ${segmentLabel}.`,
    healthScore !== null ? `Health score: ${healthScore}/100.` : '',
    daysSinceLastOrder !== null
      ? `Days since last order: ${daysSinceLastOrder}.`
      : totalOrders === 0
        ? 'No orders yet.'
        : '',
    `Total orders: ${totalOrders}. Lifetime value: ${mailFmt.money(lifetimeValue)}.`,
    `Email template type: ${templateKey}. Store: ${storeName}.`,
  ]
    .filter(Boolean)
    .join(' ')

  if (savedDraftId) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-3 text-center">
        <div className="w-10 h-10 rounded-full bg-accent-500/10 flex items-center justify-center">
          <Mail className="w-5 h-5 text-accent-500" />
        </div>
        <p className="text-sm font-semibold text-foreground">{t('customers.mailer.draftSaved')}</p>
        <p className="text-xs text-foreground-muted">{t('customers.mailer.notSent')}</p>
        <Link
          href={ap(`/admin/marketing/messaging/new?draftId=${savedDraftId}`)}
          className="mt-1 px-3 h-control-sm whitespace-nowrap inline-flex items-center rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold transition-colors"
        >
          {t('customers.mailer.continue')}
        </Link>
      </div>
    )
  }

  if (sendResult) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-3 text-center">
        <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center">
          <Mail className="w-5 h-5 text-green-600 dark:text-green-400" />
        </div>
        <p className="text-sm font-semibold text-foreground">{t('customers.mailer.sent')}</p>
        <p className="text-xs text-foreground-muted">
          {t('customers.mailer.result', { sent: String(sendResult.sent), failed: String(sendResult.failed) })}
        </p>
        <button
          type="button"
          onClick={() => {
            setSendResult(null)
            setSubject('')
            setHeadline('')
            setBody('')
            setPreheader('')
            setStoreLayout(true)
            setAttachMode('none')
            setSelectedCoupon(null)
            setSelectedProduct(null)
            setTab('compose')
          }}
          className="mt-1 px-3 h-control-sm rounded-lg border border-border-secondary text-xs font-semibold text-foreground-muted hover:text-foreground transition-colors"
        >
          {t('customers.mailer.sendAnother')}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Compose / Preview tabs */}
      <div className="flex items-center gap-1 bg-surface-secondary rounded-lg p-0.5 self-start">
        {(['compose', 'preview'] as const).map(view => (
          <button
            key={view}
            type="button"
            onClick={() => setTab(view)}
            className={`px-3 py-1 max-md:min-h-control rounded-md text-xs font-medium transition-colors ${
              tab === view ? 'bg-surface-elevated shadow text-foreground' : 'text-foreground-muted hover:text-foreground'
            }`}
          >
            {view === 'compose' ? t('customers.mailer.compose') : t('customers.mailer.preview')}
          </button>
        ))}
      </div>

      {tab === 'compose' && (
        <>
          {storeTemplates.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-foreground-muted uppercase tracking-wide flex items-center gap-1.5">
                <LayoutTemplate className="w-3 h-3" /> {t('customers.mailer.yourTemplates')}
              </label>
              <div className="flex gap-2 flex-wrap mt-2">
                {storeTemplates.map(st => (
                  <button
                    key={st.slug}
                    type="button"
                    onClick={() => {
                      setSubject(st.subject)
                      setPreheader(st.preheader)
                      setStoreLayout(st.layout !== 'none')
                      if (st.layout === 'none') {
                        setHeadline('')
                        setBody(st.body)
                        return
                      }
                      const { headline, body } = splitHeadline(st.body)
                      setHeadline(headline)
                      setBody(body)
                    }}
                    title={st.name}
                    className="max-w-full truncate px-3 h-control-sm rounded-lg text-xs font-semibold border border-border-secondary bg-surface text-foreground-muted hover:text-foreground hover:border-accent-500 hover:bg-accent-500/5 transition-colors"
                  >
                    {st.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick templates */}
          <div>
            <label className="text-xs font-semibold text-foreground-muted uppercase tracking-wide flex items-center gap-1.5">
              <Wand2 className="w-3 h-3" /> {t('customers.mailer.quickTemplates')}
            </label>
            <div className="flex gap-2 flex-wrap mt-2">
              {quickTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setSubject(tpl.subject)
                    setHeadline(tpl.headline)
                    setBody(tpl.body)
                    setPreheader('')
                    setStoreLayout(true)
                  }}
                  className="px-3 h-control-sm rounded-lg text-xs font-semibold border border-border-secondary bg-surface text-foreground-muted hover:text-foreground hover:border-accent-500 hover:bg-accent-500/5 transition-colors"
                >
                  {t(`customers.mailer.quick.${tpl.id}`)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-semibold text-foreground-secondary">
              <input
                type="checkbox"
                checked={storeLayout}
                onChange={e => changeStoreLayout(e.target.checked)}
                className="h-4 w-4 accent-accent-500"
              />
              {t('customers.mailer.storeLayout')}
            </label>
            <p className="text-[11px] text-foreground-muted mt-1">
              {storeLayout ? t('customers.mailer.layoutOn') : t('customers.mailer.layoutOff')}
            </p>
          </div>

          {/* Email template type */}
          {storeLayout && (
            <div className="flex flex-wrap gap-2">
              {EMAIL_TEMPLATES.map(kind => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setTemplateKey(kind)}
                  className={`px-3 h-control-sm rounded-lg text-xs font-semibold border transition-colors ${
                    templateKey === kind
                      ? 'bg-accent-500 border-accent-500 text-white'
                      : 'bg-surface border-border-secondary text-foreground-muted hover:text-foreground'
                  }`}
                >
                  {t(`customers.mailer.kind.${kind}`)}
                </button>
              ))}
            </div>
          )}

          {/* Subject */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('customers.mailer.subject')}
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
                placeholder={t('customers.mailer.subjectPlaceholder')}
                className={`${inputCls} pe-16`}
              />
            </AIEnrichButton>
          </div>

          {/* Headline */}
          {storeLayout && (
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('customers.mailer.headline')}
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
                  placeholder={t('customers.mailer.headlinePlaceholder')}
                  className={`${inputCls} pe-16`}
                />
              </AIEnrichButton>
            </div>
          )}

          {!storeLayout && (
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('customers.mailer.previewText')}
              </label>
              <AIEnrichButton
                fieldLabel="Email preview text"
                value={preheader}
                onChange={setPreheader}
                scope="mailer:write"
                format="plain"
                maxLength={200}
                write
                context={`The short preview text shown after the subject in the inbox list of a one-to-one email to a customer.${subject ? ` Subject: "${subject}".` : ''}`}
              >
                <input
                  type="text"
                  value={preheader}
                  maxLength={200}
                  onChange={e => setPreheader(e.target.value)}
                  placeholder={t('customers.mailer.previewTextPlaceholder')}
                  className={`${inputCls} pe-9`}
                />
              </AIEnrichButton>
            </div>
          )}

          {/* Body */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {storeLayout ? t('customers.mailer.message') : t('customers.mailer.messageRequired')}
            </label>
            <div className="relative">
              <EmailComposer value={body} onChange={setBody} placeholder={t('customers.mailer.bodyPlaceholder')} minHeight={180} />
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
              {t.rich('customers.mailer.tokens', {
                token: '{customer_first_name}',
                code: chunks => <code dir="ltr" className="font-mono bg-surface-secondary px-1 rounded">{chunks}</code>,
              })}
            </p>
          </div>

          {/* Attachment */}
          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2">
              {t('customers.mailer.attach')}
            </label>
            <div className="flex gap-2 flex-wrap">
              {[
                { mode: 'none' as AttachMode, icon: <X className="w-3.5 h-3.5" />, label: t('customers.mailer.none') },
                { mode: 'coupon' as AttachMode, icon: <Tag className="w-3.5 h-3.5" />, label: t('customers.mailer.coupon') },
                { mode: 'product' as AttachMode, icon: <Package className="w-3.5 h-3.5" />, label: t('customers.mailer.product') },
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
              placeholder={couponsLoading ? t('customers.mailer.loadingCoupons') : coupons.length ? t('customers.mailer.selectCoupon') : t('customers.mailer.noCoupons')}
              options={coupons.map(c => ({
                value: c.id,
                label:
                  c.discount_type === 'percentage'
                    ? t('customers.mailer.couponPercent', { code: c.code, value: String(c.discount_value) })
                    : india
                      ? t('customers.mailer.couponAmount', { code: c.code, value: String(c.discount_value) })
                      : t('customers.abroad.couponAmount', { code: c.code, amount: sf.money(Number(c.discount_value)) }),
                hint: c.description || undefined,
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
                placeholder={t('customers.mailer.searchProducts')}
                className={inputCls}
              />
              {selectedProduct ? (
                <div className="mt-1.5 flex items-center justify-between px-3 py-2 bg-surface-secondary rounded-lg text-xs">
                  <span className="min-w-0 break-words font-semibold text-foreground">{selectedProduct.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProduct(null)
                      setProductQuery('')
                    }}
                    aria-label={t('composer.products.remove')}
                    className="text-foreground-muted hover:text-foreground ms-2 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="mt-1 border border-border-default rounded-lg overflow-hidden bg-surface-elevated">
                  {productsLoading ? (
                    <div className="px-3 py-2">
                      <LoadingLines lines={3} />
                    </div>
                  ) : products.length === 0 ? (
                    <p className="text-xs text-foreground-muted px-3 py-2">{t('customers.mailer.noProducts')}</p>
                  ) : (
                    products.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProduct(p)}
                        className="w-full text-start px-3 py-2 max-md:min-h-control text-xs hover:bg-surface-secondary transition-colors border-b border-border-default last:border-0"
                      >
                        <span className="font-semibold text-foreground">{p.name}</span>
                        <span className="ms-2 text-foreground-muted">
                          {india ? <>₹{formatNumber(Math.round(p.base_price))}</> : mailFmt.money(p.base_price)}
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
            <div className="flex items-center justify-center py-8">
              <span className="w-5 h-5 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <>
              <div className="px-4 py-2 bg-surface-secondary border-b border-border-default text-xs">
                <span className="text-foreground-muted">{t('customers.mailer.to')}</span>{' '}
                <span className="font-semibold text-foreground break-words">{customerEmail}</span>
              </div>
              <div className="px-4 py-2 bg-surface-secondary border-b border-border-default text-xs">
                <span className="text-foreground-muted">{t('customers.mailer.subjectLabel')}</span>{' '}
                <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{subject || t('customers.mailer.noSubject')}</span>
              </div>
              {/* An iframe, so a template's own styles neither leak into nor borrow from the admin page. */}
              <iframe srcDoc={previewHtml} className="w-full border-0 bg-white" style={{ height: 420 }} sandbox="allow-same-origin" title={t('customers.mailer.previewFrame')} />
            </>
          )}
        </div>
      )}

      {/* Send */}
      <div className="flex flex-col gap-1 pt-1 border-t border-border-default">
        <div className="flex items-center gap-2 flex-wrap">
          <RequireWrite scope="customers:write">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft || sending || !subject.trim()}
              className="px-4 h-control-sm whitespace-nowrap rounded-lg border border-border-secondary bg-surface text-xs font-semibold text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-60"
            >
              {savingDraft ? t('customers.mailer.saving') : t('customers.mailer.saveDraft')}
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={sending || !ready}
              title={t('customers.mailer.sendTo', { name: shownName })}
              className="flex max-w-full items-center gap-1.5 px-4 h-control-sm whitespace-nowrap rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {sending ? (
                <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Mail className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="min-w-0 truncate">{sending ? t('customers.mailer.sending') : t('customers.mailer.sendTo', { name: shownName })}</span>
            </button>
          </RequireWrite>
          <p className="text-[10px] text-foreground-muted">{storeLayout ? t('customers.mailer.headlineNote') : t('customers.mailer.messageNote')}</p>
        </div>
        {sendError && <p className="[overflow-wrap:anywhere] text-xs text-red-500">{sendError}</p>}
      </div>
    </div>
  )
}
