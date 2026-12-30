'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { Dialog, FormButton } from '@/components/admin/kit'

/** Sends every WhatsApp template Meta has not seen yet, one at a time, on the platform's WhatsApp provider. */
export default function SubmitAllDialog({
  api,
  open,
  items,
  onClose,
  onDone,
}: {
  api: string
  open: boolean
  items: { id: string; slug: string }[]
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const t = useTranslations('controller.console.messageTemplates.submitAll')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const [submitting, setSubmitting] = useState<{ done: number; total: number } | null>(null)

  async function submitAll() {
    const list = items
    setSubmitting({ done: 0, total: list.length })
    let ok = 0
    let reason = ''
    for (const it of list) {
      try {
        const res = await fetch(`${api}/wa/submit-approval`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ templateId: it.id }) })
        if (res.ok) ok++
        else if (!reason) {
          const err = await res.json().catch(() => ({}))
          reason = String(err?.message || err?.error || res.status)
        }
      } catch (e) {
        if (!reason) reason = e instanceof Error ? e.message : String(e)
      }
      setSubmitting(cur => (cur ? { ...cur, done: cur.done + 1 } : cur))
    }
    setSubmitting(null)
    onClose()
    if (ok < list.length) showToast(t('partly', { ok, failed: list.length - ok, reason }), 'error')
    else showToast(t('done', { count: ok }), 'success')
    await onDone()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      hideClose={!!submitting}
      title={t('title', { count: items.length })}
      footer={
        <>
          <FormButton type="button" variant="secondary" disabled={!!submitting} onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton
            type="button"
            disabled={!items.length}
            pending={!!submitting}
            pendingLabel={t('progress', { done: submitting?.done ?? 0, total: submitting?.total ?? 0 })}
            onClick={submitAll}
          >
            {t('confirm', { count: items.length })}
          </FormButton>
        </>
      }
    >
      <p className="text-sm text-foreground-secondary">{t('body')}</p>
      <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto text-xs text-foreground-muted">
        {items.map(it => (
          <li key={it.id} className="truncate">
            <code dir="ltr" title={it.slug}>{it.slug}</code>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
