import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import PortalTopNav from '@/components/portal/PortalTopNav'
import { STAFF_NOTES } from '@/lib/tenancy/portal-config'
import { NOTE_TAGS } from '@/lib/shared/customer-notes-shared'

// The signed-in note form. The page picks mobile or desktop by user agent; here the breakpoint stands in.
const SECTION = 'rounded-2xl border border-border-default bg-surface-elevated p-5'
const FIELD = 'w-full border border-border-secondary rounded-xl bg-surface text-foreground-muted'
const TILE = 'flex items-center justify-center py-4 rounded-xl border-2 border-dashed border-border-secondary text-sm font-medium'

function Heading() {
  const t = useTranslations('portal.staffNotes')
  return (
    <>
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="flex items-center gap-1 text-xs text-foreground-muted mt-1">
        {t.rich('signedInAsPending', { name: () => <Sk className="inline-block h-3 w-32" /> })}
      </p>
    </>
  )
}

function CustomerSearch() {
  const t = useTranslations('portal.staffNotes')
  return (
    <div className="flex gap-2">
      <div className={`${FIELD} px-4 py-3 max-md:flex max-md:h-control max-md:items-center max-md:py-0 text-base`}>{t('searchPlaceholder')}</div>
      <span className="flex items-center px-3 rounded-xl border border-border-secondary text-xs font-medium shrink-0">{t('scan')}</span>
    </div>
  )
}

function Attachments({ mobile }: { mobile: boolean }) {
  const t = useTranslations('portal.staffNotes')
  return (
    <div className="space-y-4">
      <div>
        <span className="block text-sm font-medium mb-1.5">{t('photos')}</span>
        <div className={`grid gap-2 ${mobile ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {mobile && <span className={TILE}>{t('takePhoto')}</span>}
          <span className={TILE}>{mobile ? t('chooseGallery') : t('chooseDrop')}</span>
        </div>
        <p className="text-xs text-foreground-muted mt-1">{t('attachmentsHint', { count: 8 })}</p>
      </div>
      <div className="rounded-xl border border-border-default p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">{t('voice.title')}</p>
            <p className="text-xs text-foreground-muted">{t('voice.optional')}</p>
          </div>
          <span className="px-4 py-2 rounded-xl text-sm font-semibold bg-surface-secondary text-foreground border border-border-secondary">{t('voice.record')}</span>
        </div>
      </div>
    </div>
  )
}

function Tags({ mobile }: { mobile: boolean }) {
  const t = useTranslations('portal.staffNotes')
  return (
    <div className={`flex flex-wrap ${mobile ? 'gap-2' : 'gap-1.5'}`}>
      {NOTE_TAGS.map(tag => (
        <span
          key={tag}
          className={`${mobile ? 'inline-flex min-h-11 max-md:min-h-control items-center px-3 py-1.5' : 'px-2.5 py-1'} rounded-full text-xs font-medium border bg-surface border-border-secondary text-foreground-secondary`}
        >
          {/* i18n-keys: portal.staffNotes.tags.* */}
          {t(`tags.${tag.replace(/-(\w)/g, (_, c) => c.toUpperCase())}`)}
        </span>
      ))}
    </div>
  )
}

export default function Loading() {
  const t = useTranslations('portal.staffNotes')
  const tApp = useTranslations('portal.staffApp')
  return (
    <div className="min-h-screen flex flex-col bg-surface text-foreground" role="status" aria-busy="true" aria-label={t('loading')}>
      <PortalTopNav
        title={tApp('name')}
        homeHref={STAFF_NOTES.homeHref}
        right={<span className="text-sm text-white/80">{t('signOut')}</span>}
      />

      <main className="lg:hidden flex-1 w-full px-4 pt-5 pb-28">
        <Heading />
        <section className="mt-6">
          <span className="block text-sm font-medium mb-1.5">{t('customer')}</span>
          <CustomerSearch />
        </section>
        <section className="mt-5">
          <Attachments mobile />
        </section>
        <section className="mt-5 space-y-3">
          <div className={`${FIELD} px-4 py-3 max-md:flex max-md:h-control max-md:items-center max-md:py-0 text-base`}>{t('titlePlaceholder')}</div>
          <div className={`${FIELD} px-4 py-3 text-base h-[6.5rem]`}>{t('bodyPlaceholder')}</div>
          <Tags mobile />
          <div className="flex items-center gap-3 rounded-xl border border-border-default p-3 text-sm">
            <span className="w-5 h-5 rounded border border-border-secondary shrink-0" />
            <span>
              {t('share')}{' '}
              <span className="block text-xs text-foreground-muted">{t('shareHint')}</span>
            </span>
          </div>
        </section>
        <div className="fixed bottom-0 inset-x-0 z-40 px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-surface border-t border-border-default">
          <div className="w-full py-3.5 max-md:h-control max-md:py-1 rounded-xl bg-accent-500 text-white font-semibold text-base text-center opacity-50">{t('save')}</div>
        </div>
      </main>

      <main className="hidden lg:block flex-1 w-full px-8 py-10">
        <div className="mx-auto w-full max-w-6xl">
          <Heading />
          <div className="mt-8 grid grid-cols-5 gap-8">
            <div className="col-span-3 space-y-6">
              <section className={SECTION}>
                <span className="block text-sm font-medium mb-2">{t('customer')}</span>
                <CustomerSearch />
              </section>
              <section className={SECTION}>
                <Attachments mobile={false} />
              </section>
            </div>
            <div className="col-span-2 space-y-6">
              <section className={SECTION}>
                <div className="space-y-3">
                  <div className={`${FIELD} px-4 py-2.5 text-sm`}>{t('titlePlaceholder')}</div>
                  <div className={`${FIELD} px-4 py-2.5 text-sm h-[9.25rem]`}>{t('bodyPlaceholder')}</div>
                  <Tags mobile={false} />
                  <div className="flex items-center gap-2 text-sm">
                    <span className="w-4 h-4 rounded border border-border-secondary shrink-0" />
                    {t('share')}
                  </div>
                  <div className="w-full py-2.5 rounded-xl bg-accent-500 text-white font-semibold text-sm text-center opacity-50">{t('save')}</div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
