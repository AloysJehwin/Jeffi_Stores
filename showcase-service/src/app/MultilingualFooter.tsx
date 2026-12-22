import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'

/** The Multilingual add-on's footer: under the page, in the site's own colours and fonts (the vars its wrapper sets). */
export default function MultilingualFooter({ name, poweredBy }: { name: string; poweredBy?: { href: string; text: string } }) {
  return (
    <footer
      data-multilingual-footer
      className="border-t border-primary-200 bg-primary-50 px-4 py-6 text-foreground"
      style={{ fontFamily: 'var(--font-body), system-ui, sans-serif' }}
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
        <span className="text-sm font-medium" style={{ fontFamily: 'var(--font-display), var(--font-body), system-ui, sans-serif' }}>
          © {new Date().getFullYear()} {name}
        </span>
        <LanguageSwitcher tone="site" showLabel />
      </div>
      {poweredBy && (
        <p className="mx-auto mt-3 max-w-5xl text-xs text-foreground-muted opacity-70">
          <a href={poweredBy.href} target="_blank" rel="nofollow noopener" className="inline-flex min-h-11 items-center">
            {poweredBy.text}
          </a>
        </p>
      )}
    </footer>
  )
}
