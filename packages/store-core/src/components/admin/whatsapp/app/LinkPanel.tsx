'use client'

import { MessageCircle, QrCode, ShieldCheck, Smartphone } from 'lucide-react'
import { Banner, btnPrimary, inputCls } from '@/components/admin/kit'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import type { WaMe } from './context'
import { useEmbeddedSignup, type SignupMode } from './useEmbeddedSignup'

const STEPS = [
  { icon: Smartphone, title: 'Pick your number', text: 'Keep the one in your WhatsApp Business app, or use a number that is not on WhatsApp yet.' },
  { icon: QrCode, title: 'Approve in the Meta window', text: 'A Meta window opens: sign in, choose your business, then scan a QR code or confirm an OTP.' },
  { icon: ShieldCheck, title: 'Start chatting', text: 'Your chats, templates and customers appear here. Meta bills WhatsApp conversations to your own account.' },
]

/** The page's first screen when no number is linked: explains the one-minute flow and starts Meta's Embedded Signup. */
export default function LinkPanel({ connection, me, onLinked }: { connection: WhatsAppConnection; me: WaMe; onLinked: (c: WhatsAppConnection) => void }) {
  const manage = me.isOwner && me.canWrite && connection.canManage
  const { mode, setMode, pin, setPin, busy, notice, start, cancel } = useEmbeddedSignup(connection, onLinked)

  const choice = (m: SignupMode, title: string, text: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      disabled={!manage || !!busy}
      aria-pressed={mode === m}
      className={`min-w-0 rounded-xl border px-4 py-3 text-left text-sm transition-colors disabled:opacity-60 ${mode === m ? 'border-primary-500 bg-primary-500/5 ring-1 ring-primary-500/40' : 'border-border-default hover:bg-surface-secondary'}`}
    >
      <span className="block font-medium text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-foreground-muted">{text}</span>
    </button>
  )

  return (
    <div className="h-full overflow-y-auto bg-surface-secondary p-4 sm:p-8">
      <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border-default bg-surface-elevated p-5 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-400">
            <MessageCircle className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground">Link your WhatsApp</h1>
            <p className="text-sm text-foreground-muted">Chat with customers and suppliers from your own number, right here. Takes about a minute.</p>
          </div>
        </div>

        <ol className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="min-w-0 rounded-xl bg-surface-secondary p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground-secondary">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-elevated text-[11px]">{i + 1}</span>
                <Icon className="h-3.5 w-3.5" />
              </div>
              <p className="mt-2 text-sm font-medium text-foreground">{title}</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{text}</p>
            </li>
          ))}
        </ol>

        {!connection.configured ? (
          <div className="mt-6 rounded-xl border border-border-default p-4">
            <p className="text-sm text-foreground">WhatsApp linking isn&apos;t set up on this platform yet.</p>
            <p className="mt-1 text-xs text-foreground-muted">Customer messages keep going through the number assigned to your store until it is.</p>
            {me.isOwner && connection.missing.length > 0 && (
              <div className="mt-3 min-w-0 text-xs text-foreground-muted">
                <p>Missing settings:</p>
                <ul className="mt-1 flex min-w-0 flex-wrap gap-1.5">
                  {connection.missing.map(k => (
                    <li key={k} className="min-w-0 max-w-full">
                      <code className="block rounded bg-surface-secondary px-1 py-0.5 font-mono [overflow-wrap:anywhere]">{k}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6">
            {connection.otherProvider && (
              <div className="mb-4">
                <Banner ok={false}>
                  Your store sends customer messages from {connection.otherProvider.number} (the number assigned to your store). Linking your own number replaces it for customer messages.
                </Banner>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {choice('coexistence', 'Keep using the WhatsApp Business app', 'Scan a QR code in the app. You can still chat on your phone, and this page shows both.')}
              {choice('cloud', "Use a number that isn't on WhatsApp", 'Verified by OTP. The number moves to the WhatsApp Cloud API: chat from here only.')}
            </div>
            {mode === 'cloud' && (
              <div className="mt-3 max-w-xs">
                <label className="block text-xs text-foreground-muted" htmlFor="wa-pin">Choose a 6-digit PIN</label>
                <input id="wa-pin" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" maxLength={6} value={pin} disabled={!manage || !!busy} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
                <p className="mt-1 text-xs text-foreground-muted">Protects the number from being registered elsewhere. Keep it safe.</p>
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" className={`${btnPrimary} !px-5`} disabled={!manage || !!busy} onClick={start}>
                {busy === 'opening' ? 'Waiting for WhatsApp…' : busy === 'saving' ? 'Linking…' : 'Link WhatsApp'}
              </button>
              {busy === 'opening' && (
                <button type="button" className="text-sm font-medium text-foreground-muted hover:text-foreground" onClick={cancel}>
                  Cancel
                </button>
              )}
              {!manage && <span className="text-xs text-foreground-muted">Only the store owner can link a number.</span>}
            </div>
            {busy === 'opening' && (
              <p className="mt-3 text-xs text-foreground-muted">
                A Meta window is open: continue there, choose your business and number, then {mode === 'coexistence' ? 'scan the QR code with the WhatsApp Business app' : 'confirm the OTP'}. Can&apos;t see it? It may be behind this window. Closed it? Press Cancel and start again.
              </p>
            )}
            {busy === 'saving' && <p className="mt-3 text-xs text-foreground-muted">Checking the account, registering the number and submitting your message templates. This takes a moment.</p>}
            {notice && <div className="mt-3"><Banner ok={notice.ok}>{notice.text}</Banner></div>}
          </div>
        )}
      </div>
    </div>
  )
}
