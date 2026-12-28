// label: Where to find us, in a glass card
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b =>
            (b.fullAddress || b.hours) && (
              <section id="visit" className="relative isolate overflow-hidden bg-gradient-to-br from-primary-100 via-surface to-accent-100 py-16 md:py-24">
                <div aria-hidden="true" className="absolute -end-24 -top-20 -z-10 h-80 w-80 rounded-full bg-accent-300/40 blur-3xl" />
                <div className="mx-auto grid max-w-6xl items-center gap-8 px-5 sm:px-8 lg:grid-cols-12 lg:gap-14">
                  <div className="lg:col-span-5">
                    <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-primary-700 backdrop-blur-xl text-pretty">
                      <Icon name="map-pin" size="xs" className="text-accent-700" />
                      {w.label.address}
                    </p>
                    <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl text-balance">{w.visit_title}</h2>
                    <p className="mt-4 text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.visit_lead}</p>
                  </div>
                  <dl className="flex flex-col gap-4 rounded-[2rem] border border-white/70 bg-white/70 p-6 shadow-xl shadow-primary-900/10 backdrop-blur-xl sm:p-8 lg:col-span-7">
                    {b.fullAddress && (
                      <div className="flex items-start gap-4">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 text-white">
                          <Icon name="map-pin" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.address}</dt>
                          <dd className="mt-1 break-words text-lg font-medium text-secondary-900">{b.fullAddress}</dd>
                          <dd className="mt-2">
                            <Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary-700 px-5 text-sm font-semibold text-white transition hover:bg-primary-800 whitespace-nowrap">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" />
                            </Link>
                          </dd>
                        </div>
                      </div>
                    )}
                    {b.hours && (
                      <div className={b.fullAddress ? "flex items-start gap-4 border-t border-primary-100 pt-4" : "flex items-start gap-4"}>
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-700">
                          <Icon name="clock" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.hours}</dt>
                          <dd className="mt-1 whitespace-pre-line break-words text-lg font-medium text-secondary-900">{b.hours}</dd>
                        </div>
                      </div>
                    )}
                  </dl>
                </div>
              </section>
            )
          }
        </Business>
      )}
    </Words>
  )
}
