'use client'

import { use, useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useUnitWord } from '@/components/shared/UnitLabel'
import type { Formatters } from '@jeffi/i18n'
import { bp } from '@/lib/shared/business-path'
import { applyDiscount } from '@/lib/catalog/pricing'
import { BusinessAccountNavBar } from '@/components/business/AccountSidebar'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import { documentHostForHost, type DocumentApp } from '@/lib/tenancy/forms-host'
import { fmtQty } from '@/lib/shared/number-display'
import { QuoteDetailSkeleton } from '../QuotesSkeletons'
import TranslatableText from '@/components/shared/TranslatableText'
import { OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams, prependOlder } from '@/lib/shared/chat-history'
import { FileText } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreCurrency } from '@/components/business/store-money'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Ltr from '@/components/ui/Ltr'

// Quote/invoice pages live on this store's own document host (quotation-{slug}. on a tenant).
// Only rendered after the client has loaded the data, so reading the host here is hydration-safe.
function documentLink(app: DocumentApp, token: string): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : ''
  return `https://${documentHostForHost(app, host)}/${encodeURIComponent(token)}`
}

interface RFQItem {
  id: string
  description: string
  quantity: number
  unit: string
  requested_price: number | null
  notes: string | null
  product_id: string | null
  variant_id: string | null
  product_slug: string | null
  category_id: string | null
  catalog_price: number | null
  catalog_mrp: number | null
  variant_price: number | null
  variant_mrp: number | null
  variant_sku: string | null
  unit_factor: number
  image_url: string | null
  quoted_rate: number | null
  quoted_discount_pct: number | null
  quoted_gst_rate: number | null
  quoted_amount?: number | null
  quoted_quantity?: number | null
}

interface RFQItemEdit {
  id: string
  quantity: number | ''
  requested_price: string
  notes: string
}

interface RFQ {
  id: string
  rfq_number: string
  status: string
  notes: string | null
  admin_note: string | null
  created_at: string
  converted_quotation_id: string | null
  quotation_view_token: string | null
  quote_number: string | null
  converted_order_id: string | null
}

interface LinkedOrder {
  id: string
  order_number: string
  payment_status: string
  payment_mode: string | null
  razorpay_qr_image_url: string | null
  total_amount: number
  invoice_number: string | null
  status: string
  view_token: string | null
}

interface RFQMessage {
  id: string
  sender: 'customer' | 'admin'
  message: string
  counter_items: { rfq_item_id: string; offered_price: number }[] | null
  created_at: string
}

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-400/20 text-yellow-600 dark:text-yellow-300',
  reviewed: 'bg-blue-400/20 text-blue-600 dark:text-blue-300',
  negotiating: 'bg-purple-400/20 text-purple-600 dark:text-purple-300',
  offer_accepted: 'bg-teal-400/20 text-teal-600 dark:text-teal-300',
  converted: 'bg-green-400/20 text-green-600 dark:text-green-300',
  rejected: 'bg-red-400/20 text-red-600 dark:text-red-300',
}

const KNOWN_STATUSES = ['pending', 'reviewed', 'negotiating', 'offer_accepted', 'converted', 'rejected']

const EDITABLE_STATUSES = ['pending', 'reviewed', 'negotiating']

