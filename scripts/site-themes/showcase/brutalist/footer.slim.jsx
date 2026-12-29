// label: A heavy slim footer
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col gap-8 border-b-2 border-white/30 py-12 md:flex-row md:items-end md:justify-between md:py-16">
                  <div className="max-w-xl">
                    <p className="break-words font-display text-3xl font-bold uppercase leading-none tracking-tight text-white sm:text-4xl">{b.name}</p>
                    <p className="mt-5 text-base text-white/80 md:text-lg text-pretty">{w.footer_line}</p>
                  </div>
                  <SocialLinks className="flex flex-wrap gap-3">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center border-2 border-white px-4 font-mono text-sm font-bold uppercase tracking-wider text-white hover:bg-white hover:text-secondary-900">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-6">
                  <small className="font-mono text-sm text-white/70">
                    © {b.year} {b.name}
                  </small>
                  <Link href="#top" className="inline-flex min-h-11 items-center gap-2 font-mono text-sm font-bold uppercase tracking-wider text-white hover:text-primary-300">
                    {w.label.backToTop}
                    <Icon name="arrow-up-right" size="sm" />
                  </Link>
                </div>
              </div>
            )}
          </Business>
        </footer>
      )}
    </Words>
  )
}
