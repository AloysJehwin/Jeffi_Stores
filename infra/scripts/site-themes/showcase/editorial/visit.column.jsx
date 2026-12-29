// label: An info column on a dark band: the address large, the directions, the hours
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-secondary-900 py-16 text-white md:py-24">
              <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                <div className="lg:col-span-5">
                  <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.visit_title}</h2>
                  {w.visit_lead && <p className="mt-5 max-w-prose text-base leading-relaxed text-white/90 md:text-lg text-pretty">{w.visit_lead}</p>}
                </div>
                <dl className="border-t border-white/40 lg:col-span-6 lg:col-start-7">
                  {b.fullAddress && (
                    <div className="border-b border-white/40 py-6 md:py-8">
                      <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-white/90">{w.label.address}</dt>
                      <dd className="mt-3 break-words font-display text-2xl leading-snug sm:text-3xl">{b.fullAddress}</dd>
                      {b.mapUrl && (
                        <dd className="mt-5">
                          {b.hasMap ? <BusinessMap optional className="w-full border border-secondary-900/30 bg-white" /> : (<Link
                            href={b.mapUrl}
                            target="_blank"
                            className="inline-flex min-h-11 items-center gap-2 border border-white/60 px-5 text-sm font-semibold text-white transition-colors hover:bg-white hover:text-secondary-900"
                          >
                            <Icon name="map-pin" size="sm" />
                            {w.label.directions}
                          </Link>)}
                        </dd>
                      )}
                    </div>
                  )}
                  {b.hours && (
                    <div className="border-b border-white/40 py-6 md:py-8">
                      <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-white/90">{w.label.hours}</dt>
                      <dd className="mt-3 whitespace-pre-line break-words text-lg leading-relaxed">{b.hours}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
