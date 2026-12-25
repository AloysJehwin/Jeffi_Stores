import { useTranslations } from 'next-intl'
import { LoadingForm, Sk } from '@/components/admin/kit/skeleton'

const label = 'mb-1.5 block text-xs font-medium text-foreground-secondary'

const TEMPLATES = ['google_review', 'product_feedback', 'testimonial'] as const

/** ReviewFormForm (fields beside the live preview) while the add / edit page loads. */
export default function ReviewFormFormLoading() {
  const t = useTranslations('admin.customers')
  const fields = [t('reviewForms.form.titleRequired'), t('reviewForms.form.slugRequired'), t('reviewForms.form.googleUrlRequired'), t('reviewForms.form.rewardCoupon')]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <div className="space-y-5 max-md:space-y-4">
          <div>
            <p className={label}>{t('reviewForms.form.templateRequired')}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* i18n-keys: admin.customers.reviewForms.templates.* */}
              {TEMPLATES.map((tpl, i) => (
                <div key={tpl} className={`flex flex-col gap-1.5 rounded-xl border-2 p-3 ${i === 0 ? 'border-accent-500 bg-accent-500/5' : 'border-border-default'}`}>
                  <Sk className="h-5 w-5" />
                  <span className={`text-sm font-semibold ${i === 0 ? 'text-accent-500' : 'text-foreground'}`}>{t(`reviewForms.templates.${tpl}.label`)}</span>
                  <span className="text-xs leading-snug text-foreground-muted">{t(`reviewForms.templates.${tpl}.description`)}</span>
                </div>
              ))}
            </div>
          </div>
          {fields.map(l => (
            <div key={l}>
              <p className={label}>{l}</p>
              <Sk className="h-control rounded-lg" />
            </div>
          ))}
          <div>
            <p className={label}>{t('reviewForms.form.description')}</p>
            <Sk className="h-20 rounded-lg" />
          </div>
          <Sk className="h-5 w-56 rounded-full" />
          <div>
            <p className={label}>{t('reviewForms.form.customFields')}</p>
            <Sk className="h-control rounded-lg" />
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('reviewForms.form.livePreview')}</p>
          <Sk className="h-96 rounded-xl" />
        </div>
      </div>
      <LoadingForm sections={[]} />
    </div>
  )
}
