'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge, Banner, Card, Field, Fields, btnGhost, btnPrimary, inputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings, type WhatsAppConnection } from '@/lib/support/inbox-types'

// Settings > WhatsApp: connect the store's own number to the Meta Cloud API (Embedded Signup), its state, and the
// inbox AI settings. Only the store owner changes anything; everyone else with settings:read sees it read-only.

declare global {
  interface Window {
    FB?: any
    fbAsyncInit?: () => void
  }
}

type Mode = 'coexistence' | 'cloud'

const BASE = '/api/admin/settings/whatsapp'

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || `Request failed (HTTP ${res.status})`)
  return data as T
}

let fbLoad: Promise<any> | null = null
function loadFacebookSdk(appId: string, version: string): Promise<any> {
  if (fbLoad) return fbLoad
  fbLoad = new Promise((resolve, reject) => {
    const init = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version })
      resolve(window.FB)
    }
    if (window.FB) return init()
    window.fbAsyncInit = init
    const s = document.createElement('script')
    s.src = 'https://connect.facebook.net/en_US/sdk.js'
    s.async = true
    s.defer = true
    s.crossOrigin = 'anonymous'
    s.onerror = () => {
      fbLoad = null
      reject(new Error('Could not load the Facebook sign-in. Check your connection or ad blocker and try again.'))
    }
    document.body.appendChild(s)
  })
  return fbLoad
}

const STEP_LABEL: Record<string, string> = {
  PHONE_NUMBER_SETUP: 'adding the phone number',
  PHONE_NUMBER_VERIFICATION: 'verifying the phone number',
  BUSINESS_ACCOUNT_SELECTION: 'choosing the business account',
  BUSINESS_PORTFOLIO_SELECTION: 'choosing the business portfolio',
  PERMISSIONS: 'granting permissions',
  FINISH: 'the last step',
}

const qualityTone = (q: string | null): Tone => (q === 'GREEN' ? 'green' : q === 'YELLOW' ? 'amber' : q === 'RED' ? 'red' : 'muted')
const syncText = (v: string | null, noun: string) =>
  !v ? 'Not requested' : v === 'done' ? 'Imported' : v === 'requested' ? `Meta is sending ${noun}…` : v.startsWith('failed') ? `Could not request: ${v.slice(7).trim() || 'error'}` : v
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]

export default function WhatsAppSettingsPanel() {
  const toast = useActionToast()
  const canWrite = useCanWrite('settings')
  const [connection, setConnection] = useState<WhatsAppConnection | null>(null)
  const [settings, setSettings] = useState<InboxSettings>(DEFAULT_INBOX_SETTINGS)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await call<{ connection: WhatsAppConnection; settings: InboxSettings }>('', 'GET')
      setConnection(d.connection)
      setSettings(d.settings)
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load WhatsApp settings')
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  if (loadError) return <div className="p-4 sm:p-6"><Banner ok={false}>{loadError}</Banner></div>
  if (!connection) return <div className="p-4 sm:p-6 text-sm text-foreground-muted">Loading WhatsApp settings…</div>

  const manage = canWrite && connection.canManage
  return (
    <div className="p-4 sm:p-6 space-y-5">
      {!connection.configured ? (
        <NotConfigured connection={connection} />
      ) : connection.connected ? (
        <Connected connection={connection} manage={manage} onChange={setConnection} toast={toast} />
      ) : (
        <Connect connection={connection} manage={manage} onChange={setConnection} toast={toast} />
      )}
      <InboxAi settings={settings} manage={manage} onSaved={setSettings} toast={toast} />
    </div>
  )
}

type Toast = ReturnType<typeof useActionToast>

function NotConfigured({ connection }: { connection: WhatsAppConnection }) {
  return (
    <Card title="WhatsApp number" hint="Connect your own WhatsApp Business number to chat with customers from the inbox.">
      <p className="text-sm text-foreground">WhatsApp connect isn&apos;t set up on this platform yet.</p>
      <p className="mt-1 text-xs text-foreground-muted">Customer messages keep going through the number assigned to your store until it is.</p>
      {connection.missing.length > 0 && (
        <div className="mt-3 text-xs text-foreground-muted">
          Missing settings: {connection.missing.map(k => <code key={k} className="mr-1.5 rounded bg-surface-secondary px-1 py-0.5 font-mono">{k}</code>)}
        </div>
      )}
    </Card>
  )
}

