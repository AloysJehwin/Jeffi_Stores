'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Dialog, FormButton, FormField, TextArea, TextInput, useActionToast } from '@/components/admin/kit'

interface Props {
  url: string
  to: string
  subject: string
  body: string
  onClose: () => void
  onSent: () => void
}

/** A staff member's answer by mail: they write it and press send. */
export default function MailBuyerDialog({ url, to, subject: firstSubject, body: firstBody, onClose, onSent }: Props) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [subject, setSubject] = useState(firstSubject.slice(0, 200))
  const [body, setBody] = useState(firstBody)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true)
    try {
      const { ok, data } = await api(url, { method: 'POST', json: { subject, body } })
      if (!ok) return toast.error(data.error || t('enquiries.reply.mailFailed'))
      toast.success(t('enquiries.reply.mailSent'))
      onSent()
      onClose()
    } catch {
      toast.error(t('enquiries.reply.mailFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('enquiries.reply.mail')}
      description={t('enquiries.reply.mailTo', { email: to })}
      size="lg"
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" onClick={send} pending={busy} disabled={!subject.trim() || !body.trim()}>
            {t('waApp.orderChat.send')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={t('enquiries.detail.subject')} htmlFor="enquiry-mail-subject">
          <TextInput id="enquiry-mail-subject" value={subject} maxLength={200} onChange={ev => setSubject(ev.target.value)} />
        </FormField>
        <FormField label={t('enquiries.detail.message')} htmlFor="enquiry-mail-body">
          <TextArea id="enquiry-mail-body" rows={8} value={body} maxLength={10_000} onChange={ev => setBody(ev.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}
