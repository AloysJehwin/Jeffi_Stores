'use client'

import { useState } from 'react'
import { Link2, RefreshCw, Unplug } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ActionButton, api, Badge, Card, FormButton, useActionToast } from '@/components/admin/kit'
import type { Tone } from '@/components/admin/kit/tones'
import type { EnquirySourceStatus, SourceTest } from '@/lib/enquiries/connection'
import { enquirySource, needsStore } from '@/lib/enquiries/sources'
import NewAddressDialog from './NewAddressDialog'
import SourceAddress from './SourceAddress'
import SourceHealth from './SourceHealth'
import SourceKeys, { type KeyValues } from './SourceKeys'
import { sourceSteps } from './words'

type State = 'off' | 'attention' | 'waiting' | 'on'

const TONE: Record<State, Tone> = { off: 'muted', attention: 'red', waiting: 'amber', on: 'green' }

const stateOf = (s: EnquirySourceStatus): State =>
  !s.connected ? 'off' : needsStore(s.problem?.code) ? 'attention' : s.lastPushAt || s.lastReadAt || s.counts.total ? 'on' : 'waiting'

const typedStart = (s: EnquirySourceStatus): KeyValues => Object.fromEntries(s.fields.map(f => [f.key, f.value ?? '']))

/** One site: how it is doing, what to do there, and the store's own access. */
export default function SourceCard({ s, canWrite, onChange }: { s: EnquirySourceStatus; canWrite: boolean; onChange: (next: EnquirySourceStatus) => void }) {
  const t = useTranslations('admin.customers')
  const tk = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const info = enquirySource(s.id)
  const source = info.name
  const [typed, setTyped] = useState<KeyValues>(() => typedStart(s))
  const [busy, setBusy] = useState('')
  const [test, setTest] = useState<SourceTest | null>(null)
  const [renewing, setRenewing] = useState(false)
  const state = stateOf(s)
  const label = { off: t('enquiries.setup.off'), attention: t('enquiries.setup.attention'), waiting: t('enquiries.setup.waiting'), on: t('enquiries.setup.on') }[state]

  const call = async (what: string, method: 'PUT' | 'POST' | 'DELETE', json?: unknown): Promise<boolean> => {
    setBusy(what)
    const r = await api<{ status?: EnquirySourceStatus; test?: SourceTest | null }>(`/api/admin/enquiries/sources/${s.id}`, { method, json }).catch(() => null)
    setBusy('')
    if (!r?.ok || !r.data.status) {
      toast.error(r?.data.error || tk('actions.failed'))
      return false
    }
    onChange(r.data.status)
    setTyped(typedStart(r.data.status))
    setTest(r.data.test ?? null)
    return true
  }

  const save = async () => {
    const fields = Object.fromEntries(Object.entries(typed).filter(([, v]) => v.trim()))
    if (await call('save', 'PUT', { fields })) toast.success(s.connected ? tc('status.saved') : t('enquiries.setup.connected', { source }))
  }
  const disconnect = async () => {
    if (await call('off', 'DELETE')) toast.success(t('enquiries.setup.disconnected', { source }))
  }
  const renew = async (keepOld: boolean) => {
    if (!(await call('address', 'POST', { action: 'new-address', keepOld }))) return
    setRenewing(false)
    toast.success(t('enquiries.setup.addressMade'))
  }

  const complete = s.fields.every(f => f.optional || f.set || typed[f.key]?.trim())
  const changed = s.fields.some(f => (typed[f.key] ?? '').trim() !== (f.value ?? ''))
  const keySet = s.fields.some(f => f.secret && f.set)
  const steps = (
    <ol className="list-decimal space-y-2 ps-5 text-sm text-foreground-secondary">
      {sourceSteps(t, s.id).map(step => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  )
  const site = info.sellerUrl && (
    <a href={info.sellerUrl} target="_blank" rel="noreferrer" className="relative hit-44 inline-block text-sm font-medium text-accent-600 hover:underline dark:text-accent-400">
      {t('enquiries.setup.openSite', { source })}
    </a>
  )

  return (
    <div id={`source-${s.id}`} className="scroll-mt-24">
      <Card title={source} hint={t(info.lineKey)} action={<Badge tone={TONE[state]}>{label}</Badge>}>
        <div className="space-y-5">
          {s.connected && <SourceHealth s={s} source={source} test={test} />}

          {!s.connected && (
            <div className="space-y-3">
              <p className="text-sm text-foreground-secondary">{t(info.needsKey)}</p>
              {info.push ? <p className="text-sm text-foreground-secondary">{t('enquiries.setup.getAddress', { source })}</p> : steps}
              {!info.push && site}
            </div>
          )}

          {s.connected && (
            <details open={state !== 'on'} className="rounded-lg border border-border-default px-4">
              <summary className="flex min-h-control cursor-pointer items-center py-2 text-sm font-medium text-foreground">{t('enquiries.setup.how', { source })}</summary>
              <div className="space-y-3 pb-4">
                {steps}
                {site}
              </div>
            </details>
          )}

          {s.address && <SourceAddress source={s.id} address={s.address} oldUntil={s.oldAddressUntil} />}

          {canWrite && s.fields.length > 0 && (s.connected || !info.push) && <SourceKeys source={s.id} fields={s.fields} typed={typed} onType={setTyped} />}

          {canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              {(!s.connected || (s.fields.length > 0 && changed)) && (
                <FormButton type="button" disabled={!complete || (!!busy && busy !== 'save')} pending={busy === 'save'} onClick={() => void save()}>
                  {s.connected ? tc('actions.save') : t('enquiries.setup.connect')}
                </FormButton>
              )}
              {keySet && <ActionButton action={{ label: t('enquiries.setup.testKey'), icon: RefreshCw, busy: busy === 'test', disabled: !!busy, onClick: async () => void (await call('test', 'POST', { action: 'test' })) }} />}
              {s.address && <ActionButton action={{ label: t('enquiries.setup.newAddress'), icon: Link2, disabled: !!busy, onClick: () => setRenewing(true) }} />}
              {s.connected && (
                <ActionButton
                  variant="danger"
                  action={{
                    label: t('enquiries.setup.disconnect'),
                    icon: Unplug,
                    danger: true,
                    disabled: !!busy,
                    onClick: disconnect,
                    confirm: { title: t('enquiries.setup.offTitle', { source }), message: t('enquiries.setup.offBody'), confirmLabel: t('enquiries.setup.disconnect'), variant: 'danger' },
                  }}
                />
              )}
            </div>
          )}
        </div>
      </Card>
      {renewing && <NewAddressDialog source={source} busy={busy === 'address'} onClose={() => setRenewing(false)} onMake={renew} />}
    </div>
  )
}
