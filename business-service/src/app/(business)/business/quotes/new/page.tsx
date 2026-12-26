'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { bp } from '@/lib/shared/business-path'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import { useStoreCurrency } from '@/components/business/store-money'

interface RFQItem {
  description: string
  quantity: number
  unit: string
  requested_price: string
  notes: string
}

const emptyItem = (): RFQItem => ({ description: '', quantity: 1, unit: 'Nos', requested_price: '', notes: '' })

export default function NewRFQPage() {
  const t = useTranslations('business')
  const tc = useTranslations('common')
  const { symbol, read, typed } = useStoreCurrency()
  const router = useRouter()
  const [items, setItems] = useState<RFQItem[]>([emptyItem()])
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const updateItem = (i: number, field: keyof RFQItem, value: string | number) => {
    setItems(prev => prev.map((item, idx) => (idx === i ? { ...item, [field]: value } : item)))
  }

  const addItem = () => setItems(prev => [...prev, emptyItem()])
  const removeItem = (i: number) => setItems(prev => prev.filter((_, idx) => idx !== i))

  const handleSubmit = async () => {
    const validItems = items.filter(i => i.description.trim())
    if (validItems.length === 0) {
      setError(t('quotes.new.needItem'))
      return
    }
    const unread = validItems.find(i => i.requested_price.trim() && read(i.requested_price) === null)
    if (unread) {
      setError(t('quoteButton.badPrice', { item: unread.description.trim(), example: typed(1499.95) }))
      return
    }
    setError('')
    setSubmitting(true)
    const res = await fetch('/api/business/rfqs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notes,
        items: validItems.map((item, i) => ({
          description: item.description.trim(),
          quantity: Number(item.quantity) || 1,
          unit: item.unit,
          requested_price: read(item.requested_price),
          notes: item.notes.trim() || null,
          position: i,
        })),
      }),
    })
    const data = await res.json()
    if (res.ok) {
      router.push(bp('/business/quotes'))
    } else {
      setError(data.error || t('quotes.new.failed'))
      setSubmitting(false)
    }
  }

  return (
    <>
    {/* Phones get the back link from the mobile header; the trail shows from lg */}
    <BusinessAccountMobileHeader />
    <div className="container mx-auto px-4 py-4 sm:py-6">
    <div className="max-w-3xl space-y-5 max-md:space-y-4">
      <div className="hidden lg:flex items-center gap-2 text-sm text-foreground-secondary">
        <Link href={bp('/business/quotes')} className="text-accent-500 hover:text-accent-600 transition-colors">
          {t('quote.myQuotes')}
        </Link>
        <span>/</span>
        <span className="text-foreground">{t('quotes.new.crumb')}</span>
      </div>

      <h1 className="text-xl font-bold text-foreground">{t('quotes.new.title')}</h1>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-2 sm:py-4 border-b border-border-default flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('quotes.new.items')}</h2>
          <button
            type="button"
            onClick={addItem}
            className="min-h-11 md:min-h-0 -me-2 px-2 text-xs font-semibold text-accent-500 hover:text-accent-600 transition-colors"
          >
            {t('quotes.new.addItem')}
          </button>
        </div>

        <div className="divide-y divide-border-default">
          {items.map((item, i) => (
            <div key={i} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 min-h-11 sm:min-h-0">
                <span className="text-xs font-semibold text-foreground-muted">{t('quotes.new.itemNumber', { number: i + 1 })}</span>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeItem(i)}
                    className="min-h-11 md:min-h-0 -me-2 px-2 text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                  >
                    {tc('actions.remove')}
                  </button>
                )}
              </div>
              <div>
                <label htmlFor={`rfq-desc-${i}`} className="block text-xs font-medium text-foreground-secondary mb-1">{t('quotes.new.description')}</label>
                <input
                  id={`rfq-desc-${i}`}
                  type="text"
                  value={item.description}
                  onChange={e => updateItem(i, 'description', e.target.value)}
                  placeholder={t('quotes.new.descriptionPlaceholder')}
                  className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor={`rfq-qty-${i}`} className="block text-xs font-medium text-foreground-secondary mb-1">{t('quotes.new.quantity')}</label>
                  <input
                    id={`rfq-qty-${i}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={item.quantity}
                    onChange={e => updateItem(i, 'quantity', e.target.value)}
                    className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={`rfq-price-${i}`} className="block text-xs font-medium text-foreground-secondary mb-1">
                    {t.rich('quotes.new.targetPrice', { hint: chunks => <span className="text-foreground-muted font-normal">{chunks}</span>, currency: symbol })}
                  </label>
                  <input
                    id={`rfq-price-${i}`}
                    type="text"
                    inputMode="decimal"
                    value={item.requested_price}
                    onChange={e => updateItem(i, 'requested_price', e.target.value)}
                    placeholder={t('quotes.new.targetPlaceholder')}
                    className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    {t('quotes.new.maxDiscount')}
                  </p>
                </div>
              </div>
              <div>
                <label htmlFor={`rfq-notes-${i}`} className="block text-xs font-medium text-foreground-secondary mb-1">
                  {t.rich('quotes.new.notes', { hint: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                </label>
                <input
                  id={`rfq-notes-${i}`}
                  type="text"
                  value={item.notes}
                  onChange={e => updateItem(i, 'notes', e.target.value)}
                  placeholder={t('quotes.new.notesPlaceholder')}
                  className="ui-input w-full min-h-11 max-md:min-h-control px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
        <label htmlFor="rfq-overall-notes" className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-3">
          {t.rich('quotes.new.overallNotes', { hint: chunks => <span className="font-normal normal-case text-foreground-muted">{chunks}</span> })}
        </label>
        <textarea
          id="rfq-overall-notes"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          rows={3}
          placeholder={t('quotes.new.overallPlaceholder')}
          className="ui-input w-full px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 resize-none"
        />
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting}
          className="w-full sm:w-auto min-h-11 max-md:min-h-control justify-center px-6 py-2.5 max-md:py-2 bg-accent-500 text-white text-sm font-semibold rounded-lg hover:bg-accent-600 transition-colors disabled:opacity-60 flex items-center gap-2"
        >
          {submitting && (
            <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          )}
          {t('quotes.new.submit')}
        </button>
        <Link
          href={bp('/business/quotes')}
          className="w-full sm:w-auto min-h-11 max-md:min-h-control inline-flex items-center justify-center px-6 py-2.5 max-md:py-1.5 border border-border-default text-sm font-medium rounded-lg hover:bg-surface-secondary transition-colors"
        >
          {tc('actions.cancel')}
        </Link>
      </div>
    </div>
    </div>
    </>
  )
}
