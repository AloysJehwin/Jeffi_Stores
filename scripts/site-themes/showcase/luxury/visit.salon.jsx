// label: The address, the directions and the hours in two calm columns between rules
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-surface py-20 text-secondary-900 md:py-28">
              <div className="mx-auto max-w-4xl px-5 text-center sm:px-8">
                <h2 className="mx-auto max-w-3xl break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.visit_title}</h2>
                <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
                {w.visit_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.visit_lead}</p>}
                <dl className="mt-12 grid grid-cols-1 border-y border-secondary-900 md:mt-16 md:grid-cols-2">
                  {b.fullAddress && (
                    <div className="py-10 md:px-8 md:py-12 md:last:odd:col-span-2">
                      <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.address}</dt>
                      <dd className="mx-auto mt-4 max-w-xs break-words font-display text-xl leading-snug sm:text-2xl text-balance">{b.fullAddress}</dd>
                      {b.mapUrl && (
                        <dd className="mt-6">
                          {b.hasMap ? <BusinessMap optional className="w-full border border-secondary-900/30 bg-white" /> : (<Link
                            href={b.mapUrl}
                            target="_blank"
                            className="inline-flex min-h-11 items-center justify-center gap-2 border border-secondary-900 px-5 text-xs font-medium uppercase tracking-[0.24em] text-secondary-900 transition-colors hover:bg-secondary-900 hover:text-white"
                          >
                            <Icon name="map-pin" size="xs" />
                            {w.label.directions}
                          </Link>)}
                        </dd>
                      )}
                    </div>
                  )}
                  {b.hours && (
                    <div className="border-t border-border-default py-10 first:border-t-0 md:border-s md:border-t-0 md:px-8 md:py-12 md:first:border-s-0 md:last:odd:col-span-2">
                      <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.hours}</dt>
                      <dd className="mt-4 whitespace-pre-line break-words text-base leading-relaxed sm:text-lg">{b.hours}</dd>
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
