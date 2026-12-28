// label: The headline as a huge statement
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="border-b-4 border-secondary-900 bg-surface text-secondary-900">
              <div className="mx-auto max-w-7xl">
                <div className="flex flex-wrap border-b-2 border-secondary-900 font-mono text-sm uppercase tracking-wider">
                  <p className="flex min-h-11 items-center gap-2 border-e-2 border-secondary-900 bg-accent-500 px-4 py-2 text-secondary-900">
                    <span aria-hidden="true" className="inline-block h-2 w-2 bg-secondary-900" />
                    {w.eyebrow}
                  </p>
                  {b.location && (
                    <p className="flex min-h-11 items-center gap-2 border-e-2 border-secondary-900 px-4 py-2">
                      <Icon name="map-pin" size="sm" className="text-secondary-900" />
                      {b.location}
                    </p>
                  )}
                </div>
                <div className="px-4 pb-12 pt-10 sm:px-6 md:pb-20 md:pt-16 lg:px-8">
                  <p className="flex items-center gap-3 font-mono text-sm uppercase tracking-widest text-foreground-secondary">
                    <span className="text-primary-600">[01]</span>
                    <span aria-hidden="true" className="h-0.5 w-10 bg-secondary-900" />
                    <span className="truncate">{b.name}</span>
                  </p>
                  <h1 className="mt-6 break-words font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-6xl md:text-7xl lg:text-8xl xl:text-9xl text-balance">{w.headline}</h1>
                  <div aria-hidden="true" className="mt-8 flex items-center gap-2">
                    <span className="block h-4 w-24 border-2 border-secondary-900 bg-primary-500 sm:w-40" />
                    <span className="block h-4 w-8 border-2 border-secondary-900 bg-accent-500" />
                    <span className="block h-4 w-4 border-2 border-secondary-900" />
                  </div>
                  <div className="mt-10 grid grid-cols-1 border-2 border-secondary-900 md:grid-cols-12">
                    <p className="border-b-2 border-secondary-900 p-5 text-base sm:text-lg md:col-span-7 md:border-b-0 md:border-e-2 md:p-6 text-pretty">{w.lead}</p>
                    <div className="flex flex-col justify-center gap-4 bg-primary-50 p-5 md:col-span-5 md:p-6">
                      <span className="relative inline-block self-start">
                        <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                        <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-12 items-center gap-3 border-2 border-secondary-900 bg-primary-500 px-6 py-3 font-display text-base font-bold uppercase text-secondary-900">
                          <Icon name={w.reach.icon} size="md" className="text-secondary-900" />
                          <span>{w.cta}</span>
                        </Link>
                      </span>
                      <Link href="#services" className="mt-2 inline-flex min-h-11 items-center gap-2 self-start font-mono text-sm uppercase tracking-wider text-secondary-900 underline decoration-2 underline-offset-4">
                        <span>{w.cta2}</span>
                        <Icon name="chevron-down" size="sm" className="text-secondary-900" />
                      </Link>
                    </div>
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
