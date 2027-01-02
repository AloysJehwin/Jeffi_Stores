'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useActionToast } from '@/components/admin/kit/toast'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { firstNameOf } from '@/components/admin/support/templates'
import type { PhoneChatInfo } from '@/lib/support/text/types'
import Ltr from '@/components/ui/Ltr'

const linkCls = 'font-medium text-accent-600 dark:text-accent-400 hover:underline'

export interface WhatsAppTextWords {
  loadFailed: string
  messageHint: string
  noteHint: string
  noPhone: string
}

interface Props<I extends PhoneChatInfo> {
  open: boolean
  onClose: () => void
  /** GET answers the chat's state, POST sends. */
  url: string
  title: string
  describe: (info: I) => string | undefined
  /** The editable first message. */
  draft: (info: I) => string
  /** What a general template says it is about ({{2}}). */
  topic: (info: I) => string
  /** The values of the record's own templates, by slug. */
  fill?: (info: I, slug: string) => Record<string, string> | null
  words: WhatsAppTextWords
}

/** Texts one person from the number the admin sends from, in their Support chat (never the WhatsApp page). Free text
 *  while the 24 h window is open, else an approved template opens the conversation. */
export default function WhatsAppTextDialog<I extends PhoneChatInfo>({ open, onClose, url, title, describe, draft, topic, fill, words }: Props<I>) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const router = useRouter()
  const [info, setInfo] = useState<I | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    let dead = false
    setInfo(null)
    setError(null)
    fetch(url, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (dead) return
        if (!r.ok) return setError(d?.error || words.loadFailed)
        setInfo(d)
        setText(draft(d))
      })
      .catch(() => !dead && setError(t('waApp.sendButton.network')))
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, url])

  const post = async (body: { text?: string; template?: { slug: string; variables: Record<string, string> } }) => {
    setBusy(true)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        // The window shut while the panel was open: show the template path instead.
        if (d?.code === 'window_closed') setInfo(i => (i?.chat ? { ...i, chat: { ...i.chat, windowOpen: false } } : i))
        toast.error(d?.code === 'window_closed' ? t('waApp.orderChat.windowClosedNow') : d?.error || t('waApp.sendButton.failed'))
        return false
      }
      toast.success(body.template ? t('waApp.orderChat.opened') : t('waApp.sendButton.sent'))
      onClose()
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

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={info ? describe(info) : undefined}
      size="lg"
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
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
      {info && !ready && <NotReady info={info} noPhone={words.noPhone} />}
      {info && ready && (
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-foreground-muted">{t('waApp.orderChat.to')}</dt>
            <dd className="min-w-0 break-words text-foreground">
              {info.customer.name ? `${info.customer.name} · ` : ''}
              <span className="tabular-nums"><Ltr>{info.customer.phone}</Ltr></span>
            </dd>
            <dt className="text-foreground-muted">{t('waApp.orderChat.from')}</dt>
            <dd className="text-foreground">{t('waApp.orderChat.fromStore')}</dd>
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
          <FormField label={t('waApp.orderChat.message')} htmlFor="order-chat-text" hint={windowOpen ? words.messageHint : words.noteHint}>
            <TextArea id="order-chat-text" rows={6} maxLength={4096} value={text} onChange={e => setText(e.target.value)} />
          </FormField>
          {!windowOpen && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground-secondary">{t('waApp.orderChat.templateIntro')}</p>
              {!info.template?.approved && <p className="text-xs text-amber-700 dark:text-amber-400">{t('waApp.orderChat.templateMissing')}</p>}
              <TemplatePicker
                menu="down"
                only={info.templates}
                initialSlug={info.template?.slug}
                fill={slug => fill?.(info, slug) ?? { '1': firstNameOf(info.customer.name), '2': topic(info) }}
                customerName={info.customer.name}
                onSend={(slug, variables) => post({ template: { slug, variables }, ...(text.trim() ? { text } : {}) })}
                className="border-t-0 bg-transparent px-0"
              />
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

// i18n-keys: admin.customers.waApp.orderChat.state.*
function NotReady({ info, noPhone }: { info: PhoneChatInfo; noPhone: string }) {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-2 text-sm">
      <p className="text-foreground [overflow-wrap:anywhere]">{info.state === 'no_phone' ? noPhone : t(`waApp.orderChat.state.${info.state}`)}</p>
      {info.setupHref && (
        <a href={ap(info.setupHref)} className={linkCls}>
          {info.state === 'off' ? t('waApp.orderChat.openSiteControls') : t('waApp.orderChat.openNumbers')}
        </a>
      )}
    </div>
  )
}
