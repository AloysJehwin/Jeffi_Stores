'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { countryInfo, type Formatters, type StoreRegion } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { AlertTriangle, Eye, EyeOff, Loader2, MessageSquareReply, Send, Sparkles, User, Users } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { fieldInputCls } from '@/components/admin/kit/form'
import { Sk } from '@/components/admin/kit/skeleton'
import AdminSelect from '@/components/admin/AdminSelect'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import type { ComposerVariable } from '@/components/admin/email-composer/variables'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { OrderMailTemplate } from '@/lib/orders/customer-mail'
import { orderStatusMap } from './status-maps'

/**
 * Who the email goes to: one order's customer (the order page), or the customer of every order a
 * list's filters match, one email per order (the Orders list). `query` is the list's own filter
 * query string, as its CSV export sends it.
 */
export type MailTarget =
  | { kind: 'order'; orderId: string; orderNumber: string; customerName: string; customerEmail: string }
  | { kind: 'list'; query: string }

type Loaded = {
  templates: OrderMailTemplate[]
  // One order
  order?: { status: string; paymentStatus: string | null; email: string }
  items?: { id: string; name: string; quantity: number }[]
  // A list of orders
  count?: number
  capped?: boolean
  cap?: number
  sample?: { orderNumber: string } | null
}

const CUSTOM = 'custom'

type Translate = (key: string, values?: Record<string, string>) => string

// The order's own details, offered in the composer's "Insert variable" menu ahead of the shared ones.
// i18n-keys: admin.commerce.orders.mail.variables.*
const orderVar = (t: Translate, key: string, name: string, sample: string, description = t(`orders.mail.variables.${name}.description`)): ComposerVariable => ({
  key,
  label: t(`orders.mail.variables.${name}.label`),
  description,
  group: 'order',
  sample,
  builtIn: true,
  section: t('orders.mail.variables.section'),
})

/** `region`: the store's, outside India only. */
function orderVariables(t: Translate, f: Formatters, region?: Pick<StoreRegion, 'country' | 'currency'>): ComposerVariable[] {
  const sampleDate = (day: string) => f.date(day, { day: 'numeric', month: 'long', year: 'numeric' })
  return [
    orderVar(t, 'order_date', 'orderDate', sampleDate('2026-11-04')),
    orderVar(t, 'total', 'total', '2,499.00', region && t('orders.mail.abroad.total', { currency: region.currency })),
    orderVar(t, 'order_url', 'orderUrl', 'https://…/orders/…'),
    orderVar(t, 'expected_delivery', 'expectedDelivery', sampleDate('2026-11-12')),
    orderVar(t, 'tracking_url', 'trackingUrl', 'https://…/track/…'),
    orderVar(t, 'courier', 'courier', region ? 'DHL' : 'Delhivery'),
    orderVar(t, 'awb', 'awb', '1234567890'),
    orderVar(t, 'delivery_address', 'deliveryAddress', region ? `12 High Street, ${countryInfo(region.country)?.english ?? region.country}` : '12 MG Road, Raipur, Chhattisgarh, 492001'),
    orderVar(t, 'refund_amount', 'refundAmount', '2,499.00'),
    region ? orderVar(t, 'payment_url', 'paymentUrl', 'https://…/orders/…', t('orders.mail.abroad.paymentUrl')) : orderVar(t, 'payment_url', 'paymentUrl', 'https://rzp.io/…'),
  ]
}

