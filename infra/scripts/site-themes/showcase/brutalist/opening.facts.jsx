// label: The name beside a table of hours and address
// needs:
// facts: hours, address
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="border-b-4 border-secondary-900 bg-surface text-secondary-900">
              <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 md:py-20 lg:grid-cols-12 lg:px-8">
                <div className={b.hours || b.fullAddress ? "lg:col-span-7" : "lg:col-span-12"}>
                  <h1 className="break-words font-display text-5xl font-bold uppercase leading-none tracking-tight sm:text-6xl lg:text-7xl text-balance">{b.name}</h1>
                  <p className="mt-4 inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-pretty">{w.eyebrow}</p>
                  <p className="mt-6 max-w-xl border-s-4 border-secondary-900 ps-4 text-base sm:text-lg text-pretty">{w.lead}</p>
                  <div className="mt-10 flex flex-wrap items-center gap-4">
                    <span className="relative inline-block">
                      <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                      <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-12 items-center gap-3 border-2 border-secondary-900 bg-primary-500 px-6 py-3 font-display text-base font-bold uppercase text-secondary-900">
                        <Icon name={w.reach.icon} size="md" className="text-secondary-900" />
                        {w.cta}
                      </Link>
                    </span>
                    <Link href="#services" className="inline-flex min-h-12 items-center gap-2 font-mono text-sm font-bold uppercase tracking-wider underline decoration-2 underline-offset-4">
                      {w.cta2}
                      <Icon name="chevron-down" size="sm" />
                    </Link>
                  </div>
                </div>
                {(b.hours || b.fullAddress) && (
                  <div className="relative self-start lg:col-span-5">
                    <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
                    <dl className="relative border-4 border-secondary-900 bg-white">
                      {b.hours && (
                        <div className="border-b-2 border-secondary-900 p-5 last:border-b-0">
                          <dt className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                            <Icon name="clock" size="sm" />
                            {w.label.hours}
                          </dt>
                          <dd className="mt-2 whitespace-pre-line break-words font-display text-xl font-bold uppercase leading-tight">{b.hours}</dd>
                        </div>
                      )}
                      {b.fullAddress && (
                        <div className="p-5">
                          <dt className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                            <Icon name="map-pin" size="sm" />
                            {w.label.address}
                          </dt>
                          <dd className="mt-2 break-words text-lg font-medium">{b.fullAddress}</dd>
                          <dd className="mt-3">
                            <Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-4 font-mono text-sm font-bold uppercase tracking-wider">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="sm" />
                            </Link>
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
