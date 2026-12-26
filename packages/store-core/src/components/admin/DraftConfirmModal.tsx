'use client'

import { useState, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import CopySku from '@/components/ui/CopySku'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { timeAgo } from '@/lib/client/draft-lock-client'
import { useFocusTrap } from '@/components/admin/kit/dialog'

// Lock resource type for each entity route segment.
const LOCK_TYPE: Record<string, string> = {
  products: 'product',
  brands: 'brand',
  categories: 'category',
  coupons: 'coupon',
  'review-forms': 'review_form',
  suppliers: 'supplier',
}

interface HeldDraft {
  message: string
  ownerName: string | null
  startedAt: string | null
  canTakeOver: boolean
  /** Lock API of the held draft: a branch draft is locked by its own id, not the record's. */
  api: string
}

interface Props {
  productId: string
  productName: string
  productSku: string | null
  existingDraftId: string | null
  backUrl?: string
  apPrefix?: string
  entity?: string // API + route segment; defaults to 'products'
  onClose?: () => void // when provided, Cancel calls this instead of router.back()
}

export default function DraftConfirmModal({
  productId,
  productName,
  productSku,
  existingDraftId,
  backUrl,
  apPrefix = '',
  entity = 'products',
  onClose,
}: Props) {
  const router = useRouter()
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mounted, setMounted] = useState(false)
  // 423: someone else holds the draft.
  const [held, setHeld] = useState<HeldDraft | null>(null)
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState('')
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const lockType = LOCK_TYPE[entity] ?? entity
  const lockApi = `/api/admin/draft-locks/${lockType}/${productId}`
  const editUrl = `${apPrefix}/admin/${entity}/${productId}/edit${backUrl ? `?back=${encodeURIComponent(backUrl)}` : ''}`

  // Mount portal after hydration to avoid SSR/hydration mismatch
  useEffect(() => {
    setMounted(true)
  }, [])
  // A dialog to screen readers: named by its title, focus moved in and kept there, Escape leaves like Cancel.
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const subtitleId = useId()
  useFocusTrap(mounted, panel)

  async function createDraft() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/${entity}/${productId}/draft`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        // 409 = draft already exists — reload this same edit page to show the draft form
        if (res.status === 409) {
          router.push(editUrl)
          return
        }
        // 423 = someone else holds the draft: offer read-only, request access, or (owners) take over
        if (res.status === 423) {
          const api = data.lock?.resourceType && data.lock?.resourceId ? `/api/admin/draft-locks/${data.lock.resourceType}/${data.lock.resourceId}` : lockApi
          const st = await fetch(api, { cache: 'no-store' })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
          setHeld({
            message: data.error || t('drafts.confirm.heldByOther'),
            ownerName: data.lock?.ownerName ?? null,
            startedAt: data.lock?.startedAt ?? null,
            canTakeOver: !!st?.canTakeOver,
            api,
          })
          return
        }
        setError(data.error || t('drafts.confirm.createFailed'))
        return
      }
      // Draft created (or your existing one) — open it; without an id the edit page finds your draft.
      const qs = new URLSearchParams({ ...(backUrl ? { back: backUrl } : {}), ...(data.draftId ? { draft: data.draftId } : {}) }).toString()
      router.push(`${apPrefix}/admin/${entity}/${productId}/edit${qs ? `?${qs}` : ''}`)
    } catch {
      setError(tc('empty.error'))
    } finally {
      setLoading(false)
    }
  }

  async function lockAction(payload: Record<string, unknown>): Promise<boolean> {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(held?.api ?? lockApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || t('drafts.confirm.lockFailed'))
        return false
      }
      return true
    } catch {
      setError(tc('empty.error'))
      return false
    } finally {
      setLoading(false)
    }
  }

  async function requestAccess() {
    if (await lockAction({ action: 'request_access', message: note.trim() || undefined })) {
      setAsking(false)
      setNotice(t('drafts.confirm.asked', { name: held?.ownerName ?? t('drafts.confirm.theHolder') }))
    }
  }

  async function takeOver() {
    if (!reason.trim()) {
      setError(t('drafts.confirm.reasonRequired'))
      return
    }
    if (await lockAction({ action: 'takeover', reason: reason.trim() })) router.push(editUrl)
  }

  function goBack() {
    if (onClose) {
      onClose()
      return
    }
    if (backUrl) router.push(backUrl)
    else router.push(`${apPrefix}/admin/${entity}`)
  }

  if (!mounted) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={subtitleId}
      onKeyDown={e => {
        if (e.key !== 'Escape' || loading) return
        e.stopPropagation()
        goBack()
      }}
    >
      <div ref={panel} tabIndex={-1} className="bg-surface-elevated rounded-2xl shadow-2xl border border-border-default w-full max-w-md max-h-full overflow-y-auto p-6 max-md:p-4 outline-none">
        {/* Icon */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center shrink-0">
            <svg
              className="w-5 h-5 text-accent-600 dark:text-accent-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
              />
            </svg>
          </div>
          <div>
            <h2 id={titleId} className="text-base font-bold text-foreground">{t('drafts.confirm.title')}</h2>
            <p id={subtitleId} className="text-xs text-foreground-muted">{t('drafts.confirm.subtitle')}</p>
          </div>
        </div>

        {/* Product info */}
        <div className="bg-surface-secondary rounded-xl border border-border-default px-4 py-3 mb-5">
          <p className="text-sm font-semibold text-foreground leading-tight break-words">{productName || t('drafts.confirm.product')}</p>
          {productSku && (
            <p className="text-xs text-foreground-muted mt-1 [overflow-wrap:anywhere]">
              {t('drafts.confirm.sku', { sku: productSku })}
              {productSku && <CopySku sku={productSku} className="ms-1" />}
            </p>
          )}
          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-xs text-foreground-muted">
              {t('drafts.confirm.copyNotice')}
            </span>
          </div>
        </div>

        {/* Already has draft */}
        {existingDraftId && (
          <div className="mb-4 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            {t('drafts.confirm.alreadyExists')}
          </div>
        )}

        {held && (
          <div className="mb-4 break-words rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <p className="font-semibold">
              {t('drafts.confirm.draftBy', { name: held.ownerName ?? t('drafts.anotherAdmin') })}
              {held.startedAt ? ` · ${t('drafts.confirm.started', { ago: timeAgo(held.startedAt) })}` : ''}
            </p>
            <p className="mt-0.5">{t('drafts.confirm.readOnlyNotice', { message: held.message })}</p>
            {held.canTakeOver && (
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder={t('drafts.confirm.reasonPlaceholder')}
                rows={2}
                className="mt-2 w-full rounded-lg border border-border-default bg-surface px-2 py-1.5 text-xs text-foreground"
              />
            )}
            {notice && <p className="mt-1 font-semibold">{notice}</p>}
          </div>
        )}

        {error && (
          <div className="mb-4 break-words rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-400">
            {error}
          </div>
        )}

        <p className="text-sm text-foreground-secondary mb-5">
          {t('drafts.confirm.willBeSaved')}
        </p>

        {held ? (
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => router.push(editUrl)}
              disabled={loading}
              className="flex-1 control-md max-md:h-control whitespace-nowrap border border-border-default font-semibold text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-50"
            >
              {t('drafts.confirm.openReadOnly')}
            </button>
            <RequireWrite
              scope={`${lockType === 'review_form' ? 'review_forms' : lockType === 'supplier' ? 'inventory' : entity}:write`}
            >
              <button
                onClick={() => setAsking(a => !a)}
                aria-expanded={asking}
                disabled={loading || !!notice}
                className="flex-1 control-md max-md:h-control whitespace-nowrap border border-border-default font-semibold text-foreground hover:bg-surface-secondary transition-colors disabled:opacity-50"
              >
                {t('drafts.requestAccess')}
              </button>
              {held.canTakeOver && (
                <button
                  onClick={() => void takeOver()}
                  disabled={loading}
                  className="flex-1 control-md max-md:h-control whitespace-nowrap bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50"
                >
                  {t('drafts.takeOver')}
                </button>
              )}
              {asking && (
                <div className="w-full space-y-2">
                  <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    rows={3}
                    maxLength={500}
                    autoFocus
                    aria-label={t('drafts.confirm.noteLabel')}
                    placeholder={t('drafts.confirm.notePlaceholder')}
                    className="w-full resize-none rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-muted"
                  />
                  <div className="flex justify-end">
                    <button
                      onClick={() => void requestAccess()}
                      disabled={loading}
                      className="control-md whitespace-nowrap bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50"
                    >
                      {t('drafts.confirm.sendRequest')}
                    </button>
                  </div>
                </div>
              )}
            </RequireWrite>
          </div>
        ) : (
        <div className="flex flex-wrap gap-3">
          <button
            onClick={goBack}
            disabled={loading}
            className="flex-1 control-md max-md:h-control whitespace-nowrap border border-border-default font-semibold text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-50"
          >
            {tc('actions.cancel')}
          </button>
          <RequireWrite scope="orders:write">
            <button
                onClick={existingDraftId ? () => router.push(editUrl) : createDraft}
              disabled={loading}
              className="flex-1 control-md max-md:h-control whitespace-nowrap bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-50"
            >
              {loading ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  {t('drafts.confirm.creating')}
                </>
              ) : existingDraftId ? (
                t('drafts.confirm.editDraft')
              ) : (
                t('drafts.confirm.createAndEdit')
              )}
            </button>
          </RequireWrite>
        </div>
        )}
      </div>
    </div>,
    document.body
  )
}