// `date`: the store's formatter.
function fmtTime(iso: string, date: Formatters['date']) {
  return date(iso, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}


export default function BusinessRFQDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const t = useTranslations('business')
  const tc = useTranslations('common')
  const unitWord = useUnitWord()
  const { money, date: fmtDate } = useStoreFormatters()
  const { symbol, read, typed } = useStoreCurrency()
  const isIndia = useStoreIsIndia()
  const fmt = (n: number | string | null | undefined): string => money(Number(n))
  // i18n-keys: business.quote.status.*
  const statusText = (s: string) => (KNOWN_STATUSES.includes(s) ? t(`quote.status.${s}`) : s)
  const [rfq, setRfq] = useState<RFQ | null>(null)
  const [items, setItems] = useState<RFQItem[]>([])
  const [linkedOrder, setLinkedOrder] = useState<LinkedOrder | null>(null)
  const [messages, setMessages] = useState<RFQMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [discountMap, setDiscountMap] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)

  // Edit state
  const [editing, setEditing] = useState(false)
  const [editItems, setEditItems] = useState<RFQItemEdit[]>([])
  const [editNotes, setEditNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)

  // Message state
  const [msgText, setMsgText] = useState('')
  const [sendingMsg, setSendingMsg] = useState(false)
  const [msgError, setMsgError] = useState('')
  const [respondingAction, setRespondingAction] = useState<'accept' | 'decline' | null>(null)
  const [counterReplyText, setCounterReplyText] = useState('')
  const [showCounterInput, setShowCounterInput] = useState(false)
  const [counterPrices, setCounterPrices] = useState<Record<string, string>>({})
  const [resubmitting, setResubmitting] = useState(false)
  const [resubmitNotes, setResubmitNotes] = useState('')
  const [resubmitError, setResubmitError] = useState('')
  const threadRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const load = () => {
    setLoading(true)
    fetch(`/api/business/rfqs/${id}`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        setRfq(d.rfq || null)
        setItems(d.items || [])
        setLinkedOrder(d.order || null)
        setDiscountMap(d.discountMap || {})
        setLoading(false)
      })
      .catch(() => setLoading(false))

    // The newest page; a reload that overlaps what is held keeps the older pages above it.
    const held = messages
    fetch(`/api/business/rfqs/${id}/messages?${historyParams(null)}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { messages: [] }))
      .then(m => {
        const page: RFQMessage[] = m.messages || []
        const last = held[held.length - 1]
        if (last && page.some(x => x.id === last.id)) setMessages(prependOlder(page, held, x => x.id))
        else {
          setMessages(page)
          setHasMore(!!m.hasMore)
        }
      })
      .catch(() => {
        /* messages table may not exist yet */
      })
  }

  useEffect(() => {
    load()
  }, [id])

  const loadOlder = useCallback(async () => {
    const first = messages[0]
    if (!first) return false
    const r = await fetch(`/api/business/rfqs/${id}/messages?${historyParams(first.id)}`, { credentials: 'include' })
    if (!r.ok) throw new Error(String(r.status))
    const d = await r.json()
    setMessages(prev => prependOlder(prev, d.messages || [], x => x.id))
    setHasMore(!!d.hasMore)
    return (d.messages || []).length > 0
  }, [id, messages])
  const history = useOlderHistory({ scrollRef: threadRef, firstKey: messages[0]?.id ?? null, hasMore, loadOlder, enabled: !loading })

  // Stay on the newest message when one arrives (not when older ones are prepended).
  const lastMessageId = messages[messages.length - 1]?.id
  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight
    }
  }, [lastMessageId])

  // What to answer for a price field that holds something other than an amount; null when all can be read.
  const badPrice = (prices: [itemId: string, text: string][]): string | null => {
    const bad = prices.find(([, text]) => text.trim() && read(text) === null)
    const item = bad && items.find(i => i.id === bad[0])
    return bad ? t('quoteButton.badPrice', { item: item?.description || t('quote.thread.itemFallback'), example: typed(1499.95) }) : null
  }

  const startEdit = () => {
    setEditItems(
      items.map(item => ({
        id: item.id,
        quantity: item.quantity,
        requested_price: item.requested_price == null ? '' : typed(Number(item.requested_price)),
        notes: item.notes || '',
      }))
    )
    setEditNotes(rfq?.notes || '')
    setSaveError('')
    setSaved(false)
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setSaveError('')
  }

  const handleSave = async () => {
    const bad = badPrice(editItems.map(i => [i.id, i.requested_price]))
    if (bad) return setSaveError(bad)
    setSaving(true)
    setSaveError('')
    try {
      const res = await fetch(`/api/business/rfqs/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: editNotes || null,
          items: editItems.map(item => ({
            id: item.id,
            quantity: item.quantity === '' ? null : Number(item.quantity),
            requested_price: read(item.requested_price),
            notes: item.notes || null,
          })),
        }),
      })
      if (!res.ok) {
        const d = await res.json()
        setSaveError(d.error || t('quote.errors.save'))
        return
      }
      setSaved(true)
      setEditing(false)
      load()
    } catch {
      setSaveError(t('quote.errors.networkRetry'))
    } finally {
      setSaving(false)
    }
  }

  const handleSendMessage = async () => {
    if (!msgText.trim()) return
    setSendingMsg(true)
    setMsgError('')
    try {
      const res = await fetch(`/api/business/rfqs/${id}/messages`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msgText.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMsgError(data.error || t('quote.errors.send'))
        return
      }
      setMessages(prev => [...prev, data.message])
      setMsgText('')
      if (rfq && ['pending', 'reviewed'].includes(rfq.status)) {
        setRfq(r => (r ? { ...r, status: 'negotiating' } : r))
      }
    } catch {
      setMsgError(t('quote.errors.network'))
    } finally {
      setSendingMsg(false)
    }
  }

  const handleRespond = async (action: 'accept' | 'decline') => {
    const bad = action === 'decline' ? badPrice(Object.entries(counterPrices)) : null
    if (bad) return setMsgError(bad)
    setRespondingAction(action)
    setMsgError('')
    try {
      const message = action === 'decline' ? counterReplyText.trim() || undefined : undefined
      const counter_items =
        action === 'decline'
          ? Object.entries(counterPrices)
              .flatMap(([rfq_item_id, text]) => {
                const offered_price = read(text)
                return offered_price === null ? [] : [{ rfq_item_id, offered_price }]
              })
          : undefined
      const payload: { action: string; message?: string; counter_items?: typeof counter_items } = { action, message }
      if (counter_items && counter_items.length > 0) payload.counter_items = counter_items
      const res = await fetch(`/api/business/rfqs/${id}/respond`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        setMsgError(data.error || t('quote.errors.respond'))
        return
      }
      setShowCounterInput(false)
      setCounterReplyText('')
      setCounterPrices({})
      load()
    } catch {
      setMsgError(t('quote.errors.network'))
    } finally {
      setRespondingAction(null)
    }
  }

  const handleResubmit = async () => {
    setResubmitError('')
    setResubmitting(true)
    try {
      const res = await fetch(`/api/business/rfqs/${id}/resubmit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: resubmitNotes.trim() || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setResubmitError(data?.error || t('quote.errors.resubmit'))
        return
      }
      const newId = data?.rfq?.id
      if (newId) {
        router.push(bp(`/business/quotes/${newId}`))
      }
    } catch (e: any) {
      setResubmitError(e?.message || t('quote.errors.network'))
    } finally {
      setResubmitting(false)
    }
  }

  if (!loading && !rfq)
    return (
      <div className="bg-surface min-h-screen flex items-center justify-center text-foreground-muted">
        {t('quote.notFound')}
      </div>
    )

  if (!rfq) return <QuoteDetailSkeleton />

  const canEdit = EDITABLE_STATUSES.includes(rfq.status)
  const canMessage = !['converted', 'rejected', 'offer_accepted'].includes(rfq.status)
  const latestCounter = [...messages].reverse().find(m => m.sender === 'admin' && m.counter_items?.length)
  const latestCustomerCounter = [...messages].reverse().find(m => m.sender === 'customer' && m.counter_items?.length)
  // Only treat the admin counter as "pending on customer" if the customer hasn't
  // already replied with their own counter — once the customer counters back,
  // the ball is in admin's court and the Accept/Negotiate card should hide.
  const pendingAdminOffer =
    !!latestCounter &&
    (!latestCustomerCounter ||
      new Date(latestCounter.created_at).getTime() > new Date(latestCustomerCounter.created_at).getTime())
  const customerCounterMap: Record<string, number> = {}
  if (latestCustomerCounter?.counter_items) {
    for (const ci of latestCustomerCounter.counter_items) {
      customerCounterMap[ci.rfq_item_id] = ci.offered_price
    }
  }
  const isFinalState = ['offer_accepted', 'converted'].includes(rfq.status)
  // The quotation's own line per selling unit with its GST: its amount over its quantity, which its rate kept to four places can't say.
  const quotedPrice = (item: RFQItem): number => {
    const gst = item.quoted_gst_rate != null ? Number(item.quoted_gst_rate) : 18
    if (item.quoted_amount != null && Number(item.quoted_quantity) > 0) return (Number(item.quoted_amount) * (1 + gst / 100)) / Number(item.quoted_quantity)
    const disc = item.quoted_discount_pct != null ? Number(item.quoted_discount_pct) : 0
    return Number(item.quoted_rate) * (1 - disc / 100) * (1 + gst / 100)
  }
  const targetFor = (item: RFQItem): number | null => {
    // In a final state, the agreed price is whatever the quotation was generated at.
    // Falls through to legacy sources if no quotation row joined.
    if (isFinalState && item.quoted_rate != null) return quotedPrice(item)
    if (!isFinalState && customerCounterMap[item.id] != null) return customerCounterMap[item.id]
    if (item.requested_price != null) return Number(item.requested_price)
    return null
  }
  const totalRequested = items.reduce((sum, i) => {
    const t = targetFor(i)
    return sum + (t != null ? t * i.quantity : 0)
  }, 0)
  const counterMap: Record<string, number> = {}
  if (latestCounter?.counter_items) {
    for (const ci of latestCounter.counter_items) {
      counterMap[ci.rfq_item_id] = ci.offered_price
    }
  }

  return (
    <div className="bg-surface min-h-screen">
      <BusinessAccountNavBar />
      <BusinessAccountMobileHeader />
      <div className="container mx-auto px-4 py-4 sm:py-6 pb-32">
        {/* Breadcrumb (phones get the back link from the mobile header) */}
        <div className="hidden lg:flex items-center gap-2 text-sm text-foreground-secondary mb-5">
          <Link href={bp('/business/quotes')} className="text-accent-500 hover:text-accent-600 transition-colors">
            {t('quote.myQuotes')}
          </Link>
          <span>/</span>
          <span className="text-foreground font-mono"><Ltr>{rfq.rfq_number}</Ltr></span>
        </div>

        {/* Header card — full width */}
        <div className="bg-zinc-800 rounded-2xl p-4 sm:p-5 text-white border border-zinc-700 mb-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold font-mono break-all">{rfq.rfq_number}</h1>
                <span
                  className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${STATUS_STYLES[rfq.status] || 'bg-zinc-500/20 text-zinc-300'}`}
                >
                  {statusText(rfq.status)}
                </span>
              </div>
              <p className="text-zinc-400 text-xs mt-1">
                {t('quote.submittedOn', {
                  date: fmtDate(rfq.created_at, { day: 'numeric', month: 'short', year: 'numeric' }),
                })}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {rfq.status === 'converted' && rfq.quotation_view_token && (
                <a
                  href={documentLink('quotation', rfq.quotation_view_token)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('quote.viewQuotation')}
                  title={t('quote.viewQuotation')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-11 max-md:min-h-control min-w-11 max-md:min-w-control sm:px-4 border border-accent-500 text-accent-400 text-sm font-semibold rounded-lg hover:bg-zinc-700 transition-colors"
                >
                  <FileText className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden />
                  <span className="hidden sm:inline">{t('quote.viewQuotation')}</span>
                </a>
              )}
            </div>
          </div>
          {rfq.admin_note && (
            <div
              className={`mt-4 rounded-lg p-3 text-sm ${rfq.status === 'rejected' ? 'bg-red-900/30 border border-red-800 text-red-300' : 'bg-blue-900/30 border border-blue-800 text-blue-300'}`}
            >
              <p className="font-semibold mb-1">
                {rfq.status === 'rejected' ? t('quote.rejectionReason') : t('quote.teamNote')}
              </p>
              <p className="font-normal whitespace-pre-wrap [overflow-wrap:anywhere]">
                <TranslatableText text={rfq.admin_note} kind="rfq_admin_note" id={rfq.id} endpoint="/api/business/translate" />
              </p>
            </div>
          )}

          {rfq.status === 'rejected' && (
            <div className="mt-4 rounded-lg border border-amber-800 bg-amber-900/20 p-4 text-sm">
              <p className="font-semibold text-amber-200 mb-1">{t('quote.resubmit.title')}</p>
              <p className="text-amber-300/90 mb-3">
                {t('quote.resubmit.body')}
              </p>
              <textarea
                value={resubmitNotes}
                onChange={e => setResubmitNotes(e.target.value)}
                rows={2}
                placeholder={t('quote.resubmit.placeholder')}
                className="w-full px-3 py-2 rounded-lg border border-amber-700 bg-amber-950/40 text-amber-100 placeholder:text-amber-400/70 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 mb-3"
              />
              {resubmitError && <p className="text-xs text-red-300 mb-2">{resubmitError}</p>}
              <button
                onClick={handleResubmit}
                disabled={resubmitting}
                className="w-full sm:w-auto min-h-11 max-md:min-h-control px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-zinc-900 text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {resubmitting ? t('quote.resubmit.submitting') : t('quote.resubmit.button')}
              </button>
            </div>
          )}
        </div>

        {/* Save success banner */}
        {saved && (
          <div className="bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-xl p-3 text-sm text-green-700 dark:text-green-300 flex items-center gap-2 mb-5">
            <svg
              className="w-4 h-4 flex-shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            {t('quote.saved')}
          </div>
        )}

        {/* Two-column grid on large screens */}
        <div className="lg:grid lg:grid-cols-3 lg:gap-6 space-y-5 lg:space-y-0">
          {/* LEFT — Items + Messages */}
          <div className="lg:col-span-2 space-y-5">
            {/* Items table */}
            <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-border-default flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('quote.requestedItems')}</h2>
                {canEdit && !editing && (
                  <button
                    type="button"
                    onClick={startEdit}
                    className="shrink-0 min-h-control md:min-h-0 text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium px-3 py-1 rounded-lg border border-accent-200 dark:border-accent-800 transition-colors"
                  >
                    {t('quote.editRequest')}
                  </button>
                )}
              </div>

              {!editing ? (
                <div className="divide-y divide-border-default">
                  {items.map((item, i) => {
                    const offered = counterMap[item.id]
                    const unitFactor = item.unit_factor > 1 ? item.unit_factor : 1
                    const rawCatalogUnit = item.variant_price ?? item.catalog_price
                    const catalogUnit = rawCatalogUnit != null ? Number(rawCatalogUnit) * unitFactor : null
                    const discountPct = item.category_id ? (discountMap[item.category_id] ?? 0) : 0
                    const businessUnitPrice =
                      catalogUnit && discountPct > 0 ? applyDiscount(catalogUnit, discountPct) : null
                    const shownCatalogPrice = businessUnitPrice ?? catalogUnit
                    const rawCatalogMrp = item.variant_mrp ?? item.catalog_mrp
                    const catalogMrp = rawCatalogMrp != null ? Number(rawCatalogMrp) * unitFactor : null

                    // "Offered" = quoted_rate (finalized quotation, ex-GST → convert back to incl-GST after discount) or counter offer from messages (already incl-GST)
                    const offeredPrice =
                      item.quoted_rate != null
                        ? quotedPrice(item)
                        : offered != null
                          ? Number(offered)
                          : null
                    // A price agreed is quoted without a discount: its percentage off from the price shown, as before the quotation.
                    const offeredDiscountSource = item.quoted_rate != null && Number(item.quoted_discount_pct) > 0 ? item.quoted_discount_pct : null

                    // resolved customer target — uses latest customer counter offer if present, else original requested_price
                    const targetPrice = targetFor(item)
                    // requested discount % vs our business price
                    const reqDiscountPct =
                      targetPrice != null && shownCatalogPrice && shownCatalogPrice > 0
                        ? Math.round((1 - Number(targetPrice) / Number(shownCatalogPrice)) * 100)
                        : null
                    // offered discount % vs our business price
                    const offeredDiscountPct =
                      offeredDiscountSource != null
                        ? Number(offeredDiscountSource)
                        : offeredPrice != null && shownCatalogPrice && shownCatalogPrice > 0
                          ? Math.round((1 - offeredPrice / Number(shownCatalogPrice)) * 100)
                          : null

                    const hasOffer = offeredPrice != null
                    // Once the quotation is out, the line is worth what was quoted.
                    const lineUnitPrice = item.quoted_rate != null ? offeredPrice : shownCatalogPrice

                    return (
                      <div
                        key={item.id}
                        className={`px-4 py-4 sm:px-5 ${hasOffer ? 'bg-purple-50/40 dark:bg-purple-900/10' : ''}`}
                      >
                        {/* Top row: image + name + qty badge */}
                        <div className="flex gap-3 mb-3">
                          {/* Image */}
                          <div className="w-14 h-14 flex-shrink-0 rounded-xl border border-border-default bg-surface-secondary overflow-hidden">
                            {item.image_url ? (
                              <img
                                src={item.image_url}
                                alt={item.description}
                                className="w-full h-full object-contain p-1"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <svg
                                  className="w-5 h-5 text-foreground-muted"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={1}
                                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                  />
                                </svg>
                              </div>
                            )}
                          </div>

                          {/* Name + meta */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 font-semibold text-foreground text-sm leading-snug break-words">
                                {item.product_slug ? (
                                  <Link
                                    href={bp(`/business/products/${item.product_slug}`)}
                                    className="hover:text-accent-500 transition-colors"
                                  >
                                    {item.description}
                                  </Link>
                                ) : (
                                  item.description
                                )}
                              </p>
                              {/* Item index */}
                              <span className="text-[11px] text-foreground-muted font-mono flex-shrink-0">
                                #{i + 1}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              {/* Qty badge */}
                              <span className="text-[11px] font-semibold text-foreground-secondary bg-surface-secondary px-2 py-0.5 rounded-full">
                                {fmtQty(item.quantity)} {unitWord(item.unit)}
                              </span>
                              {/* Offer badge */}
                              {hasOffer && (
                                <span className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/30 px-2 py-0.5 rounded-full">
                                  {t('quote.item.offerReceived')}
                                </span>
                              )}
                            </div>
                            {item.notes && <p className="text-xs text-foreground-muted italic mt-0.5 break-words">{item.notes}</p>}
                          </div>
                        </div>

                        {/* Price grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-1">
                          {/* Our Price */}
                          {shownCatalogPrice != null && (
                            <div className="bg-surface-secondary rounded-xl px-3 py-2.5">
                              <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                                {t('quote.item.ourPrice')}
                              </p>
                              <p className="text-sm font-bold text-foreground leading-none">
                                {fmt(shownCatalogPrice)}
                              </p>
                              <div className="mt-1 flex flex-wrap gap-1">
                                {/* MRP strikethrough */}
                                {businessUnitPrice && catalogUnit && (
                                  <span className="text-[10px] text-foreground-muted line-through">
                                    {fmt(catalogUnit)}
                                  </span>
                                )}
                                {!businessUnitPrice && catalogMrp && catalogMrp > Number(catalogUnit ?? 0) && (
                                  <span className="text-[10px] text-foreground-muted line-through">
                                    {isIndia ? t('quote.item.mrp', { price: fmt(catalogMrp) }) : t('abroad.quote.listPrice', { price: fmt(catalogMrp) })}
                                  </span>
                                )}
                                {discountPct > 0 && (
                                  <span className="text-[10px] font-bold text-green-600 dark:text-green-400">
                                    {t('quote.item.percentOff', { percent: discountPct })}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Your Target */}
                          <div
                            className={`rounded-xl px-3 py-2.5 ${targetPrice != null ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800' : 'bg-surface-secondary'}`}
                          >
                            <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                              {t('quote.item.yourTarget')}
                            </p>
                            {targetPrice != null ? (
                              <>
                                <p className="text-sm font-bold text-amber-700 dark:text-amber-400 leading-none">
                                  {fmt(targetPrice)}
                                </p>
                                {reqDiscountPct != null && reqDiscountPct > 0 && (
                                  <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-500 mt-1">
                                    {t('quote.item.percentDiscount', { percent: reqDiscountPct })}
                                  </p>
                                )}
                              </>
                            ) : (
                              <p className="text-sm text-foreground-muted leading-none">—</p>
                            )}
                          </div>

                          {/* Offered Price */}
                          <div
                            className={`rounded-xl px-3 py-2.5 ${hasOffer ? 'bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800' : 'bg-surface-secondary'}`}
                          >
                            <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                              {item.quoted_rate != null ? t('quote.item.quotedPrice') : t('quote.item.offered')}
                            </p>
                            {hasOffer ? (
                              <>
                                <p className="text-sm font-bold text-purple-700 dark:text-purple-300 leading-none">
                                  {fmt(offeredPrice)}
                                </p>
                                {offeredDiscountPct != null && offeredDiscountPct > 0 && (
                                  <p className="text-[10px] font-semibold text-purple-600 dark:text-purple-400 mt-1">
                                    {t('quote.item.percentOff', { percent: offeredDiscountPct })}
                                  </p>
                                )}
                              </>
                            ) : (
                              <p className="text-sm text-foreground-muted leading-none">—</p>
                            )}
                          </div>

                          {/* Line Total */}
                          <div className="bg-surface-secondary rounded-xl px-3 py-2.5">
                            <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                              {t('quote.item.lineTotal')}
                            </p>
                            {lineUnitPrice != null ? (
                              <p className="text-sm font-bold text-foreground leading-none">
                                {fmt(Number(lineUnitPrice) * item.quantity)}
                              </p>
                            ) : (
                              <p className="text-sm text-foreground-muted leading-none">—</p>
                            )}
                            {targetPrice != null && (
                              <p className="text-[10px] text-foreground-muted mt-1">
                                {t('quote.item.target', { amount: fmt(Number(targetPrice) * item.quantity) })}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}

                  {/* Summary footer */}
                  {totalRequested > 0 && (
                    <div className="px-4 sm:px-5 py-3 bg-surface-secondary flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-foreground-secondary">{t('quote.totalTarget')}</span>
                      <span className="font-bold text-foreground">{fmt(totalRequested)}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-border-default">
                  {editItems.map((item, i) => {
                    const orig = items[i]
                    return (
                      <div key={item.id} className="p-4 sm:p-5 space-y-3">
                        <div className="flex items-start gap-3">
                          <span className="text-xs text-foreground-muted font-mono mt-0.5 w-4 flex-shrink-0">
                            {i + 1}
                          </span>
                          <p className="min-w-0 font-medium text-foreground text-sm break-words">{orig.description}</p>
                        </div>
                        <div className="sm:ps-7 grid grid-cols-2 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="block text-xs font-medium text-foreground-muted mb-1">
                              {t.rich('quote.edit.quantity', {
                                unit: orig.unit,
                                hint: chunks => <span className="text-foreground-secondary">{chunks}</span>,
                              })}
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={e =>
                                setEditItems(prev =>
                                  prev.map((it, idx) =>
                                    idx === i
                                      ? { ...it, quantity: e.target.value === '' ? '' : Number(e.target.value) }
                                      : it
                                  )
                                )
                              }
                              className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-foreground-muted mb-1">
                              {t('quote.edit.targetPrice', { currency: symbol })}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder={t('quote.edit.optional')}
                              value={item.requested_price}
                              onChange={e =>
                                setEditItems(prev =>
                                  prev.map((it, idx) => (idx === i ? { ...it, requested_price: e.target.value } : it))
                                )
                              }
                              className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                            />
                            <p className="text-xs text-foreground-muted mt-1">{t('quote.edit.maxDiscount')}</p>
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <label className="block text-xs font-medium text-foreground-muted mb-1">{t('quote.edit.itemNotes')}</label>
                            <input
                              type="text"
                              placeholder={t('quote.edit.optional')}
                              value={item.notes}
                              onChange={e =>
                                setEditItems(prev =>
                                  prev.map((it, idx) => (idx === i ? { ...it, notes: e.target.value } : it))
                                )
                              }
                              className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Negotiation thread */}
            {!editing && (messages.length > 0 || canMessage || rfq.status === 'offer_accepted') && (
              <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-border-default">
                  <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('quote.messages')}</h2>
                </div>

                {messages.length > 0 && (
                  <div ref={threadRef} className="p-4 space-y-3 max-h-96 overflow-y-auto">
                    <OlderHistory {...history} hasMore={hasMore} />
                    {messages.map(msg => {
                      const isAdmin = msg.sender === 'admin'
                      return (
                        <div key={msg.id} data-history-key={msg.id} className={`flex gap-2 ${isAdmin ? '' : 'flex-row-reverse'}`}>
                          <div
                            className={`w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-[10px] font-bold ${isAdmin ? 'bg-accent-500 text-white' : 'bg-zinc-600 text-white'}`}
                          >
                            {isAdmin ? 'JS' : t('quote.thread.me')}
                          </div>

                          <div className={`flex-1 min-w-0 max-w-[80%] space-y-1.5 ${isAdmin ? '' : 'items-end flex flex-col'}`}>
                            <div
                              className={`rounded-2xl px-4 py-2.5 text-sm ${isAdmin ? 'bg-surface rounded-ss-none border border-border-default' : 'bg-accent-500 text-white rounded-se-none'}`}
                            >
                              <p className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">
                                {isAdmin ? <TranslatableText text={msg.message} kind="rfq_message" id={msg.id} endpoint="/api/business/translate" /> : msg.message}
                              </p>
                            </div>

                            {msg.counter_items && msg.counter_items.length > 0 && (
                              <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 rounded-xl p-3 space-y-1.5 w-full">
                                <p className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 uppercase tracking-wide">
                                  {t('quote.thread.offeredPrices')}
                                </p>
                                {msg.counter_items.map(ci => {
                                  const item = items.find(it => it.id === ci.rfq_item_id)
                                  return (
                                    <div
                                      key={ci.rfq_item_id}
                                      className="flex items-center justify-between gap-3 text-xs"
                                    >
                                      <span className="text-foreground-secondary truncate">
                                        {item?.description || ci.rfq_item_id}
                                      </span>
                                      <span className="font-semibold text-purple-600 dark:text-purple-400 shrink-0">
                                        {fmt(ci.offered_price)}
                                      </span>
                                    </div>
                                  )
                                })}
                              </div>
                            )}

                            <p className="text-[11px] text-foreground-muted px-1">{fmtTime(msg.created_at, fmtDate)}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {messages.length === 0 && !rfq.status.includes('offer_accepted') && (
                  <div className="px-5 py-6 text-center text-sm text-foreground-muted">{t('quote.thread.none')}</div>
                )}

                {/* Offer accepted state */}
                {rfq.status === 'offer_accepted' && (
                  <div className="px-4 pb-4 pt-3">
                    <div className="flex items-center gap-3 rounded-xl bg-teal-50 dark:bg-teal-900/20 border border-teal-200 dark:border-teal-700 p-4">
                      <div className="w-9 h-9 rounded-full bg-teal-500 flex items-center justify-center shrink-0">
                        <svg
                          className="w-5 h-5 text-white"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2.5}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-teal-700 dark:text-teal-400">{t('quote.thread.accepted')}</p>
                        <p className="text-xs text-teal-600/80 dark:text-teal-500 mt-0.5">
                          {t('quote.thread.acceptedBody')}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {canMessage && (
                  <div className="px-4 pb-4 pt-2 border-t border-border-default space-y-3">
                    {msgError && <p className="text-xs text-red-500">{msgError}</p>}

                    {/* Counter offer action card — shown when last admin message has counter_items AND customer hasn't replied yet */}
                    {pendingAdminOffer && latestCounter ? (
                      <div className="rounded-xl border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4 space-y-3">
                        <div className="flex items-center gap-2">
                          <svg
                            className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                            />
                          </svg>
                          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                            {t('quote.thread.pendingOffer')}
                          </p>
                        </div>

                        {/* Offered prices summary */}
                        <div className="space-y-1.5">
                          {latestCounter.counter_items!.map(ci => {
                            const item = items.find(it => it.id === ci.rfq_item_id)
                            const uf = item ? (item.unit_factor > 1 ? item.unit_factor : 1) : 1
                            const rawCatalogUnit = item ? (item.variant_price ?? item.catalog_price) : null
                            const catalogUnit = rawCatalogUnit != null ? Number(rawCatalogUnit) * uf : null
                            const discountPct = item?.category_id ? (discountMap[item.category_id] ?? 0) : 0
                            const businessPrice =
                              catalogUnit && discountPct > 0 ? applyDiscount(catalogUnit, discountPct) : catalogUnit
                            const savingPct =
                              businessPrice && businessPrice > 0
                                ? Math.round((1 - ci.offered_price / Number(businessPrice)) * 100)
                                : null
                            return (
                              <div
                                key={ci.rfq_item_id}
                                className="flex items-center justify-between gap-3 bg-white dark:bg-zinc-800 rounded-lg px-3 py-2"
                              >
                                <span className="text-xs text-foreground-secondary truncate">
                                  {item?.description || t('quote.thread.itemFallback')}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {savingPct != null && savingPct > 0 && (
                                    <span className="text-[10px] font-semibold text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-1.5 py-0.5 rounded-full">
                                      {t('quote.item.percentOff', { percent: savingPct })}
                                    </span>
                                  )}
                                  <span className="text-sm font-bold text-foreground">{fmt(ci.offered_price)}</span>
                                </div>
                              </div>
                            )
                          })}
                        </div>

                        {/* Action buttons */}
                        {!showCounterInput ? (
                          <div className="flex gap-2 pt-1">
                            <button
                              onClick={() => handleRespond('accept')}
                              disabled={respondingAction != null}
                              className="flex-1 min-h-11 max-md:min-h-control flex items-center justify-center gap-1.5 px-4 py-2.5 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
                            >
                              {respondingAction === 'accept' ? (
                                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                              ) : (
                                <svg
                                  className="w-4 h-4"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2.5}
                                >
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                              )}
                              {t('quote.thread.accept')}
                            </button>
                            <button
                              onClick={() => {
                                const seed: Record<string, string> = {}
                                for (const ci of latestCounter.counter_items || []) {
                                  seed[ci.rfq_item_id] = typed(Number(ci.offered_price))
                                }
                                setCounterPrices(seed)
                                setShowCounterInput(true)
                              }}
                              disabled={respondingAction != null}
                              className="flex-1 min-h-11 max-md:min-h-control flex items-center justify-center gap-1.5 px-4 py-2.5 border border-border-secondary text-foreground-secondary hover:bg-surface-secondary text-sm font-medium rounded-lg transition-colors disabled:opacity-60"
                            >
                              <svg
                                className="w-4 h-4"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                                />
                              </svg>
                              {t('quote.thread.negotiate')}
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3 pt-1">
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                                {t('quote.thread.counterPrices')}
                              </p>
                              {(latestCounter.counter_items || []).map(ci => {
                                const item = items.find(it => it.id === ci.rfq_item_id)
                                return (
                                  <div
                                    key={ci.rfq_item_id}
                                    className="flex items-center justify-between gap-3 bg-white dark:bg-zinc-800 rounded-lg px-3 py-2 border border-border-secondary"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="text-xs text-foreground-secondary truncate block">
                                        {item?.description || t('quote.thread.itemFallback')}
                                      </span>
                                      <span className="text-[10px] text-foreground-muted">
                                        {t('quote.thread.adminOffered', { price: fmt(ci.offered_price) })}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <span className="text-xs text-foreground-secondary">{symbol}</span>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        aria-label={item?.description || t('quote.thread.itemFallback')}
                                        value={counterPrices[ci.rfq_item_id] ?? ''}
                                        onChange={e =>
                                          setCounterPrices(p => ({ ...p, [ci.rfq_item_id]: e.target.value }))
                                        }
                                        className="ui-input w-28 min-h-11 max-md:min-h-control px-2 py-1 border border-border-secondary rounded-md bg-surface text-foreground text-sm text-end focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                                      />
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                            <textarea
                              rows={2}
                              autoFocus
                              value={counterReplyText}
                              onChange={e => setCounterReplyText(e.target.value)}
                              placeholder={t('quote.thread.counterPlaceholder')}
                              className="ui-input w-full px-3 py-2 border border-border-secondary rounded-xl bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 resize-none"
                            />
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleRespond('decline')}
                                disabled={respondingAction != null}
                                className="flex-1 min-h-11 max-md:min-h-control px-4 py-2 bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-1.5"
                              >
                                {respondingAction === 'decline' ? (
                                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                ) : null}
                                {t('quote.thread.sendCounter')}
                              </button>
                              <button
                                onClick={() => {
                                  setShowCounterInput(false)
                                  setCounterReplyText('')
                                  setCounterPrices({})
                                }}
                                disabled={respondingAction != null}
                                className="min-h-11 max-md:min-h-control px-3 py-2 border border-border-secondary text-foreground-secondary hover:bg-surface-secondary text-sm rounded-lg transition-colors"
                              >
                                {tc('actions.cancel')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-foreground-muted text-center py-2">
                        {t('quote.thread.awaiting')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT — Sidebar */}
          <div className="lg:col-span-1 space-y-4">
            {/* Notes */}
            {!editing ? (
              rfq.notes ? (
                <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
                  <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-3">
                    {t('quote.yourNotes')}
                  </h2>
                  <p className="text-sm text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{rfq.notes}</p>
                </div>
              ) : null
            ) : (
              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
                <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-3">
                  {t('quote.overallNotes')}
                </label>
                <textarea
                  rows={3}
                  placeholder={t('quote.notesPlaceholder')}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  className="ui-input w-full px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 resize-none"
                />
              </div>
            )}

            {/* Linked order / payment info */}
            {linkedOrder && (
              <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-border-default">
                  <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('quote.linked.title')}</p>
                  <p className="text-sm font-mono font-semibold text-foreground mt-0.5">
                    {linkedOrder.invoice_number || linkedOrder.order_number}
                  </p>
                </div>
                <div className="px-5 py-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-foreground-muted">{t('quote.linked.payment')}</span>
                    <span
                      className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${linkedOrder.payment_status === 'paid' ? 'bg-green-400/20 text-green-600 dark:text-green-300' : 'bg-yellow-400/20 text-yellow-600 dark:text-yellow-300'}`}
                    >
                      {linkedOrder.payment_status === 'paid' ? t('quote.linked.paid') : t('quote.linked.awaiting')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-foreground-muted">{t('quote.linked.total')}</span>
                    <span className="text-sm font-bold text-foreground">
                      {money(Number(linkedOrder.total_amount), isIndia ? { fractionDigits: 0 } : undefined)}
                    </span>
                  </div>
                  {linkedOrder.payment_status === 'paid' && (
                    <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
                      <svg
                        className="w-4 h-4 flex-shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <p className="text-xs font-medium">{t('quote.linked.received')}</p>
                    </div>
                  )}
                  <Link
                    href={bp(`/business/account/orders/${linkedOrder.id}`)}
                    className="flex w-full min-h-11 max-md:min-h-control lg:min-h-0 items-center justify-center text-center text-xs text-accent-500 hover:text-accent-600 font-semibold px-3 py-2 rounded-lg border border-accent-200 dark:border-accent-800 transition-colors"
                  >
                    {t('quote.linked.viewOrder')}
                  </Link>
                  {linkedOrder.view_token && (
                    <a
                      href={documentLink('invoice', linkedOrder.view_token)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full min-h-11 max-md:min-h-control lg:min-h-0 items-center justify-center text-center text-xs bg-accent-500 hover:bg-accent-600 text-white font-semibold px-3 py-2 rounded-lg transition-colors"
                    >
                      {t('quote.linked.viewInvoice')}
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Status timeline */}
            <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
              <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-4">{t('quote.statusHeading')}</h2>
              <ol className="relative border-s border-border-default space-y-4 ms-2">
                {(['pending', 'reviewed', 'negotiating', 'offer_accepted', 'converted'] as const).map(s => {
                  const statuses = ['pending', 'reviewed', 'negotiating', 'offer_accepted', 'converted', 'rejected']
                  const currentIdx = statuses.indexOf(rfq.status)
                  const stepIdx = statuses.indexOf(s)
                  const done = rfq.status === 'rejected' ? false : currentIdx >= stepIdx
                  const active = rfq.status === s
                  return (
                    <li key={s} className="ms-4">
                      <span
                        className={`absolute -start-1.5 w-3 h-3 rounded-full border-2 ${active ? 'border-accent-500 bg-accent-500' : done ? 'border-green-500 bg-green-500' : 'border-border-secondary bg-surface'}`}
                      />
                      <p
                        className={`text-xs font-medium ${active ? 'text-accent-500' : done ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`}
                      >
                        {statusText(s)}
                      </p>
                    </li>
                  )
                })}
                {rfq.status === 'rejected' && (
                  <li className="ms-4">
                    <span className="absolute -start-1.5 w-3 h-3 rounded-full border-2 border-red-500 bg-red-500" />
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">{t('quote.status.rejected')}</p>
                  </li>
                )}
              </ol>
            </div>
          </div>
        </div>

        {/* Sticky save/cancel bar */}
        {editing && (
          <div className="fixed bottom-0 start-0 end-0 z-30 bg-surface-elevated border-t border-border-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] flex items-center gap-3 shadow-lg">
            {saveError && <p className="min-w-0 text-xs text-red-600 dark:text-red-400 flex-1">{saveError}</p>}
            {!saveError && (
              <span className="min-w-0 flex-1 text-xs text-foreground-muted">{t('quote.saveBar.review')}</span>
            )}
            <button
              onClick={cancelEdit}
              disabled={saving}
              className="shrink-0 min-h-11 max-md:min-h-control px-4 py-2 rounded-lg border border-border-secondary text-foreground-secondary text-sm font-medium hover:bg-surface-secondary transition-colors disabled:opacity-50"
            >
              {tc('actions.cancel')}
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="shrink-0 min-h-11 max-md:min-h-control px-5 py-2 bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center gap-2"
            >
              {saving && (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              {saving ? t('quote.saveBar.saving') : t('quote.saveBar.save')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
