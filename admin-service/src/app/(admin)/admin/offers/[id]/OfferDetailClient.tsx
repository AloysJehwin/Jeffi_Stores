'use client'

import { useState, useCallback, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Rocket } from 'lucide-react'
import { Badge, DetailHeader, DraftLockBanner, FormButton, FormFooter, LockedFieldset, PageBody, StatusBadge, fieldInputCls, stickyAboveFooter } from '@/components/admin/kit'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import { useRouter } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import Toggle from '@/components/ui/Toggle'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import DatePicker from '@/components/ui/DatePicker'
import OfferProductPicker, { type AssignOption } from '@/components/admin/OffersProductPicker'
import { useEditSession } from '@/hooks/useEditSession'
import type { ProductOffer } from '@/lib/catalog/product-offers-shared'
import { useDraftLock } from '@/hooks/useDraftLock'
import { lockHeaders, type DraftLockState } from '@/lib/client/draft-lock-client'
import type { MergeConflict } from '@/lib/admin/draft-merge'
import MergeDialog from '@/components/admin/drafts/MergeDialog'
import { ChangeLog } from '@/components/admin/change-log'

function toDateInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function fromDateInput(value: string, endOfDay: boolean): string | null {
  if (!value) return null
  const [y, m, d] = value.split('-').map(Number)
  const local = endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d)
  return local.toISOString()
}

const INPUT_CLASS = fieldInputCls

