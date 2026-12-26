import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import {
  Badge,
  Card,
  DetailHeader,
  EntityPage,
  Field,
  Fields,
  StatusBadge,
  badgeCls,
  type StatusMap,
} from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { formsHostForHost } from '@/lib/tenant-registry'
import { queryOne } from '@/lib/shared/db'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { draftsForView } from '@/lib/admin/draft-branches'
import { reviewFormDrafts } from '@/lib/catalog/review-form-draft'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { startReviewFormDraft } from './actions'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Pencil } from 'lucide-react'
import { phoneIcon } from '@/components/admin/kit/phone-icon'

export const dynamic = 'force-dynamic'

interface ReviewForm {
  id: string
  title: string
  slug: string
  description: string | null
  template_type: 'google_review' | 'product_feedback' | 'testimonial'
  google_review_url: string | null
  coupon_id: string | null
  is_active: boolean
  is_draft: boolean
  custom_fields: { id: string; label: string; type: 'text' | 'textarea' | 'image' | 'rating'; required: boolean }[]
  submissions_count: number
  created_at: string
}

export default async function ReviewFormViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ back?: string }>
}) {
  const t = await getTranslations('admin.customers')
  const sf = await getStoreFormatters()
  const id = recordId((await params).id)
  const { back } = await searchParams
  const host = await getHost()
  const backUrl = back && back.startsWith('/admin/review-forms') ? back : '/admin/review-forms'

  const form = await queryOne<ReviewForm & { coupon_code: string | null }>(
    `SELECT rf.*, c.code AS coupon_code
     FROM review_forms rf LEFT JOIN coupons c ON c.id = rf.coupon_id
     WHERE rf.id = $1`,
    [id]
  )
  if (!form) notFound()

  const session = await getAdminSession()
  const me = session?.adminId ?? null
  // A never-published form is edited in place, without drafts.
  const drafts = form.is_draft ? [] : await draftsForView(reviewFormDrafts, id, me)
  const myDraft = drafts.find(d => d.authorId === me)

  const formsBase = `https://${formsHostForHost(host)}`
  const publicUrl = `${formsBase}/${form.slug}`
  const customFields = Array.isArray(form.custom_fields) ? form.custom_fields : []

  const day = (d: string) => sf.date(d, { day: 'numeric', month: 'short', year: 'numeric' })
  const activeStatus: StatusMap = {
    true: { label: t('reviewForms.active'), tone: 'green' },
    false: { label: t('reviewForms.inactive'), tone: 'muted' },
  }
  // i18n-keys: admin.customers.reviewForms.templates.*
  const typeLabel = t(`reviewForms.templates.${form.template_type}.label`)

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(backUrl, host), label: t('reviewForms.title') }}
          title={form.title}
          status={
            <>
              <StatusBadge status={String(form.is_active)} map={activeStatus} />
              {form.is_draft && <Badge tone="amber">{t('reviewForms.view.unpublished')}</Badge>}
              {drafts.length > 0 && <Badge tone="amber">{drafts.length === 1 ? t('reviewForms.form.draftPending') : t('reviewForms.view.draftCount', { count: drafts.length, n: String(drafts.length) })}</Badge>}
              <span className={badgeCls('blue')}>{typeLabel}</span>
            </>
          }
          subtitle={form.description || undefined}
          identifiers={[
            { label: t('reviewForms.view.slug'), value: form.slug, copy: true },
            { label: t('reviewForms.view.created'), value: day(form.created_at) },
          ]}
          actions={
            <>
            <ShareMenu title={form.title} task />
            <RequireWrite scope="review_forms">
            {form.is_draft ? (
              <Link
                href={ap(`/admin/review-forms/${id}/edit?back=${encodeURIComponent(backUrl)}`, host)}
                title={t('reviewForms.view.edit')}
                className={`control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 ${phoneIcon}`}
              >
                <Pencil className="h-4 w-4" /> {t('reviewForms.view.edit')}
              </Link>
            ) : (
              <form action={startReviewFormDraft.bind(null, id)}>
                <input type="hidden" name="_back" value={backUrl} />
                <button type="submit" title={myDraft ? t('reviewForms.view.editMyDraft') : t('reviewForms.view.edit')} className={`control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 ${phoneIcon}`}>
                  <Pencil className="h-4 w-4" /> {myDraft ? t('reviewForms.view.editMyDraft') : t('reviewForms.view.edit')}
                </button>
              </form>
            )}
            </RequireWrite>
            </>
          }
        />
      }
      notices={drafts.length > 0 && (
        <RequireWrite scope="review_forms">
          <EntityDrafts drafts={drafts} start={startReviewFormDraft.bind(null, id)} back={backUrl} me={me} noun={t('reviewForms.noun')} />
        </RequireWrite>
      )}
      aside={
        <>
        <Card title={t('reviewForms.view.details')}>
          <Fields cols={1}>
            <Field label={t('reviewForms.template')} value={typeLabel} />
            <Field label={t('reviewForms.coupon')} value={form.coupon_code} mono />
            <Field
              label={t('reviewForms.view.googleUrl')}
              value={
                form.google_review_url ? (
                  <a href={form.google_review_url} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">
                    {t('reviewForms.view.open')}
                  </a>
                ) : null
              }
            />
            <Field label={t('reviewForms.submissions')} value={String(form.submissions_count ?? 0)} />
            <Field
              label={t('reviewForms.view.publicLink')}
              value={
                <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline break-all">
                  {publicUrl}
                </a>
              }
            />
          </Fields>
        </Card>
        <ChangeLog kind="review_form" id={id} variant="compact" />
        </>
      }
      main={
        <Card title={t('reviewForms.view.questions')} hint={t('reviewForms.view.fieldCount', { count: customFields.length, n: String(customFields.length) })}>
          {customFields.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t('reviewForms.view.noQuestions')}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {customFields.map((f, i) => (
                <li key={f.id} className="flex items-start justify-between gap-3 border-b border-border-default/60 pb-2 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium text-foreground">
                      <span className="text-foreground-muted">{i + 1}.</span> {f.label || <span className="italic text-foreground-muted">{t('reviewForms.view.untitled')}</span>}
                    </p>
                    {/* i18n-keys: admin.customers.reviewForms.view.fieldTypes.* */}
                    <p className="text-xs text-foreground-muted capitalize">{t.has(`reviewForms.view.fieldTypes.${f.type}`) ? t(`reviewForms.view.fieldTypes.${f.type}`) : f.type}</p>
                  </div>
                  {f.required && <span className={badgeCls('amber')}>{t('reviewForms.view.required')}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      }
    />
  )
}
