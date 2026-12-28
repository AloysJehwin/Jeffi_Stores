// label: The headline in large type
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="border-b border-border-default bg-surface">
              <div className="mx-auto max-w-6xl px-5 pb-14 pt-16 sm:px-8 md:pb-20 md:pt-28">
                <Reveal effect="fade-up">
                  <h1 className="max-w-5xl break-words font-display text-5xl font-semibold leading-[1.02] tracking-tight text-foreground sm:text-6xl lg:text-8xl text-balance">{w.headline}</h1>
                  <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                    <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-700" />
                    <span>{b.name}</span>
                    <span aria-hidden="true">/</span>
                    <span>{w.eyebrow}</span>
                  </p>
                </Reveal>
                <div className="mt-12 grid gap-8 border-t border-border-default pt-8 md:mt-16 md:grid-cols-12 md:items-end">
                  <p className="text-base leading-relaxed text-foreground-secondary md:col-span-7 md:text-lg text-pretty">{w.lead}</p>
                  <div className="flex flex-wrap gap-3 md:col-span-5 md:justify-end">
                    <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 items-center gap-2 bg-primary-700 px-6 text-base font-medium text-white transition-colors hover:bg-primary-800 whitespace-nowrap">
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link href="#services" className="inline-flex min-h-12 items-center gap-2 border border-border-default px-6 text-base font-medium text-foreground transition-colors hover:border-primary-700 whitespace-nowrap">
                      {w.cta2}
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