export default function OfferDetailClient({
  offer,
  backHref,
  categoryOptions,
  brandOptions,
  initialLock,
  draftId = null,
  draftTitle,
  draftCount = 0,
  actions,
  notices,
  translations,
}: {
  offer: ProductOffer
  backHref: string
  categoryOptions: AssignOption[]
  brandOptions: AssignOption[]
  initialLock?: DraftLockState | null
  /** The draft being edited (lock and session key); without one the page is read-only. */
  draftId?: string | null
  draftTitle?: string | null
  draftCount?: number
  actions?: ReactNode
  notices?: ReactNode
  /** The offer's Translations panel, on its own tab. */
  translations?: ReactNode
}) {
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('coupons:write')
  const [title, setTitle] = useState(offer.title)
  const [savedTitle, setSavedTitle] = useState(offer.title)
  const [startsAt, setStartsAt] = useState<string | null>(offer.starts_at)
  const [endsAt, setEndsAt] = useState<string | null>(offer.ends_at)
  const [isActive, setIsActive] = useState(offer.is_active)
  // A server refresh updates each field the admin hasn't changed here.
  const [seen, setSeen] = useState(offer)
  if (seen !== offer) {
    setSeen(offer)
    if (title === seen.title) setTitle(offer.title)
    if (savedTitle === seen.title) setSavedTitle(offer.title)
    if (startsAt === seen.starts_at) setStartsAt(offer.starts_at)
    if (endsAt === seen.ends_at) setEndsAt(offer.ends_at)
    if (isActive === seen.is_active) setIsActive(offer.is_active)
  }
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [pickerKey, setPickerKey] = useState(0)
  const [conflicts, setConflicts] = useState<MergeConflict[] | null>(null)

  const lock = useDraftLock({ resourceType: 'offer', resourceId: draftId, initial: initialLock })
  const readOnly = !draftId || lock.readOnly
  const publishPath = `/api/admin/product-offers/${offer.id}/publish?draft=${draftId}`
  const edit = useEditSession({
    resourceType: 'offer',
    resourceId: draftId,
    lock,
    onCancelled: () => {
      // Reset local state + remount picker so it re-fetches the restored live rows.
      setTitle(offer.title)
      setSavedTitle(offer.title)
      setStartsAt(offer.starts_at)
      setEndsAt(offer.ends_at)
      setIsActive(offer.is_active)
      setPickerKey(k => k + 1)
      router.push(backHref)
    },
  })

  const save = useCallback(
    async (patch: Record<string, unknown>): Promise<boolean> => {
      if (!draftId) return false
      setSaving(true)
      try {
        const res = await fetch(`/api/admin/product-offers/${offer.id}?draft=${draftId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('offer', draftId) },
          credentials: 'include',
          body: JSON.stringify(patch),
        })
        if (res.status === 423) {
          const body = await res.json().catch(() => ({}))
          showToast(body.error || t('offers.detail.lockedByOther'), 'error')
          lock.markLocked(patch)
          return false
        }
        if (!res.ok) showToast(t('offers.detail.saveFailed'), 'error')
        return res.ok
      } catch {
        showToast(t('offers.detail.saveFailed'), 'error')
        return false
      } finally {
        setSaving(false)
      }
    },
    [offer.id, draftId, showToast, lock, t]
  )

  async function commitTitle(value = title) {
    const next = value.trim()
    if (!next) {
      setTitle(savedTitle)
      return
    }
    if (next === savedTitle) return
    if (await save({ title: next })) setSavedTitle(next)
  }

  async function publish() {
    setPublishing(true)
    try {
      const res = await fetch(publishPath, {
        method: 'POST',
        credentials: 'include',
        headers: lockHeaders('offer', draftId),
      })
      if (!res.ok) {
        if (res.status === 423) lock.markLocked()
        const body = await res.json().catch(() => ({}))
        // Someone published overlapping edits since this draft started: pick per field.
        if (res.status === 409 && body.code === 'DRAFT_CONFLICT') {
          setConflicts(body.conflicts ?? [])
          return
        }
        showToast(body.error || t('offers.detail.publishFailed'), 'error')
        return
      }
      showToast(t('offers.detail.published'), 'success')
      router.push(ap(`/admin/offers/${offer.id}/view`))
    } catch {
      showToast(t('offers.detail.publishFailed'), 'error')
    } finally {
      setPublishing(false)
    }
  }

  async function discardDraft() {
    const ok = await confirm({
      title: t('offers.detail.discardTitle'),
      message: t('offers.detail.discardMessage'),
      confirmLabel: t('offers.detail.discard'),
      cancelLabel: t('offers.detail.keep'),
      variant: 'danger',
    })
    if (ok && (await lock.discard())) router.push(ap(`/admin/offers/${offer.id}/view`))
  }

  const autosaveStatus = saving ? 'saving' : 'saved'

  return (
    <PageBody>
      <DetailHeader
        back={{ href: backHref, label: t('offers.title') }}
        title={`${title || t('offers.untitled')}${draftTitle ? ` · ${draftTitle}` : ''}`}
        status={
          <>
            <StatusBadge status={String(isActive)} map={{ true: { label: tc('status.active'), tone: 'green' }, false: { label: t('offers.paused'), tone: 'muted' } }} />
            {draftId ? (
              <Badge tone="amber">{t('offers.detail.draft')}</Badge>
            ) : (
              draftCount > 0 && <Badge tone="amber">{draftCount === 1 ? t('offers.detail.draftPending') : t('offers.detail.draftCount', { count: draftCount })}</Badge>
            )}
          </>
        }
        actions={actions}
      />

      {notices}
      {draftId && <DraftLockBanner lock={lock} scope="coupons:write" />}
      <RecordTabs translations={translations}>
        <LockedFieldset readOnly={readOnly} className="contents">
          <div className="grid grid-cols-1 gap-6 max-md:gap-4 xl:grid-cols-[360px_minmax(0,1fr)] items-start">
            {/* Stays in view beside the product picker; the columns only sit side by side from xl. */}
            <div
              className="space-y-4 min-w-0 admin-sticky-pane max-xl:!static max-xl:!max-h-none max-xl:!overflow-visible"
              style={canWrite && draftId ? stickyAboveFooter : undefined}
            >
              <div className="space-y-5 max-md:space-y-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('offers.detail.details')}</h2>

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('offers.detail.titleLabel')}</label>
                  <AIEnrichButton
                    fieldLabel="Offer title"
                    value={title}
                    onChange={v => {
                      setTitle(v)
                      void commitTitle(v)
                    }}
                    scope="coupons:write"
                    maxLength={255}
                    context="Headline of a storefront offer card; keep it short and punchy."
                  >
                    <input
                      type="text"
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      onBlur={() => commitTitle()}
                      maxLength={255}
                      disabled={!canWrite}
                      className={`${INPUT_CLASS} pe-8`}
                    />
                  </AIEnrichButton>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('offers.detail.launchDate')}</label>
                    <DatePicker
                      className="w-full"
                      value={toDateInput(startsAt)}
                      onChange={d => {
                        const v = fromDateInput(d, false)
                        setStartsAt(v)
                        save({ startsAt: v })
                      }}
                      max={toDateInput(endsAt) || undefined}
                      clearable
                      placeholder={t('offers.detail.noDate')}
                      disabled={!canWrite}
                      triggerClassName={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('offers.detail.endDate')}</label>
                    <DatePicker
                      className="w-full"
                      value={toDateInput(endsAt)}
                      onChange={d => {
                        const v = fromDateInput(d, true)
                        setEndsAt(v)
                        save({ endsAt: v })
                      }}
                      min={toDateInput(startsAt) || undefined}
                      clearable
                      placeholder={t('offers.detail.noDate')}
                      disabled={!canWrite}
                      triggerClassName={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-surface px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-foreground">{isActive ? tc('status.active') : t('offers.paused')}</p>
                    <p className="text-[11px] text-foreground-muted">
                      {isActive ? t('offers.detail.activeHint') : t('offers.detail.pausedHint')}
                    </p>
                  </div>
                  <Toggle
                    checked={isActive}
                    disabled={!canWrite}
                    onChange={next => {
                      setIsActive(next)
                      save({ isActive: next })
                    }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
                <p className="text-sm text-foreground">
                  {t.rich('offers.detail.cardLink', {
                    link: chunks => (
                      <Link
                        href={ap('/admin/settings/homepage')}
                        className="font-medium text-accent-500 hover:underline"
                      >
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              </div>

              <ChangeLog kind="offer" id={offer.id} variant="compact" version={offer.updated_at} />
            </div>

            <div className="min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <OfferProductPicker
                key={pickerKey}
                offerId={offer.id}
                draftId={draftId}
                canWrite={canWrite && !readOnly}
                categoryOptions={categoryOptions}
                brandOptions={brandOptions}
              />
            </div>
          </div>
        </LockedFieldset>
      </RecordTabs>

      {canWrite && draftId && (
        <FormFooter
          lock={lock}
          cancelHref={lock.readOnly ? backHref : undefined}
          autosave={autosaveStatus}
          cancel={async () => {
            await edit.cancel()
          }}
          cancelLabel={tc('actions.cancel')}
          discard={lock.canDiscard ? discardDraft : undefined}
        >
          <FormButton type="button" icon={Rocket} onClick={publish} disabled={publishing || edit.status === 'closing' || edit.status === 'closed'}>
            {publishing ? t('offers.detail.publishing') : t('offers.detail.publish')}
          </FormButton>
        </FormFooter>
      )}
      {conflicts && (
        <MergeDialog
          open
          conflicts={conflicts}
          publishPath={publishPath}
          onClose={() => setConflicts(null)}
          onDone={() => {
            setConflicts(null)
            showToast(t('offers.detail.published'), 'success')
            router.push(ap(`/admin/offers/${offer.id}/view`))
          }}
        />
      )}
    </PageBody>
  )
}
