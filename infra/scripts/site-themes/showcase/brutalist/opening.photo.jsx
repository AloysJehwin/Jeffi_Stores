// label: The headline over a framed wide photo
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="border-b-4 border-secondary-900 bg-surface text-secondary-900">
              <div className="mx-auto max-w-7xl px-4 pb-12 pt-10 sm:px-6 md:pb-16 md:pt-14 lg:px-8">
                <div className="grid gap-6 md:grid-cols-12 md:items-end">
                  <div className="md:col-span-8">
                    <h1 className="break-words font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                    <p className="mt-4 inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-secondary-900 text-pretty">{w.eyebrow}</p>
                  </div>
                  <p className="border-s-4 border-secondary-900 ps-4 text-base sm:text-lg md:col-span-4 text-pretty">{w.lead}</p>
                </div>
                <div className="relative mt-10">
                  <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
                  <div className="relative border-4 border-secondary-900 bg-secondary-900">
                    <BusinessPicture index={0} aspect="21:9" priority sizes="(min-width: 1280px) 1216px, 100vw" />
                  </div>
                </div>
                <div className="mt-10 flex flex-wrap items-center gap-4">
                  <span className="relative inline-block">
                    <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                    <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-12 items-center gap-3 border-2 border-secondary-900 bg-primary-500 px-6 py-3 font-display text-base font-bold uppercase text-secondary-900">
                      <Icon name={w.reach.icon} size="md" className="text-secondary-900" />
                      {w.cta}
                    </Link>
                  </span>
                  <Link href="#services" className="inline-flex min-h-12 items-center gap-2 border-2 border-secondary-900 bg-white px-6 font-mono text-sm font-bold uppercase tracking-wider text-secondary-900 hover:bg-accent-500">
                    {w.cta2}
                    <Icon name="arrow-right" size="sm" />
                  </Link>
                  <span className="ms-auto hidden font-mono text-sm uppercase tracking-widest text-foreground-muted sm:inline">{b.location}</span>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
