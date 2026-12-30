import Link from 'next/link'
import { useTranslations } from 'next-intl'
import SiteBuilderSwitch from './SiteBuilderSwitch'

type Builder = 'site' | 'homepage'

/** The builder the control would make live: the one that is not live now, the site only once it has pages. */
const otherOf = (live: Builder, siteStarted: boolean): Builder | null => (live === 'site' ? 'homepage' : siteStarted ? 'site' : null)

/** The control for the page header's actions: on phones it waits behind "…" there, from md up it stands beside the tabs. */
export function MakeLiveAction({ live, siteStarted }: { live: Builder; siteStarted: boolean }) {
  const other = otherOf(live, siteStarted)
  if (!other) return null
  return (
    <div className="hidden max-md:contents">
      <SiteBuilderSwitch target={other} live={false} />
    </div>
  )
}

/** Settings → Site builder: two builders, one live. The "Live" badge marks the one customers see; the control on the right makes the other live (phones: MakeLiveAction in the header). */
export default function SiteBuilderTabs({
  active,
  live,
  siteHref,
  homepageHref,
  siteStarted,
}: {
  active: Builder
  live: Builder
  siteHref: string
  homepageHref: string
  siteStarted: boolean
}) {
  const t = useTranslations('admin.core')
  const tab = (id: Builder, href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === id ? 'page' : undefined}
      className={`inline-flex items-center gap-2 px-3 py-2 max-md:min-h-control text-sm -mb-px border-b-2 whitespace-nowrap ${
        active === id ? 'border-accent-500 text-foreground font-medium' : 'border-transparent text-foreground-muted hover:text-foreground'
      }`}
    >
      {label}
      {live === id && <span className="rounded-full bg-green-100 dark:bg-green-900/40 px-2 py-0.5 text-[10px] font-semibold uppercase text-green-700 dark:text-green-300">{t('siteBuilder.tabs.live')}</span>}
    </Link>
  )
  const other = otherOf(live, siteStarted)
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-b border-border-default">
      <nav className="flex gap-1 overflow-x-auto" aria-label={t('siteBuilder.tabs.aria')}>
        {tab('site', siteHref, t('siteBuilder.tabs.site'))}
        {tab('homepage', homepageHref, t('siteBuilder.tabs.block'))}
      </nav>
      {other && (
        <div className="pb-1 max-md:hidden">
          <SiteBuilderSwitch target={other} live={false} />
        </div>
      )}
    </div>
  )
}
