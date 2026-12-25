'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, MessageCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { moneyText } from '@/components/admin/support/ops-api'
import { firstNameOf } from '@/components/admin/support/templates'
import OpsApiScope from '@/components/admin/whatsapp/app/thread/OpsApiScope'
import { OPEN_TEMPLATE, type OrderChatInfo } from '@/lib/whatsapp/order-chat-types'
import Ltr from '@/components/ui/Ltr'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const DEFAULT_CLS = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'
const linkCls = 'font-medium text-accent-600 dark:text-accent-400 hover:underline'

/** The editable first message: greeting, the order with its lines and total, and the customer's link to it. */
export function orderDraft(i: OrderChatInfo, t: T, currency?: string): string {
  const name = firstNameOf(i.customer.name)
  const names = i.order.items.map(x => `${x.name} × ${Number(x.qty)}`).join(', ')
  const more = i.order.itemCount - i.order.items.length
  const items = more > 0 ? t('waApp.orderChat.draftMore', { items: names, count: more }) : names
  return [
    name ? t('waApp.orderChat.draftHello', { name }) : t('waApp.orderChat.draftHelloNoName'),
    t('waApp.orderChat.draftAbout', { number: i.order.number, total: moneyText(i.order.total, currency), items }),
    i.order.link ? t('waApp.orderChat.draftLink', { link: i.order.link }) : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Order header action: texts the customer from the store's own linked WhatsApp number, in that number's chat (the
 *  WhatsApp page). Free text while the 24 h window is open, else an approved template opens the conversation. */
export default function TextOnWhatsAppButton({ orderId, className = DEFAULT_CLS }: { orderId: string; className?: string }) {
  const t = useTranslations('admin.customers')
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const router = useRouter()
  const canWrite = useCanWrite('whatsapp')
  const canOrders = useHasScope('orders:read')
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<OrderChatInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    let dead = false
    setInfo(null)
    setError(null)
    fetch(`/api/admin/whatsapp/order-chat/${orderId}`, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (dead) return
        if (!r.ok) return setError(d?.error || t('waApp.orderChat.loadFailed'))
        setInfo(d)
        setText(orderDraft(d, t, currency))
      })
      .catch(() => !dead && setError(t('waApp.sendButton.network')))
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId])

  // WhatsApp reaches Indian numbers only: a store abroad writes by email.
  if (!india || !canWrite || !canOrders) return null

  const post = async (body: { text?: string; template?: { slug: string; variables: Record<string, string> } }) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/whatsapp/order-chat/${orderId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        // The window shut while the panel was open: show the template path instead.
        if (d?.code === 'window_closed') setInfo(i => (i?.chat ? { ...i, chat: { ...i.chat, windowOpen: false } } : i))
        toast.error(d?.code === 'window_closed' ? t('waApp.orderChat.windowClosedNow') : d?.error || t('waApp.sendButton.failed'))
        return false
      }
      toast.success(body.template ? t('waApp.orderChat.opened') : t('waApp.sendButton.sent'))
      setOpen(false)
      if (typeof d.href === 'string') router.push(ap(d.href))
      return true
    } catch {
      toast.error(t('waApp.sendButton.network'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const ready = info?.state === 'ready'
  const windowOpen = !!info?.chat?.windowOpen
  const label = t('waApp.orderChat.button')

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={() => setOpen(true)} aria-label={label} title={t('waApp.orderChat.title')} className={`${className} whitespace-nowrap ${phoneIcon}`}>
        <MessageCircle className="h-4 w-4 max-md:text-green-600" />
        {label}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        description={info ? t('waApp.orderChat.description', { number: info.order.number }) : undefined}
        size="lg"
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setOpen(false)}>
              {t('waApp.orderChat.cancel')}
            </FormButton>
            {ready && windowOpen && (
              <FormButton type="button" onClick={() => void post({ text })} disabled={!text.trim()} pending={busy} pendingLabel={t('waApp.orderChat.sending')}>
                {t('waApp.orderChat.send')}
              </FormButton>
            )}
          </>
        }
      >
        {!info && !error && (
          <p className="flex items-center gap-2 text-sm text-foreground-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('waApp.orderChat.loading')}
          </p>
        )}
        {error && <p className="text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
        {info && !ready && <NotReady info={info} t={t} />}
        {info && ready && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-foreground-muted">{t('waApp.orderChat.to')}</dt>
              <dd className="min-w-0 break-words text-foreground">
                {info.customer.name ? `${info.customer.name} · ` : ''}
                <span className="tabular-nums"><Ltr>{info.customer.phone}</Ltr></span>
              </dd>
              <dt className="text-foreground-muted">{t('waApp.orderChat.from')}</dt>
              <dd className="text-foreground">{t('waApp.orderChat.fromLinked')}</dd>
              <dt className="text-foreground-muted">{t('waApp.orderChat.chat')}</dt>
              <dd className="text-foreground">
                {info.chat ? (
                  <>
                    {t('waApp.orderChat.existingChat')}{' '}
                    <a href={ap(info.chat.href)} className={linkCls}>
                      {t('waApp.sendButton.openChat')}
                    </a>
                  </>
                ) : (
                  t('waApp.orderChat.newChat')
                )}
              </dd>
            </dl>
            {windowOpen ? (
              <p data-testid="order-chat-window" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300">
                {t('waApp.orderChat.windowOpen')}
              </p>
            ) : (
              <p data-testid="order-chat-window" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                {t('waApp.orderChat.windowClosed')}
              </p>
            )}
            <FormField label={t('waApp.orderChat.message')} htmlFor="order-chat-text" hint={windowOpen ? t('waApp.orderChat.messageHint') : t('waApp.orderChat.noteHint')}>
              <TextArea id="order-chat-text" rows={6} maxLength={4096} value={text} onChange={e => setText(e.target.value)} />
            </FormField>
            {!windowOpen && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground-secondary">{t('waApp.orderChat.templateIntro')}</p>
                {!info.template?.approved && <p className="text-xs text-amber-700 dark:text-amber-400">{t('waApp.orderChat.templateMissing')}</p>}
                <OpsApiScope>
                  <TemplatePicker
                    menu="down"
                    initialSlug={OPEN_TEMPLATE}
                    initialValues={{ '1': firstNameOf(info.customer.name), '2': t('waApp.orderChat.topic', { number: info.order.number }) }}
                    customerName={info.customer.name}
                    onSend={(slug, variables) => post({ template: { slug, variables }, ...(text.trim() ? { text } : {}) })}
                    className="border-t-0 bg-transparent px-0"
                  />
                </OpsApiScope>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </span>
  )
}

// i18n-keys: admin.customers.waApp.orderChat.state.*
function NotReady({ info, t }: { info: OrderChatInfo; t: T }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-foreground [overflow-wrap:anywhere]">{t(`waApp.orderChat.state.${info.state}`)}</p>
      {info.setupHref && (
        <a href={ap(info.setupHref)} className={linkCls}>
          {info.state === 'off' ? t('waApp.orderChat.openSiteControls') : t('waApp.orderChat.linkNumber')}
        </a>
      )}
    </div>
  )
}
