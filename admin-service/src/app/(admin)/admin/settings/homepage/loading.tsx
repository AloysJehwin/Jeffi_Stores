import { useTranslations } from 'next-intl'
import { PageLoading, Sk } from '@/components/admin/kit/skeleton'

// Segmented control (Desktop web / Mobile web / App, Store / Business) with the first option on.
function Segments({ items }: { items: string[] }) {
  return (
    <div className="flex h-control w-fit gap-0.5 rounded-lg border border-border-default bg-surface-elevated p-0.5">
      {items.map((item, i) => (
        <span key={item} className={`flex items-center rounded-md px-3 max-md:px-2 text-xs font-medium ${i === 0 ? 'bg-accent-500 text-white' : 'text-foreground-muted'}`}>
          {item}
        </span>
      ))}
    </div>
  )
}

const tab = (on: boolean) =>
  `-mb-px inline-flex shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm ${on ? 'border-accent-500 font-medium text-foreground' : 'border-transparent text-foreground-muted'}`

const titles = ['w-32', 'w-24', 'w-20', 'w-28', 'w-36', 'w-40', 'w-44', 'w-36', 'w-32', 'w-28', 'w-36', 'w-32']

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading
      title={t('homepage.page.homepage')}
      description={
        <>
          <Sk className="mt-1 h-3.5 w-full max-w-5xl" />
          <Sk className="mt-2 h-3.5 w-2/3 max-w-2xl" />
        </>
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border-default">
        <div className="flex gap-1">
          <span className={tab(false)}>{t('homepage.page.siteBuilder')}</span>
          <span className={tab(true)}>{t('homepage.page.blockBuilder')}</span>
        </div>
        <Sk className="mb-1 h-9 w-48 rounded-lg max-md:hidden" />
      </div>

      {/* One tab line: Live homepage / Drafts, the page tabs, then the device and audience switches. */}
      <div className="flex items-end gap-2 border-b border-border-default max-md:flex-wrap max-md:border-b-0">
        <div className="flex min-w-0 flex-1 gap-0.5 overflow-hidden max-md:basis-full max-md:border-b max-md:border-border-default">
          <span className={tab(true)}>{t('homepage.page.liveHomepage')}</span>
          <span className={tab(false)}>{t('homepage.page.drafts')}</span>
          <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 self-center bg-border-default" />
          <span className={tab(true)}>{t('homepage.page.pages.home.tab')}</span>
          <span className={tab(false)}>{t('homepage.page.pages.products.tab')}</span>
          <span className={tab(false)}>{t('homepage.page.pages.category.tab')}</span>
          <span className={tab(false)}>{t('homepage.page.pages.brand.tab')}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1 pb-1 max-md:w-full max-md:justify-between max-md:pb-0">
          <Segments items={[t('homepage.devices.web'), t('homepage.devices.web_mobile'), t('homepage.devices.app')]} />
          <Segments items={[t('homepage.page.audiences.store'), t('homepage.page.audiences.business')]} />
        </div>
      </div>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-surface-elevated px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t('homepage.page.liveTitle')}</p>
          <p className="text-xs text-foreground-muted">
            {t('homepage.page.liveHelp')}
          </p>
        </div>
        <div className="flex items-center gap-2 max-md:w-full">
          <Sk className="control-sm w-44 rounded-md max-md:flex-1" />
          <Sk className="control-sm w-20 rounded-md" />
        </div>
      </section>

      {/* Section rows: switch, drag handle, position, title and type, chevron. */}
      <div className="space-y-2">
        {titles.map((w, i) => (
          <div key={i} className="flex items-center gap-2 rounded-lg max-md:rounded-xl border border-border-default bg-surface px-3 py-2.5">
            <Sk className="h-5 w-9 shrink-0 rounded-full" />
            <Sk className="h-4 w-4 shrink-0" />
            <Sk className="h-3.5 w-6 shrink-0" />
            <Sk className={`h-4 ${w}`} />
            <Sk className="hidden h-3 w-20 sm:block" />
            <Sk className="ms-auto h-4 w-4 shrink-0" />
            <Sk className="h-5 w-9 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </PageLoading>
  )
}
