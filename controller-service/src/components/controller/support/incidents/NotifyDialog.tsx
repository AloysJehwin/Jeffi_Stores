'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import type { Incident, NotifyPreviewResponse, NotifyResponse, NotifyTarget } from '@controller/lib/owner-support/incidents/types'
import { channelText, refusalText, responseError, type Translate } from '../text'
import { incidentUrl } from './labels'

const MAX = 1000

function how(t: Translate, x: NotifyTarget) {
  if (!x.channel) return x.refusal === 'no_channel' || x.refusal === 'not_found' ? t('support.incidents.notify.unreachable') : refusalText(t, x.refusal)
  return x.via === 'template' ? t('support.incidents.notify.viaTemplate', { channel: channelText(t, x.channel) }) : channelText(t, x.channel)
}

/**
 * Telling reporters it is fixed: who gets it and on which channel (the approved template where WhatsApp's 24 hours are
 * over), the words to send, then one send. Nothing goes out before the member presses it.
 */
export default function NotifyDialog({ incident, open, onClose, onSent }: { incident: Incident; open: boolean; onClose: () => void; onSent: (r: NotifyResponse) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [targets, setTargets] = useState<NotifyTarget[] | null>(null)
  const [body, setBody] = useState('')
  const [again, setAgain] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Seeded when it opens only: a refreshed incident must not wipe the words being edited.
  const seed = useRef({ incident, t })
  seed.current = { incident, t }
  useEffect(() => {
    if (!open) return
    const { incident, t } = seed.current
    setTargets(null)
    setError(null)
    setAgain(false)
    setBody(t('support.incidents.notify.defaultText', { number: incident.number, title: incident.title }))
    void fetch(incidentUrl(incident.id, '/notify'))
      .then(async r => (r.ok ? ((await r.json()) as NotifyPreviewResponse) : Promise.reject(await responseError(t, r))))
      .then(d => setTargets(d.targets))
      .catch((e: unknown) => {
        setTargets([])
        setError(typeof e === 'string' ? e : t('support.incidents.loadError'))
      })
  }, [open])

  const due = (targets ?? []).filter(x => again || !x.told)
  const reachable = due.filter(x => x.channel).length

  const send = async () => {
    setSending(true)
    setError(null)
    const r = await fetch(incidentUrl(incident.id, '/notify'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body: body.trim(), again }),
    }).catch(() => null)
    setSending(false)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.notify.sendError'))
      return
    }
    onSent((await r.json()) as NotifyResponse)
  }

  const told = (targets ?? []).filter(x => x.told).length
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t('support.incidents.notify.title', { number: incident.number })}
      description={t('support.incidents.notify.intro')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" pending={sending} pendingLabel={t('support.incidents.notify.sending')} disabled={!targets || !reachable || !body.trim()} onClick={send}>
            {t('support.incidents.notify.send', { count: reachable })}
          </FormButton>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label={t('support.incidents.notify.message')} htmlFor="incident-notice" hint={t('support.incidents.notify.messageHint')}>
          <TextArea id="incident-notice" dir="auto" rows={4} value={body} maxLength={MAX} onChange={e => setBody(e.target.value)} />
        </FormField>
        {told > 0 && (
          <Toggle checked={again} onChange={setAgain} size="sm" label={t('support.incidents.notify.again', { count: told })} />
        )}
        {targets === null ? (
          <p className="text-sm text-foreground-muted">{t('support.loading')}</p>
        ) : due.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('support.incidents.notify.nobody')}</p>
        ) : (
          <ul aria-label={t('support.incidents.notify.who')} className="max-h-64 divide-y divide-border-default overflow-y-auto rounded-lg border border-border-default">
            {due.map(x => (
              <li key={x.conversationId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate text-foreground">{x.name ?? t('support.unknownContact')}</span>
                <Badge tone={!x.channel ? 'red' : x.via === 'template' ? 'amber' : 'muted'}>{how(t, x)}</Badge>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