function Connect({ connection, manage, onChange, toast }: { connection: WhatsAppConnection; manage: boolean; onChange: (c: WhatsAppConnection) => void; toast: Toast }) {
  const [mode, setMode] = useState<Mode>('coexistence')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState<null | 'opening' | 'saving'>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const code = useRef<string | null>(null)
  const ids = useRef<{ phoneNumberId?: string; wabaId?: string } | null>(null)
  const started = useRef<{ mode: Mode; pin: string } | null>(null)

  const finish = useCallback(async () => {
    if (!code.current || !ids.current || !started.current) return
    const { mode: m, pin: p } = started.current
    const body = { code: code.current, wabaId: ids.current.wabaId, phoneNumberId: ids.current.phoneNumberId, mode: m, ...(m === 'cloud' ? { pin: p } : {}) }
    code.current = null
    ids.current = null
    setBusy('saving')
    try {
      const d = await call<{ connection: WhatsAppConnection }>('/connect', 'POST', body)
      onChange(d.connection)
      toast.success('WhatsApp number connected.')
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Could not connect WhatsApp' })
    } finally {
      setBusy(null)
    }
  }, [onChange, toast])

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      let host = ''
      try {
        host = new URL(ev.origin).hostname
      } catch {
        return
      }
      if (!/(^|\.)facebook\.com$/.test(host)) return
      let d: any
      try {
        d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data
      } catch {
        return
      }
      if (d?.type !== 'WA_EMBEDDED_SIGNUP') return
      if (d.event === 'CANCEL') {
        const step = STEP_LABEL[d.data?.current_step] ?? d.data?.current_step
        setBusy(null)
        setNotice({ ok: false, text: step ? `Connecting was cancelled while ${step}. Start again when you are ready.` : 'Connecting was cancelled.' })
      } else if (d.event === 'ERROR') {
        setBusy(null)
        setNotice({ ok: false, text: d.data?.error_message || 'WhatsApp reported an error while connecting.' })
      } else if (d.event === 'FINISH' || d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' || d.event === 'FINISH_ONLY_WABA') {
        if (!d.data?.phone_number_id || !d.data?.waba_id) {
          setBusy(null)
          setNotice({ ok: false, text: 'No phone number was added to the WhatsApp account. Start again and add a number.' })
          return
        }
        ids.current = { phoneNumberId: String(d.data.phone_number_id), wabaId: String(d.data.waba_id) }
        void finish()
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [finish])

  const start = async () => {
    if (!connection.appId || !connection.configId) return
    if (mode === 'cloud' && !/^\d{6}$/.test(pin)) {
      setNotice({ ok: false, text: 'Choose a 6-digit PIN for this number first.' })
      return
    }
    setNotice(null)
    setBusy('opening')
    code.current = null
    ids.current = null
    started.current = { mode, pin }
    try {
      const FB = await loadFacebookSdk(connection.appId, connection.graphVersion)
      FB.login(
        (response: any) => {
          if (!response?.authResponse?.code) {
            setBusy(null)
            setNotice(prev => prev ?? { ok: false, text: 'Connecting was cancelled before WhatsApp shared the account.' })
            return
          }
          code.current = response.authResponse.code
          void finish()
        },
        {
          config_id: connection.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, ...(mode === 'coexistence' ? { featureType: 'whatsapp_business_app_onboarding' } : {}), sessionInfoVersion: '3' },
        }
      )
    } catch (e) {
      setBusy(null)
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Could not start connecting' })
    }
  }

  const choice = (m: Mode, title: string, text: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      disabled={!manage || !!busy}
      aria-pressed={mode === m}
      className={`min-w-0 rounded-lg border px-4 py-3 text-left text-sm transition-colors disabled:opacity-60 ${mode === m ? 'border-accent-500 bg-accent-500/5' : 'border-border-default hover:bg-surface-secondary'}`}
    >
      <span className="block font-medium text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-foreground-muted">{text}</span>
    </button>
  )

  return (
    <Card title="WhatsApp number" hint="Chat with customers from your own WhatsApp Business number. Meta bills WhatsApp conversations to your own account.">
      {connection.otherProvider && (
        <div className="mb-4">
          <Banner ok={false}>
            Your store sends customer messages from {connection.otherProvider.number} (the number assigned to your store). Connecting your own number replaces it for customer messages.
          </Banner>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {choice('coexistence', 'Keep using the WhatsApp Business app on this number', 'Scan a QR code in the app. You can still chat on your phone, and the inbox shows both.')}
        {choice('cloud', "Use a number that isn't on WhatsApp", 'The number moves to the WhatsApp Cloud API: chat from the inbox only.')}
      </div>
      {mode === 'cloud' && (
        <div className="mt-3 max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-pin">Two-step PIN (6 digits)</label>
          <input id="wa-pin" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" maxLength={6} value={pin} disabled={!manage || !!busy} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
          <p className="mt-1 text-xs text-foreground-muted">Protects the number from being registered elsewhere. Keep it safe.</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!manage || !!busy} onClick={start}>
          {busy === 'opening' ? 'Waiting for WhatsApp…' : busy === 'saving' ? 'Connecting…' : 'Connect WhatsApp'}
        </button>
        {!manage && <span className="text-xs text-foreground-muted">Only the store owner can connect a number.</span>}
      </div>
      {busy === 'saving' && <p className="mt-3 text-xs text-foreground-muted">Checking the account, registering the number and submitting your templates. This takes a moment.</p>}
      {notice && <div className="mt-3"><Banner ok={notice.ok}>{notice.text}</Banner></div>}
    </Card>
  )
}

function Connected({ connection, manage, onChange, toast }: { connection: WhatsAppConnection; manage: boolean; onChange: (c: WhatsAppConnection) => void; toast: Toast }) {
  const c = connection.connected!
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState<null | 'disconnect' | 'templates'>(null)

  const run = async (kind: 'disconnect' | 'templates') => {
    setBusy(kind)
    try {
      const d = await call<{ connection: WhatsAppConnection }>(kind === 'disconnect' ? '/connect' : '/templates', kind === 'disconnect' ? 'DELETE' : 'POST')
      onChange(d.connection)
      toast.success(kind === 'disconnect' ? 'WhatsApp number disconnected.' : 'Templates submitted. Meta reviews them, usually within minutes.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(null)
      setConfirming(false)
    }
  }

  return (
    <Card
      title="WhatsApp number"
      hint="Customers chat with you on this number."
      action={
        manage && !confirming ? (
          <button type="button" className={btnGhost} onClick={() => setConfirming(true)} disabled={!!busy}>Disconnect</button>
        ) : undefined
      }
    >
      <Fields cols={3}>
        <Field label="Number" value={c.number} />
        <Field label="Verified name" value={c.verifiedName} />
        <Field label="Quality" value={c.quality ? <Badge tone={qualityTone(c.quality)}>{c.quality.toLowerCase()}</Badge> : null} />
        <Field label="Mode" value={c.mode === 'coexistence' ? 'WhatsApp Business app + inbox' : 'Inbox only (Cloud API)'} />
        <Field label="Connected" value={fmtDate(c.connectedAt)} />
        <Field label="Status" value={c.status ? c.status.toLowerCase() : null} />
      </Fields>

      {confirming && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm">
          <p className="text-foreground">Disconnect {c.number}? Chats stay in the inbox, but new messages stop arriving here and your store goes back to the number assigned to it, if any.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="inline-flex h-control whitespace-nowrap items-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50" disabled={!!busy} onClick={() => run('disconnect')}>
              {busy === 'disconnect' ? 'Disconnecting…' : 'Yes, disconnect'}
            </button>
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </div>
      )}

      <div className="mt-5 border-t border-border-default pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-foreground">Message templates</h3>
            <p className="mt-0.5 text-xs text-foreground-muted">Needed to message customers after 24 hours of silence. Meta reviews each one.</p>
          </div>
          {manage && (
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => run('templates')}>
              {busy === 'templates' ? 'Submitting…' : 'Resubmit templates'}
            </button>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge tone="green">{c.templates.approved} approved</Badge>
          <Badge tone="amber">{c.templates.pending} pending</Badge>
          <Badge tone={c.templates.rejected ? 'red' : 'muted'}>{c.templates.rejected} rejected</Badge>
        </div>
      </div>

      {c.mode === 'coexistence' && (
        <div className="mt-5 border-t border-border-default pt-4">
          <Fields cols={2}>
            <Field label="Contacts from the WhatsApp Business app" value={syncText(c.sync.contacts, 'your contacts')} />
            <Field label="Chat history" value={syncText(c.sync.history, 'your chats')} hint="Meta allows importing history once, within a day of connecting." />
          </Fields>
        </div>
      )}
      {!manage && <p className="mt-4 text-xs text-foreground-muted">Only the store owner can change the WhatsApp connection.</p>}
    </Card>
  )
}

function InboxAi({ settings, manage, onSaved, toast }: { settings: InboxSettings; manage: boolean; onSaved: (s: InboxSettings) => void; toast: Toast }) {
  const [draft, setDraft] = useState(settings)
  const [pct, setPct] = useState(String(Math.round(settings.threshold * 100)))
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setDraft(settings)
    setPct(String(Math.round(settings.threshold * 100)))
  }, [settings])

  const hours = draft.hours
  const setHours = (h: InboxSettings['hours']) => setDraft(d => ({ ...d, hours: h }))
  const toggleDay = (day: number) => {
    if (!hours) return
    const days = hours.days.includes(day) ? hours.days.filter(d => d !== day) : [...hours.days, day]
    setHours({ ...hours, days: days.sort() })
  }
  const pctNum = Number(pct)
  const valid = Number.isFinite(pctNum) && pctNum >= 50 && pctNum <= 99 && (!hours || (hours.days.length > 0 && !!hours.start && !!hours.end)) && draft.followUpHours >= 0

  const save = async () => {
    setSaving(true)
    try {
      const d = await call<{ settings: InboxSettings }>('/inbox', 'PUT', { ...draft, threshold: pctNum / 100 })
      onSaved(d.settings)
      toast.success('Inbox AI settings saved.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Inbox AI" hint="The AI always suggests replies to staff. Automatic answers are optional.">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.autoReply} disabled={!manage} onChange={e => setDraft(d => ({ ...d, autoReply: e.target.checked }))} />
        <span className="min-w-0">
          <span className="block font-medium text-foreground">Answer simple questions automatically</span>
          <span className="block text-xs text-foreground-muted">Off by default. It only answers questions it is confident about and quotes prices straight from your catalog. Anything else waits for your team.</span>
        </span>
      </label>

      <div className={`mt-5 space-y-5 ${draft.autoReply ? '' : 'opacity-60'}`}>
        <div className="max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-threshold">Confidence needed to answer (50–99%)</label>
          <input id="wa-threshold" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={pct} disabled={!manage} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 2))} />
          <p className="mt-1 text-xs text-foreground-muted">Higher means fewer, safer automatic answers.</p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-4 w-4" checked={!!hours} disabled={!manage} onChange={e => setHours(e.target.checked ? DEFAULT_INBOX_SETTINGS.hours : null)} />
            Only answer during business hours (India time)
          </label>
          {hours && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
                {DAYS.map(([d, label]) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={hours.days.includes(d)}
                    disabled={!manage}
                    onClick={() => toggleDay(d)}
                    className={`h-8 min-w-12 rounded-full border px-3 text-xs font-medium disabled:opacity-60 ${hours.days.includes(d) ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <input type="time" aria-label="From" className={`${inputCls} w-auto`} value={hours.start} disabled={!manage} onChange={e => setHours({ ...hours, start: e.target.value })} />
                <span className="text-foreground-muted">to</span>
                <input type="time" aria-label="Until" className={`${inputCls} w-auto`} value={hours.end} disabled={!manage} onChange={e => setHours({ ...hours, end: e.target.value })} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 max-w-xs">
        <label className="block text-xs text-foreground-muted" htmlFor="wa-followup">Suggest a follow-up on unanswered quotations after (hours, 0 = off)</label>
        <input id="wa-followup" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={draft.followUpHours} disabled={!manage} onChange={e => setDraft(d => ({ ...d, followUpHours: Math.min(336, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!manage || saving || !valid} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        {!manage && <span className="text-xs text-foreground-muted">Only the store owner can change these.</span>}
      </div>
    </Card>
  )
}