export default function OrderMailForm({
  target,
  active,
  onSent,
  onClose,
}: {
  target: MailTarget
  /** The form is on screen: templates load on first show, and the preview only refreshes while shown. */
  active: boolean
  onSent: () => void
  onClose: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const region = useStoreConfig().region
  const variables = useMemo(() => orderVariables(t, f, region?.isIndia === false ? region : undefined), [t, f, region])
  const isList = target.kind === 'list'
  const qs = target.kind === 'list' && target.query ? `?${target.query}` : ''
  const templatesUrl = target.kind === 'list' ? `/api/admin/orders/bulk-mail${qs}` : `/api/admin/orders/${target.orderId}/mail-templates`
  const previewUrl = target.kind === 'list' ? `/api/admin/orders/bulk-mail/preview${qs}` : `/api/admin/orders/${target.orderId}/send-customer-mail/preview`
  const sendUrl = target.kind === 'list' ? `/api/admin/orders/bulk-mail${qs}` : `/api/admin/orders/${target.orderId}/send-customer-mail`

  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [subject, setSubject] = useState('')
  const [preheader, setPreheader] = useState('')
  const [body, setBody] = useState('')
  const [itemId, setItemId] = useState('')
  const [storeLayout, setStoreLayout] = useState(true)
  const [sending, setSending] = useState(false)
  const [missing, setMissing] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [scenarioPrompt, setScenarioPrompt] = useState('')
  const [scenarioLoading, setScenarioLoading] = useState(false)
  const [scenarioError, setScenarioError] = useState<string | null>(null)
  const toast = useActionToast()
  const confirm = useConfirm()
  const canUseAi = useCanUseAi('mailer:write')
  const canWriteOrders = useCanWrite('orders')
  const canWriteMailer = useCanWrite('mailer')
  const canSend = canWriteOrders && canWriteMailer
  const checkSeq = useRef(0)
  const loadStarted = useRef(false)

  const template = data?.templates.find(x => x.slug === selected) ?? null
  const scenario = template?.scenario ?? null
  const isCustom = selected === CUSTOM
  // Off: the body goes out exactly as written, without the store's header and footer.
  const layout = !storeLayout ? 'raw' : isCustom ? 'message' : 'template'
  const fitting = data?.templates.filter(x => x.fits) ?? []
  const others = data?.templates.filter(x => !x.fits) ?? []
  const count = data?.count ?? 0
  const orderStatus = data?.order?.status ?? ''
  const sampleNumber = data?.sample?.orderNumber ?? ''

  function choose(slug: string, list = data?.templates ?? []) {
    setSelected(slug)
    setItemId('')
    setScenarioError(null)
    if (slug === CUSTOM) {
      setSubject('Message from {{store_name}}')
      setPreheader('')
      setBody('')
      setStoreLayout(true)
      return
    }
    const picked = list.find(x => x.slug === slug)
    if (!picked) return
    setStoreLayout(picked.layout !== 'none')
    setSubject(picked.subject)
    setPreheader(picked.preheader)
    setBody(picked.body)
  }

  async function load() {
    setLoadError(false)
    try {
      const res = await fetch(templatesUrl)
      if (!res.ok) throw new Error()
      const d = (await res.json()) as Loaded
      setData(d)
      // A list has no one state to suit, so it starts on a blank message rather than the first template.
      choose(isList ? CUSTOM : d.templates.find(x => x.fits)?.slug ?? CUSTOM, d.templates)
    } catch {
      setLoadError(true)
      choose(CUSTOM, [])
    }
  }

  useEffect(() => {
    if (!active || loadStarted.current) return
    loadStarted.current = true
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, the first time the form is shown
  }, [active])

  // Fill the order details server-side: the preview and the list of tokens that would go out empty.
  useEffect(() => {
    if (!active || !selected || !body.trim() || (isList && !count)) {
      setMissing([])
      setPreviewHtml(null)
      return
    }
    const seq = ++checkSeq.current
    setChecking(true)
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(previewUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subject, body, preheader, scenario: scenario?.id, itemId: itemId || undefined, layout }),
        })
        const d = await res.json()
        if (seq !== checkSeq.current) return
        setMissing(res.ok ? d.missing ?? [] : [])
        setPreviewHtml(res.ok ? d.html ?? '' : '')
      } catch {
        if (seq === checkSeq.current) setPreviewHtml('')
      } finally {
        if (seq === checkSeq.current) setChecking(false)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [active, selected, subject, body, preheader, itemId, previewUrl, scenario?.id, layout, isList, count])

  async function generateFromScenario() {
    if (scenarioPrompt.trim().length < 10 || scenarioLoading) return
    setScenarioLoading(true)
    setScenarioError(null)
    try {
      const res = await fetch('/api/admin/ai-generate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          target.kind === 'list'
            ? {
                scenario: `This email is sent once per order, to the customer of each of several orders. Do not write any one customer's name or order number: use the variables. ${scenarioPrompt}`,
                subject,
                variables: variables.map(v => v.key),
              }
            : { scenario: `Order #${target.orderNumber} for ${target.customerName}. ${scenarioPrompt}`, subject }
        ),
      })
      const d = (await res.json()) as { html?: string; error?: string }
      if (!res.ok || !d.html) setScenarioError(d.error || t('orders.mail.generationFailed'))
      else setBody(d.html)
    } catch {
      setScenarioError(t('orders.mail.networkError'))
    } finally {
      setScenarioLoading(false)
    }
  }

  const needsItem = !isList && !!scenario?.pickItem && !itemId
  // The item's name comes from the picker, so ask for that rather than calling it missing.
  const gaps = needsItem ? missing.filter(k => k !== 'item_name') : missing
  // One order: a gap blocks the send. A list: an order with a gap is skipped, so the first order's gaps only warn.
  const blocked = isList
    ? sending || !subject.trim() || !body.trim() || !count || !!data?.capped
    : sending || checking || !subject.trim() || !body.trim() || missing.length > 0 || needsItem

  async function handleSend() {
    if (blocked) return
    if (isList) {
      const ok = await confirm({
        title: t('orders.mail.confirmTitle', { count, shown: f.number(count) }),
        message: t('orders.mail.confirmMessage'),
        confirmLabel: t('orders.mail.confirmLabel', { count, shown: f.number(count) }),
      })
      if (!ok) return
    }
    setSending(true)
    try {
      const res = await fetch(sendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          body,
          preheader: preheader || undefined,
          isHtml: true,
          layout,
          scenario: scenario?.id,
          ...(isList ? { count } : { itemId: itemId || undefined }),
        }),
      })
      const d = await res.json()
      if (res.ok) {
        if (!isList) toast.success(scenario?.reply ? t('orders.mail.sentWithReply') : t('orders.mail.sent'))
        else if (d.done) toast[d.sent ? 'success' : 'error'](d.summary || t('orders.mail.done'))
        else toast.success(t('orders.mail.sendingMany', { count: f.number(Number(d.total)) }))
        setSelected(null)
        onSent()
      } else {
        if (d.missing) setMissing(d.missing)
        // The list changed under the administrator: show the new count before they send again.
        if (isList && typeof d.count === 'number') setData(prev => (prev ? { ...prev, count: d.count } : prev))
        toast.error(d.error || t('orders.mail.sendFailed'))
      }
    } catch {
      toast.error(t('orders.mail.networkRetry'))
    } finally {
      setSending(false)
    }
  }

  const chip = (slug: string, label: string) => (
    <button
      key={slug}
      type="button"
      onClick={() => choose(slug)}
      title={label}
      className={`max-w-full truncate px-3 h-control-sm rounded-lg border text-xs font-medium transition-colors ${
        selected === slug
          ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400'
          : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'
      }`}
    >
      {label}
    </button>
  )
  const label = (x: OrderMailTemplate) => x.scenario?.label ?? x.name
  const gapTokens = gaps.map(k => `{{${k}}}`).join(', ')
  const aiContext =
    target.kind === 'list'
      ? 'Email sent once per order to the customer of each of several orders. Keep the {{…}} tokens; do not write a specific name or order number.'
      : `Email to the customer about order #${target.orderNumber}.`

  return (
    <div className="space-y-4 min-w-0">
      {target.kind === 'order' ? (
        <div className="flex items-center gap-2 text-sm text-foreground-secondary">
          <User className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">
            {t.rich('orders.mail.to', {
              name: target.customerName,
              email: `<${data?.order?.email || target.customerEmail}>`,
              b: chunks => <strong className="text-foreground">{chunks}</strong>,
            })}
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2 text-sm text-foreground-secondary">
          <Users className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">
            {!data && !loadError ? (
              t('orders.mail.counting')
            ) : !count ? (
              t('orders.mail.noMatch')
            ) : (
              t.rich('orders.mail.toEach', {
                count,
                shown: f.number(count),
                b: chunks => <strong className="text-foreground">{chunks}</strong>,
              })
            )}
          </span>
        </div>
      )}
      {isList && data?.capped && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          {t('orders.mail.capped', { cap: f.number(data.cap ?? 0) })}
        </p>
      )}

      {!data && !loadError ? (
        <div className="space-y-2">
          <Sk className="h-3 w-24" />
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3].map(i => (
              <Sk key={i} className="h-control w-28 rounded-lg" />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {fitting.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-foreground-muted">{isList ? t('orders.mail.orderTemplates') : t('orders.mail.forThisOrder')}</p>
              <div className="flex flex-wrap gap-2">{fitting.map(x => chip(x.slug, label(x)))}</div>
            </div>
          )}
          {others.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-foreground-muted">{t('orders.mail.otherTemplates')}</p>
              <div className="flex flex-wrap gap-2">{others.map(x => chip(x.slug, label(x)))}</div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">{chip(CUSTOM, t('orders.mail.customMessage'))}</div>
          {loadError && <p className="text-[11px] text-red-500">{t('orders.mail.loadFailed')}</p>}
        </div>
      )}

      {template && !template.fits && scenario && (
        <p className="flex items-start gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          {t('orders.mail.differentState', { status: String(orderStatusMap(t)[orderStatus]?.label ?? orderStatus) })}
        </p>
      )}
      {scenario?.reply && (
        <p className="flex items-start gap-1.5 text-[11px] text-foreground-muted">
          <MessageSquareReply className="mt-px h-3.5 w-3.5 shrink-0" />
          {isList ? t('orders.mail.replyList') : t('orders.mail.replySingle')}
        </p>
      )}

      {!isList && scenario?.pickItem && (
        <div>
          <label className="mb-1.5 block text-xs font-medium text-foreground-muted">{t('orders.mail.whichItem')}</label>
          <AdminSelect
            value={itemId}
            onChange={setItemId}
            options={[
              { value: '', label: t('orders.mail.chooseItem') },
              ...(data?.items ?? []).map(i => ({ value: i.id, label: i.quantity > 1 ? `${i.name} (x${i.quantity})` : i.name })),
            ]}
          />
        </div>
      )}

      {isCustom && canUseAi && (
        <div className="space-y-2 rounded-lg border border-accent-500/40 bg-accent-500/5 p-3">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-accent-600">
            <Sparkles className="h-3.5 w-3.5" />
            {t('orders.mail.generateWithAi')}
          </label>
          <textarea
            value={scenarioPrompt}
            onChange={e => setScenarioPrompt(e.target.value)}
            rows={2}
            className={`${fieldInputCls} resize-none py-2`}
            placeholder={t('orders.mail.scenarioPlaceholder')}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={generateFromScenario}
              disabled={scenarioLoading || scenarioPrompt.trim().length < 10}
              // Quiet once there is a message: sending it is the next step.
              className={`control-sm shrink-0 font-medium disabled:opacity-50 ${body ? 'border border-border-default text-foreground hover:bg-surface-secondary' : 'bg-accent-500 text-white hover:bg-accent-600'}`}
            >
              {scenarioLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {scenarioLoading ? t('orders.mail.generating') : body ? t('orders.mail.regenerate') : t('orders.mail.generate')}
            </button>
            {scenarioError && <span className="min-w-0 text-[11px] text-red-500 [overflow-wrap:anywhere]">{scenarioError}</span>}
          </div>
        </div>
      )}

      {selected && (
        <>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground-muted">{t('orders.mail.subject')}</label>
            <AIEnrichButton fieldLabel="Email subject" value={subject} onChange={setSubject} scope="mailer:write" format="subject" write context={aiContext}>
              <input type="text" value={subject} onChange={e => setSubject(e.target.value)} className={`${fieldInputCls} pe-8`} />
            </AIEnrichButton>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground-secondary">
              <input type="checkbox" checked={storeLayout} onChange={e => setStoreLayout(e.target.checked)} className="h-4 w-4 shrink-0 accent-accent-500" />
              {t('orders.mail.storeLayout')}
            </label>
            <p className="mt-1 text-[11px] text-foreground-muted">
              {storeLayout ? t('orders.mail.framed') : t('orders.mail.asWritten')}
            </p>
          </div>

          {(!isCustom || !storeLayout) && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground-muted">{t('orders.mail.previewText')}</label>
              <AIEnrichButton fieldLabel="Email preview text" value={preheader} onChange={setPreheader} scope="mailer:write" format="plain" maxLength={200} write
                context={`The short preview text shown after the subject in the inbox list of an email about a customer's order.${subject ? ` Subject: "${subject}".` : ''}`}>
              <input
                type="text"
                value={preheader}
                maxLength={200}
                onChange={e => setPreheader(e.target.value)}
                className={`${fieldInputCls} pe-9`}
                placeholder={t('orders.mail.previewPlaceholder')}
              />
              </AIEnrichButton>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground-muted">{t('orders.mail.message')}</label>
            <div className="relative">
              <EmailComposer
                value={body}
                onChange={setBody}
                placeholder={t('orders.mail.messagePlaceholder')}
                minHeight={260}
                extraVariables={
                  !isList && scenario?.pickItem
                    ? [...variables, orderVar(t, 'item_name', 'itemName', t('orders.mail.variables.itemName.sample'))]
                    : variables
                }
              />
              <AIEnrichButton
                placement="in-field"
                anchorClassName="absolute end-3 bottom-3 z-10"
                fieldLabel="Email message (HTML)"
                value={body}
                onChange={setBody}
                scope="mailer:write"
                format="html"
                write
                context={`${aiContext} Subject: "${subject}".`}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-foreground-muted">
              {t.rich(isList ? 'orders.mail.tokensList' : 'orders.mail.tokensSingle', {
                token: '{{order_number}}',
                code: chunks => <code dir="ltr" className="rounded bg-surface-secondary px-1 font-mono">{chunks}</code>,
              })}
            </p>
          </div>

          {needsItem && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              {t('orders.mail.chooseItemFirst')}
            </p>
          )}
          {gaps.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>
                {isList
                  ? sampleNumber
                    ? t('orders.mail.gapListNumbered', { number: sampleNumber, tokens: gapTokens })
                    : t('orders.mail.gapList', { tokens: gapTokens })
                  : t('orders.mail.gapSingle', { count: gaps.length, tokens: gapTokens })}
              </span>
            </div>
          )}

          {body.trim() && (
            <div>
              <button
                type="button"
                onClick={() => setShowPreview(s => !s)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-500 hover:text-accent-600"
              >
                {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showPreview ? t('orders.mail.hidePreview') : t('orders.mail.previewEmail')}
              </button>
              {showPreview && (
                <div className="mt-2 overflow-hidden rounded-lg border border-border-default">
                  <div className="border-b border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground-muted">
                    {!isList
                      ? t('orders.mail.asCustomer')
                      : sampleNumber
                        ? t('orders.mail.asFirstNumbered', { number: sampleNumber })
                        : t('orders.mail.asFirst')}
                  </div>
                  {previewHtml === null || (checking && !previewHtml) ? (
                    <div className="flex items-center gap-2 p-4 text-xs text-foreground-muted">
                      <Loader2 className="h-3 w-3 animate-spin" /> {t('orders.mail.loadingPreview')}
                    </div>
                  ) : previewHtml ? (
                    <iframe srcDoc={previewHtml} className="w-full border-0" style={{ height: 520 }} sandbox="allow-same-origin" title={t('orders.mail.previewTitle')} />
                  ) : (
                    <p className="p-4 text-xs text-foreground-muted">{t('orders.mail.previewUnavailable')}</p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            {canSend && (
              <button
                type="button"
                onClick={handleSend}
                disabled={blocked}
                className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {sending ? t('orders.mail.sending') : isList ? t('orders.mail.sendToMany', { count, shown: f.number(count) }) : t('orders.mail.sendEmail')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="control-md border border-border-default font-semibold text-foreground-secondary hover:bg-surface-secondary"
            >
              {tc('actions.close')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
