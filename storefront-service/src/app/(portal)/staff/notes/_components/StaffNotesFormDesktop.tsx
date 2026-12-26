'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { NOTE_TAGS } from '@/lib/shared/customer-notes-shared'
import AdminSelect from '@/components/admin/AdminSelect'
import NoteAttachments from '@/components/admin/NoteAttachments'
import StaffQrScanner from './StaffQrScanner'
import StaffCustomerPicker from './StaffCustomerPicker'
import StaffAttachmentsPicker from './StaffAttachmentsPicker'
import StaffNoteSaved from './StaffNoteSaved'
import type { StaffNoteDraft } from '@storefront/app/(portal)/staff/notes/_lib/useStaffNoteDraft'

// phone-controls: keep (the input adds max-md:h-control; the textarea shares it)
const inputClass =
  'w-full px-4 py-2.5 border border-border-secondary rounded-xl bg-surface text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent'

const NOTE_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
}

// Laptop layout: two columns using the full width - customer, order and attachments on the left,
// the note itself plus that customer's recent notes on the right.
export default function StaffNotesFormDesktop({
  d,
  staff,
}: {
  d: StaffNoteDraft
  staff: { email: string; name: string | null }
}) {
  const t = useTranslations('portal.staffNotes')
  const f = useStoreFormatters()
  return (
    <div>
      {d.scanning && <StaffQrScanner onResult={d.onScanResult} onClose={() => d.setScanning(false)} />}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t('title')}</h1>
          <p className="text-xs text-foreground-muted mt-1">{t('signedInAs', { name: staff.name || staff.email })}</p>
        </div>
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-5 md:gap-8">
        <div className="space-y-6 md:col-span-3">
          <section className="rounded-2xl border border-border-default bg-surface-elevated p-5">
            <label className="block text-sm font-medium mb-2">{t('customer')}</label>
            <StaffCustomerPicker d={d} autoFocus />
            {d.customer && d.orders.length > 0 && (
              <div className="mt-4">
                <AdminSelect
                  label={t('linkOrder')}
                  value={d.orderId}
                  onChange={d.setOrderId}
                  options={d.orderOptions}
                />
              </div>
            )}
          </section>
          <section className="rounded-2xl border border-border-default bg-surface-elevated p-5">
            <StaffAttachmentsPicker d={d} layout="desktop" />
          </section>
        </div>

        <div className="space-y-6 md:col-span-2">
          <section className="rounded-2xl border border-border-default bg-surface-elevated p-5">
            {d.done ? (
              <StaffNoteSaved d={d} wide />
            ) : (
              <div className="space-y-3">
                <input
                  value={d.title}
                  onChange={e => d.setTitle(e.target.value)}
                  placeholder={t('titlePlaceholder')}
                  className={`${inputClass} max-md:h-control`}
                  maxLength={200}
                />
                <textarea
                  value={d.body}
                  onChange={e => d.setBody(e.target.value)}
                  rows={6}
                  placeholder={t('bodyPlaceholder')}
                  className={inputClass}
                  maxLength={2000}
                />
                <div className="flex flex-wrap gap-1.5 max-md:gap-y-2.5">
                  {NOTE_TAGS.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => d.toggleTag(tag)}
                      className={`px-2.5 py-1 max-md:relative max-md:hit-44 rounded-full text-xs font-medium border ${d.tags.includes(tag) ? 'bg-accent-500 text-white border-accent-500' : 'bg-surface border-border-secondary text-foreground-secondary'}`}
                    >
                      {d.tagLabel(tag)}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={d.shared}
                    onChange={e => d.setShared(e.target.checked)}
                    className="rounded"
                  />
                  {t('share')}
                </label>
                {d.error && <p className="text-sm text-red-600">{d.error}</p>}
                <button
                  type="button"
                  onClick={d.submit}
                  disabled={d.submitting || !d.canSubmit}
                  className="w-full py-2.5 max-md:py-2 max-md:min-h-control rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold text-sm disabled:opacity-50"
                >
                  {d.submitting ? t('saving') : t('save')}
                </button>
              </div>
            )}
          </section>

          {d.customer && (
            <section className="rounded-2xl border border-border-default bg-surface-elevated p-5">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
                {t('recent', { name: d.customer.name })}
              </h2>
              {d.recentNotes.length === 0 ? (
                <p className="text-sm text-foreground-muted mt-3">{t('noNotes')}</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {d.recentNotes.slice(0, 8).map(n => (
                    <li key={n.id} className="border border-border-default rounded-lg p-3">
                      {n.title && <p className="text-sm font-semibold">{n.title}</p>}
                      {n.body && <p className="text-sm text-foreground-secondary whitespace-pre-wrap">{n.body}</p>}
                      <NoteAttachments attachments={n.attachments} size="sm" />
                      <p className="text-[11px] text-foreground-muted mt-2">
                        {n.adminUsername ? `${n.adminUsername} · ` : ''}
                        {f.date(n.createdAt, NOTE_TIME)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
