'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { SLACK_APP_URL, type SlackChannel, type SlackStatus } from '@controller/lib/slack/types'

const API = '/api/controller/team/slack'
const SEND = '/api/controller/team-hub/slack'

/** Team & access, Slack: connect the team's own workspace, choose where messages go, try it, disconnect. */
export default function SlackPanel({ initial }: { initial: SlackStatus }) {
  const t = useTranslations('controller.console.slack')
  const locale = useLocale()
  const toast = useActionToast()
  const canWrite = useCanWrite('team')
  const [s, setS] = useState(initial)
  const [token, setToken] = useState('')
  const [channels, setChannels] = useState<SlackChannel[] | null>(null)
  const [busy, setBusy] = useState<'connect' | 'channel' | 'test' | 'disconnect' | null>(null)
  const [asking, setAsking] = useState(false)

  const save = async (what: 'connect' | 'channel' | 'disconnect', init: { method: string; json?: unknown }, done: string) => {
    setBusy(what)
    const r = await api<SlackStatus>(API, init)
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error ?? t('saveFailed'))
    setS(r.data)
    setToken('')
    toast.success(done)
  }

  const loadChannels = async () => {
    if (channels) return
    const r = await api<{ channels: SlackChannel[] }>(SEND)
    if (!r.ok) return toast.error(r.data.error ?? t('loadFailed'))
    setChannels(r.data.channels)
  }

  const test = async () => {
    setBusy('test')
    const r = await api(SEND, { method: 'POST', json: { title: t('testTitle'), path: '/team?tab=slack', note: t('testNote') } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error ?? t('sendFailed'))
    toast.success(t('sent', { channel: `#${s.channel?.name ?? 'Slack'}` }))
  }

  if (!s.connected)
    return (
      <Card title={t('title')} hint={t('intro')} action={<Badge tone="amber">{t('off')}</Badge>}>
        <form
          className="max-w-xl space-y-4"
          onSubmit={e => {
            e.preventDefault()
            void save('connect', { method: 'PUT', json: { token } }, t('connectedNow'))
          }}
        >
          <ol className="list-decimal space-y-2 ps-5 text-sm text-foreground-secondary">
            <li>
              {t('step1')}{' '}
              <a href={SLACK_APP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary-600 hover:underline max-md:relative max-md:hit-44 dark:text-primary-400">
                {t('createApp')} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </li>
            <li>{t('step2')}</li>
            <li>{t('step3')}</li>
          </ol>
          {canWrite ? (
            <>
              <FormField label={t('token')} htmlFor="slack-token" hint={t('tokenHint')}>
                <TextInput id="slack-token" type="password" autoComplete="off" placeholder="xoxb-" value={token} onChange={e => setToken(e.target.value)} />
              </FormField>
              <FormButton disabled={!token.trim()} pending={busy === 'connect'}>{t('connect')}</FormButton>
            </>
          ) : (
            <p className="text-sm text-foreground-muted">{t('askAdministrator')}</p>
          )}
        </form>
      </Card>
    )

  const known = channels ?? (s.channel ? [{ ...s.channel, private: false }] : [])
  return (
    <Card title={t('title')} hint={t('introConnected')} action={<Badge tone="green">{t('on')}</Badge>}>
      <div className="max-w-xl space-y-4">
        <Fields>
          <Field label={t('workspace')} value={s.workspace} />
          <Field label={t('connectedBy')} value={[s.connectedBy, s.connectedAt && new Date(s.connectedAt).toLocaleDateString(locale, { dateStyle: 'medium' })].filter(Boolean).join(', ')} />
        </Fields>
        {canWrite && (
          <>
            <FormField label={t('defaultChannel')} htmlFor="slack-default" hint={t('channelHint')}>
              <div onFocus={() => void loadChannels()} onPointerDown={() => void loadChannels()}>
                <AdminSelect
                  id="slack-default"
                  ariaLabel={t('defaultChannel')}
                  value={s.channel?.id ?? ''}
                  disabled={busy === 'channel'}
                  onChange={id => void save('channel', { method: 'PUT', json: { channelId: id } }, t('channelSaved'))}
                  placeholder={t('chooseChannel')}
                  options={known.map(c => ({ value: c.id, label: `#${c.name}` }))}
                />
              </div>
            </FormField>
            <div className="flex flex-wrap gap-2">
              <FormButton type="button" disabled={!s.channel} pending={busy === 'test'} onClick={() => void test()}>{t('test')}</FormButton>
              <button type="button" className={btnGhost} disabled={busy !== null} onClick={() => setAsking(true)}>{t('disconnect')}</button>
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        variant="danger"
        title={t('disconnect')}
        message={t('disconnectMessage')}
        confirmLabel={t('disconnect')}
        onClose={yes => {
          setAsking(false)
          if (yes) void save('disconnect', { method: 'DELETE' }, t('disconnected'))
        }}
      />
    </Card>
  )
}
