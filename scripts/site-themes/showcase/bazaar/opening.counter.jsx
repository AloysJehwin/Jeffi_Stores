// label: A shop sign: the headline big and bold on a strong colour band with the two actions, then a counter strip with the opening hours and the address
// needs: hours
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-700 text-white">
              <div className="mx-auto max-w-6xl px-4 pb-10 pt-10 sm:px-6 md:pb-14 md:pt-16">
                <Reveal effect="fade-up">
                  <h1 className="max-w-4xl break-words font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.lead}</p>
                </Reveal>
                <div className="mt-7 flex flex-wrap gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-md bg-accent-400 px-6 text-base font-bold text-secondary-900 transition-colors hover:bg-accent-300 sm:grow-0 sm:basis-auto"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-md border-2 border-white/80 px-6 text-base font-bold text-white transition-colors hover:bg-white hover:text-primary-700 sm:grow-0 sm:basis-auto"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <p className="mt-6 text-sm font-semibold text-white/90">{w.eyebrow}</p>
              </div>
              {(b.hours || b.fullAddress) && (
                <div className="bg-secondary-900">
                  <dl className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 md:flex-row md:gap-12">
                    {b.hours && (
                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:gap-4">
                        <dt className="inline-flex h-7 shrink-0 items-center gap-1.5 self-start rounded-md bg-accent-400 px-2.5 text-xs font-bold text-secondary-900">
                          <Icon name="clock" size="xs" />
                          {w.label.hours}
                        </dt>
                        <dd className="whitespace-pre-line break-words text-base font-semibold leading-relaxed">{b.hours}</dd>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:gap-4">
                        <dt className="inline-flex h-7 shrink-0 items-center gap-1.5 self-start rounded-md bg-accent-400 px-2.5 text-xs font-bold text-secondary-900">
                          <Icon name="map-pin" size="xs" />
                          {w.label.address}
                        </dt>
                        <dd className="min-w-0">
                          <p className="break-words text-base font-semibold leading-relaxed">{b.fullAddress}</p>
                          {b.mapUrl && (
                            <Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold underline decoration-white/50 underline-offset-4 hover:decoration-white">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                            </Link>
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
