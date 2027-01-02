'use client'

import { useTranslations } from 'next-intl'
import { NOTE_TAGS } from '@/lib/shared/customer-notes-shared'
import AdminSelect from '@/components/admin/AdminSelect'
import StaffQrScanner from './StaffQrScanner'
import StaffCustomerPicker from './StaffCustomerPicker'
import StaffAttachmentsPicker from './StaffAttachmentsPicker'
import StaffNoteSaved from './StaffNoteSaved'
import type { StaffNoteDraft } from '@storefront/app/(portal)/staff/notes/_lib/useStaffNoteDraft'

const inputClass =
  'w-full px-4 py-3 border border-border-secondary rounded-xl bg-surface text-foreground text-[16px] placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent'

// Phone layout: one column, camera-first, sticky Save at the bottom.
export default function StaffNotesFormMobile({
  d,
  staff,
}: {
  d: StaffNoteDraft
  staff: { email: string; name: string | null }
}) {
  const t = useTranslations('portal.staffNotes')
  if (d.done) return <StaffNoteSaved d={d} />
  // Room for the fixed Save bar's safe-area inset; PortalShell's pb-28 covers the bar itself.
  return (
    <div className="pb-[env(safe-area-inset-bottom,0px)]">
      {d.scanning && <StaffQrScanner onResult={d.onScanResult} onClose={() => d.setScanning(false)} />}
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-xs text-foreground-muted mt-1">{t('signedInAs', { name: staff.name || staff.email })}</p>

      <section className="mt-6">
        <label className="block text-sm font-medium mb-1.5">{t('customer')}</label>
        <StaffCustomerPicker d={d} autoFocus />
      </section>

      {d.customer && d.orders.length > 0 && (
        <section className="mt-5">
          <AdminSelect
            label={t('linkOrder')}
            value={d.orderId}
            onChange={d.setOrderId}
            options={d.orderOptions}
          />
        </section>
      )}

      <section className="mt-5">
        <StaffAttachmentsPicker d={d} layout="mobile" />
      </section>

      <section className="mt-5 space-y-3">
        <input
          value={d.title}
          onChange={e => d.setTitle(e.target.value)}
          placeholder={t('titlePlaceholder')}
          className={inputClass}
          maxLength={200}
        />
        <textarea
          value={d.body}
          onChange={e => d.setBody(e.target.value)}
          rows={3}
          placeholder={t('bodyPlaceholder')}
          className={inputClass}
          maxLength={2000}
        />
        <div className="flex flex-wrap gap-2">
          {NOTE_TAGS.map(tag => (
            <button
              key={tag}
              type="button"
              onClick={() => d.toggleTag(tag)}
              className={`min-h-11 max-md:min-h-control px-3 py-1.5 rounded-full text-xs font-medium border ${d.tags.includes(tag) ? 'bg-accent-500 text-white border-accent-500' : 'bg-surface border-border-secondary text-foreground-secondary'}`}
            >
              {d.tagLabel(tag)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-3 rounded-xl border border-border-default p-3 text-sm">
          <input
            type="checkbox"
            checked={d.shared}
            onChange={e => d.setShared(e.target.checked)}
            className="w-5 h-5 shrink-0 rounded"
          />
          <span>
            {t('share')}{' '}
            <span className="block text-xs text-foreground-muted">
              {t('shareHint')}
            </span>
          </span>
        </label>
      </section>

      {d.error && <p className="mt-4 text-sm text-red-600">{d.error}</p>}

      <div data-foot-bar="" className="fixed bottom-0 inset-x-0 z-40 px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-surface border-t border-border-default">
        <button
          type="button"
          onClick={d.submit}
          disabled={d.submitting || !d.canSubmit}
          className="w-full py-3.5 max-md:min-h-control rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold text-base disabled:opacity-50"
        >
          {d.submitting ? t('saving') : t('save')}
        </button>
      </div>
    </div>
  )
}
