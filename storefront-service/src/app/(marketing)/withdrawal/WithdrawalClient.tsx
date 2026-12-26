'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/contexts/AuthContext'

// Name, order and an email for the confirmation; which items only when not the whole order. No reason is asked.

type Fields = { name: string; order: string; items: string; email: string }
type Receipt = Fields & { received: string }

const LABEL = 'block text-xs font-medium text-foreground-secondary mb-1'
const INPUT =
  'ui-input w-full px-3 py-2 max-md:min-h-control border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500'

export default function WithdrawalClient() {
  const t = useTranslations('account')
  const locale = useLocale()
  const { user } = useAuth()
  const [form, setForm] = useState<Fields>({ name: '', order: '', items: '', email: '' })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)

  // A signed-in shopper's name and email, unless already typed.
  useEffect(() => {
    if (!user) return
    setForm(f => ({ ...f, name: f.name || [user.firstName, user.lastName].filter(Boolean).join(' '), email: f.email || user.email }))
  }, [user])

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSending(true)
    const sent = { name: form.name.trim(), order: form.order.trim(), items: form.items.trim(), email: form.email.trim() }
    try {
      const res = await fetch('/api/withdrawal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sent, locale }),
      })
      const data = res.ok ? await res.json().catch(() => null) : null
      if (data?.ok) setReceipt({ ...sent, received: data.received })
      else setError(t(res.status === 429 ? 'withdrawal.tooMany' : res.status === 400 ? 'withdrawal.invalid' : 'withdrawal.failed'))
    } catch {
      setError(t('withdrawal.failed'))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="bg-surface min-h-screen">
      <div className="container mx-auto max-w-xl px-4 py-6 sm:py-10">
        <h1 className="ui-heading text-2xl md:text-3xl font-bold text-secondary-500 dark:text-foreground mb-2">{t('withdrawal.title')}</h1>
        {receipt ? (
          <div role="status" className="mt-4 rounded-lg border border-border-default bg-surface-elevated p-4">
            <h2 className="text-lg font-semibold text-foreground">{t('withdrawal.doneTitle')}</h2>
            <p className="mt-1 text-sm text-foreground-secondary">{t('withdrawal.doneReceived', { received: receipt.received })}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-foreground-muted">{t('withdrawal.name')}</dt>
              <dd className="text-foreground break-words">{receipt.name}</dd>
              <dt className="text-foreground-muted">{t('withdrawal.order')}</dt>
              <dd className="text-foreground break-words">{receipt.order}</dd>
              <dt className="text-foreground-muted">{t('withdrawal.items')}</dt>
              <dd className="text-foreground break-words">{receipt.items || t('withdrawal.wholeOrder')}</dd>
              <dt className="text-foreground-muted">{t('withdrawal.email')}</dt>
              <dd className="text-foreground break-all">{receipt.email}</dd>
            </dl>
            <p className="mt-3 text-sm text-foreground-secondary">{t('withdrawal.doneEmail', { email: receipt.email })}</p>
            <p className="mt-1 text-sm text-foreground-secondary">{t('withdrawal.mail.next')}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-2 space-y-4">
            <p className="text-sm text-foreground-secondary">{t('withdrawal.intro')}</p>
            <div>
              <label htmlFor="withdrawal-name" className={LABEL}>{t('withdrawal.name')}</label>
              <input id="withdrawal-name" required maxLength={100} autoComplete="name" value={form.name} onChange={set('name')} className={INPUT} />
            </div>
            <div>
              <label htmlFor="withdrawal-order" className={LABEL}>{t('withdrawal.order')}</label>
              <input id="withdrawal-order" required maxLength={100} aria-describedby="withdrawal-order-hint" value={form.order} onChange={set('order')} className={INPUT} />
              <p id="withdrawal-order-hint" className="mt-1 text-xs text-foreground-muted">{t('withdrawal.orderHint')}</p>
            </div>
            <div>
              <label htmlFor="withdrawal-items" className={LABEL}>{t('withdrawal.items')}</label>
              <textarea id="withdrawal-items" rows={3} maxLength={1000} aria-describedby="withdrawal-items-hint" value={form.items} onChange={set('items')} className={INPUT} />
              <p id="withdrawal-items-hint" className="mt-1 text-xs text-foreground-muted">{t('withdrawal.itemsHint')}</p>
            </div>
            <div>
              <label htmlFor="withdrawal-email" className={LABEL}>{t('withdrawal.email')}</label>
              <input id="withdrawal-email" type="email" required maxLength={254} autoComplete="email" value={form.email} onChange={set('email')} className={INPUT} />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={sending}
              aria-busy={sending}
              className="ui-btn inline-flex items-center justify-center min-h-11 w-full sm:w-auto bg-primary-500 hover:bg-primary-600 disabled:opacity-60 text-white px-5 py-2 rounded-lg font-semibold text-sm transition-colors"
            >
              {t('withdrawal.submit')}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
