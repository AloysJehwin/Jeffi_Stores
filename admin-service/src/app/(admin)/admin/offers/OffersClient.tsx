'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useToast } from '@/contexts/ToastContext'
import { EmptyState, badgeCls, fieldInputCls } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { Sk } from '@/components/admin/kit/skeleton'
import { BankOffersLoading } from './OffersLoading'
import { ExportButton } from '@/components/admin/export/ExportButton'
import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'

interface AdminOffer {
  id: string
  title: string
  methods: string[]
  issuers: string[]
  endsAt: string | null
  terms: string | null
  isVisible: boolean
  titleOverride: string | null
  displayOrder: number
  looksInternal: boolean
}

const NAMED_METHODS = ['card', 'emi', 'upi', 'netbanking', 'wallet']

function daysLeft(iso: string | null): number | null {
  if (!iso) return null
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000)
}

export default function OffersClient({ canWrite: canWriteProp }: { canWrite: boolean }) {
  const { showToast } = useToast()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const hasWriteScope = useCanWrite('coupons:write')
  const canWrite = canWriteProp && hasWriteScope
  const [offers, setOffers] = useState<AdminOffer[]>([])
  const [problem, setProblem] = useState<{ reason: string; detail: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [translating, setTranslating] = useState<string | null>(null)

  // Quiet after a change here: the offers shown stay until the new list lands.
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch('/api/admin/offers', { credentials: 'include' })
      if (!res.ok) throw new Error('failed')
      const d = await res.json()
      setOffers(d.offers || [])
      setProblem(d.problem ?? null)
    } catch {
      if (!quiet) showToast(t('offers.bank.loadFailed'), 'error')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [showToast, t])

  useEffect(() => {
    load()
  }, [load])

  async function patch(offerId: string, body: Record<string, unknown>) {
    setSaving(offerId)
    try {
      const res = await fetch('/api/admin/offers', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offerId, ...body }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(d.error || t('offers.bank.updateFailed'), 'error')
        return
      }
      showToast(t('offers.bank.updated'), 'success')
      await load(true)
    } catch {
      showToast(t('offers.bank.updateFailed'), 'error')
    } finally {
      setSaving(null)
    }
  }

  const visibleCount = offers.filter(o => o.isVisible).length

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-foreground">
            {t('offers.bank.intro')}
          </p>
          <ExportButton exportKey="offers.bank" />
        </div>
        {loading && !offers.length ? (
          <Sk className="mt-2 h-3 w-64" />
        ) : (
          <p className="text-xs text-foreground-muted mt-2">
            {problem
              ? t('offers.bank.readFailed')
              : t('offers.bank.summary', { active: offers.length, shown: visibleCount })}
          </p>
        )}
      </div>

      {loading && !offers.length && <BankOffersLoading />}

      {!loading && problem && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
            {problem.reason === 'test_mode'
              ? t('offers.bank.testMode')
              : problem.reason === 'no_keys'
                ? t('offers.bank.noKeys')
                : t('offers.bank.unreachable')}
          </p>
          <p className="[overflow-wrap:anywhere] text-xs text-foreground-secondary mt-1">{problem.detail}</p>
        </div>
      )}

      {!loading && !problem && offers.length === 0 && (
        <EmptyState title={t('offers.bank.empty')} />
      )}

      <div className="space-y-3">
        {offers.map(o => {
          const d = daysLeft(o.endsAt)
          const expiringSoon = d !== null && d < 30
          return (
            <div key={o.id} className="rounded-xl border border-border-default bg-surface-elevated p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-foreground break-words">
                      {o.titleOverride || o.title}
                    </span>
                    {o.titleOverride && (
                      <span className={badgeCls('muted')}>
                        {t('offers.bank.edited')}
                      </span>
                    )}
                    {o.looksInternal && (
                      <span className={badgeCls('amber')}>
                        {t('offers.bank.looksInternal')}
                      </span>
                    )}
                  </div>

                  {o.titleOverride && (
                    <div className="text-xs text-foreground-muted mt-1 break-words">{t('offers.bank.razorpayText', { title: o.title })}</div>
                  )}

                  <div className="flex items-center gap-3 mt-2 text-xs text-foreground-muted flex-wrap">
                    <span className="break-all font-mono">{o.id}</span>
                    {o.issuers.length > 0 && <span>{o.issuers.join(', ')}</span>}
                    {/* i18n-keys: admin.commerce.offers.bank.method.* */}
                    {o.methods.length > 0 && <span>{o.methods.map(m => (NAMED_METHODS.includes(m) ? t(`offers.bank.method.${m}`) : m)).join(' · ')}</span>}
                    {o.endsAt && (
                      <span className={expiringSoon ? 'text-amber-600 dark:text-amber-400' : ''}>
                        {d !== null && d >= 0
                          ? t('offers.bank.endsIn', { date: f.date(o.endsAt, { day: 'numeric', month: 'numeric', year: 'numeric' }), days: d })
                          : t('offers.bank.endsExpired', { date: f.date(o.endsAt, { day: 'numeric', month: 'numeric', year: 'numeric' }) })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-3">
                  {canWrite && (
                    <Toggle
                      checked={o.isVisible}
                      disabled={saving === o.id}
                      onChange={on => patch(o.id, { isVisible: on })}
                      label={o.isVisible ? t('offers.bank.shown') : t('offers.bank.hidden')}
                    />
                  )}
                </div>
              </div>

              {canWrite && (
                <div className="mt-3 pt-3 border-t border-border-default flex items-center gap-3 flex-wrap">
                  {editing === o.id ? (
                    <>
                      <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[16rem]">
                        <AIEnrichButton
                          fieldLabel="Payment offer wording"
                          value={draftTitle}
                          onChange={setDraftTitle}
                          scope="coupons:write"
                          maxLength={200}
                          write
                          context={`Storefront wording for a Razorpay payment offer. Razorpay's own text: "${o.title}".`}
                        >
                          <input
                            value={draftTitle}
                            onChange={e => setDraftTitle(e.target.value)}
                            placeholder={o.title}
                            maxLength={200}
                            className={`${fieldInputCls} w-full pe-8`}
                          />
                        </AIEnrichButton>
                      </div>
                      <button
                        onClick={() => {
                          patch(o.id, { titleOverride: draftTitle })
                          setEditing(null)
                        }}
                        className="control-md bg-accent-500 hover:bg-accent-600 text-white font-medium"
                      >
                        {tc('actions.save')}
                      </button>
                      <button
                        onClick={() => setEditing(null)}
                        className="control-md border border-border-default text-foreground hover:bg-surface-secondary"
                      >
                        {tc('actions.cancel')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setEditing(o.id)
                          setDraftTitle(o.titleOverride || '')
                        }}
                        className="text-sm text-accent-500 hover:underline"
                      >
                        {o.titleOverride ? t('offers.bank.editWording') : t('offers.bank.overrideWording')}
                      </button>
                      {o.titleOverride && (
                        <button
                          onClick={() => patch(o.id, { titleOverride: null })}
                          className="text-sm text-foreground-muted hover:text-foreground"
                        >
                          {t('offers.bank.reset')}
                        </button>
                      )}
                      {o.titleOverride && (
                        <button
                          onClick={() => setTranslating(translating === o.id ? null : o.id)}
                          className="text-sm text-foreground-muted hover:text-foreground"
                        >
                          {t('offers.bank.translations')}
                        </button>
                      )}
                      <label className="ms-auto flex items-center gap-2 text-xs text-foreground-muted">
                        {t('offers.bank.order')}
                        <input
                          type="number"
                          min={0}
                          max={999}
                          defaultValue={o.displayOrder}
                          onBlur={e => {
                            const v = Number(e.target.value)
                            if (v !== o.displayOrder) patch(o.id, { displayOrder: v })
                          }}
                          className={`${fieldInputCls} !w-20`}
                        />
                      </label>
                    </>
                  )}
                </div>
              )}

              {translating === o.id && o.titleOverride && (
                <div className="mt-3">
                  <TranslationsPanel entity="payment_offer" id={o.id} />
                </div>
              )}

              {o.terms && (
                <details className="mt-3">
                  <summary className="text-xs text-foreground-muted cursor-pointer">{t('offers.bank.terms')}</summary>
                  <p className="text-xs text-foreground-muted mt-2 whitespace-pre-wrap break-words">{o.terms}</p>
                </details>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
