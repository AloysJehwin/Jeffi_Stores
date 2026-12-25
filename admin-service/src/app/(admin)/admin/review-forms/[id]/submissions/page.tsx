'use client'

import { recordId } from '@/lib/admin/record-id'
import { use, useState, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { Check, Star, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ap } from '@/lib/shared/admin-path'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ListBusy, PageBody, PageHeader } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { SubmissionCardsLoading } from './SubmissionsLoading'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

interface CustomField {
  id: string
  label: string
  type: 'text' | 'textarea' | 'image' | 'rating'
  required: boolean
}

interface Submission {
  id: string
  email: string
  screenshot_url: string
  coupon_code: string | null
  status: 'pending' | 'approved' | 'rejected'
  submitted_at: string
  extra_fields: Record<string, string>
}

interface FormMeta {
  title: string
  custom_fields: CustomField[]
}

function StarDisplay({ value }: { value: number }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map(s => (
        <Star
          key={s}
          className={`w-3.5 h-3.5 ${s <= value ? 'text-amber-400 fill-amber-400' : 'text-border-default'}`}
        />
      ))}
    </div>
  )
}

export default function SubmissionsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const id = recordId(use(params).id)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [formMeta, setFormMeta] = useState<FormMeta | null>(null)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('')
  const [updating, setUpdating] = useState<string | null>(null)
  const confirm = useConfirm()

  // A live refresh reloads the same filter quietly (no skeleton).
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))
  const shownKey = useRef('')

  // A newer filter aborts the older request, so a late answer never replaces the newer list.
  useEffect(() => {
    const ac = new AbortController()
    const { signal } = ac
    const key = `${id}|${statusFilter}`
    if (shownKey.current !== key) setLoading(true)
    shownKey.current = key
    const qs = statusFilter ? `?status=${statusFilter}` : ''
    Promise.all([
      fetch(`/api/admin/review-forms/${id}/submissions${qs}`, { signal }),
      fetch(`/api/admin/review-forms/${id}`, { signal }),
    ])
      .then(async ([subsRes, formRes]) => {
        if (subsRes.ok) {
          const data = await subsRes.json()
          if (signal.aborted) return
          setSubmissions(data.submissions)
          setTotal(data.total)
        }
        if (formRes.ok) {
          const data = await formRes.json()
          if (signal.aborted) return
          setFormMeta({ title: data.form.title, custom_fields: data.form.custom_fields || [] })
        }
      })
      .catch(() => {})
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [id, statusFilter, liveTick])

  const updateStatus = async (submissionId: string, status: string) => {
    if (status === 'rejected' && !(await confirm({ title: t('reviewForms.review.rejectTitle'), message: t('reviewForms.review.rejectMessage'), confirmLabel: t('reviewForms.review.reject'), variant: 'danger' }))) return
    setUpdating(submissionId)
    const res = await fetch(`/api/admin/review-forms/${id}/submissions`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submissionId, status }),
    })
    if (res.ok) {
      setSubmissions(prev =>
        prev.map(s => (s.id === submissionId ? { ...s, status: status as Submission['status'] } : s))
      )
    }
    setUpdating(null)
  }

  const statusTone = (s: string) => (s === 'approved' ? 'green' : s === 'rejected' ? 'red' : 'amber')

  return (
    <PageBody>
      <PageHeader
        back={{ href: ap('/admin/review-forms'), label: t('reviewForms.title') }}
        title={formMeta?.title ? t('reviewForms.review.titleFor', { title: formMeta.title }) : t('reviewForms.submissions')}
        description={loading && !formMeta ? <Sk className="mt-1 h-3.5 w-16" /> : t('reviewForms.review.total', { count: String(total) })}
        actions={<ExportButton exportKey="review-forms.submissions" query={`form=${id}`} filters={statusFilter ? { status: [statusFilter] } : undefined} />}
      />

      <div className="flex h-control w-fit max-w-full gap-1 overflow-x-auto rounded-lg border border-border-default bg-surface-elevated p-0.5">
        {/* i18n-keys: admin.customers.reviewForms.review.status.* */}
        {['', 'pending', 'approved', 'rejected'].map(s => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`h-full rounded-md px-3 text-xs font-medium transition-colors ${statusFilter === s ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
          >
            {s === '' ? t('reviewForms.review.all') : t(`reviewForms.review.status.${s}`)}
          </button>
        ))}
      </div>

      <ListBusy busy={loading} dim={submissions.length > 0}>
      {loading && submissions.length === 0 ? (
        <SubmissionCardsLoading />
      ) : submissions.length === 0 ? (
        <div className="bg-surface-elevated rounded-xl border border-border-default p-8 text-center text-foreground-muted">
          {t('reviewForms.review.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {submissions.map(s => (
            <div key={s.id} className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
              <a
                href={s.screenshot_url}
                target="_blank"
                rel="noopener noreferrer"
                className="block relative aspect-video bg-surface-secondary overflow-hidden"
              >
                <Image src={s.screenshot_url} alt={t('reviewForms.review.screenshotAlt')} fill className="object-cover" unoptimized />
              </a>
              <div className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 font-medium text-sm truncate" title={s.email}><Ltr>{s.email}</Ltr></span>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className={badgeCls(statusTone(s.status))}>
                      {/* i18n-keys: admin.customers.reviewForms.review.statusInline.* */}
                      {t.has(`reviewForms.review.statusInline.${s.status}`) ? t(`reviewForms.review.statusInline.${s.status}`) : s.status}
                    </span>
                    {s.status === 'pending' && (
                      <RequireWrite scope="review_forms:write">
                        <IconButton size="sm" icon={Check} variant="accent" label={t('reviewForms.review.approve')} disabled={updating === s.id} onClick={() => updateStatus(s.id, 'approved')} />
                        <IconButton size="sm" icon={X} variant="danger" label={t('reviewForms.review.reject')} disabled={updating === s.id} onClick={() => updateStatus(s.id, 'rejected')} />
                      </RequireWrite>
                    )}
                  </div>
                </div>

                {s.coupon_code && (
                  <p className="text-xs text-foreground-secondary">
                    {t.rich('reviewForms.review.coupon', {
                      code: s.coupon_code,
                      b: chunks => <span className="font-mono font-bold text-accent-500">{chunks}</span>,
                    })}
                  </p>
                )}

                {formMeta?.custom_fields &&
                  formMeta.custom_fields.length > 0 &&
                  s.extra_fields &&
                  Object.keys(s.extra_fields).length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-border-default">
                      {formMeta.custom_fields.map(field => {
                        const val = s.extra_fields[field.id]
                        if (!val) return null
                        return (
                          <div key={field.id}>
                            <p className="text-xs text-foreground-muted">{field.label}</p>
                            {field.type === 'rating' ? (
                              <StarDisplay value={parseInt(val, 10)} />
                            ) : field.type === 'image' ? (
                              <a href={val} target="_blank" rel="noopener noreferrer">
                                <Image
                                  src={val}
                                  alt={field.label}
                                  width={200}
                                  height={100}
                                  className="rounded-lg max-h-24 object-contain"
                                  unoptimized
                                />
                              </a>
                            ) : (
                              <p className="text-xs text-foreground break-words">{val}</p>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                <p className="text-xs text-foreground-muted">
                  {sf.date(s.submitted_at, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      </ListBusy>
    </PageBody>
  )
}
