import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'

/** The Multilingual add-on's footer: under the page, in the site's own colours and fonts (the vars its wrapper sets). */
export default function MultilingualFooter({ name }: { name: string }) {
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
    </footer>
  )
}
