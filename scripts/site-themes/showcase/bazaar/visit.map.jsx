// label: The address large on a strong block with directions, the hours beside it
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-primary-50 px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
              <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
                  <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.visit_title}</h2>
                  {w.visit_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.visit_lead}</p>}
                </div>
                <div className="mt-8 grid gap-3 md:grid-cols-12 md:gap-4">
                  {b.fullAddress && (
                    <div className="flex flex-col justify-between gap-6 rounded-lg bg-primary-700 p-5 text-white sm:p-7 md:col-span-7 md:only:col-span-12">
                      <div>
                        <p className="inline-flex items-center gap-1.5 rounded-md bg-accent-400 px-2.5 py-1 text-xs font-bold text-secondary-900">
                          <Icon name="map-pin" size="xs" />
                          {w.label.address}
                        </p>
                        <p className="mt-4 break-words font-display text-2xl font-bold leading-snug sm:text-3xl">{b.fullAddress}</p>
                      </div>
                      {b.mapUrl && (
                        b.hasMap ? <BusinessMap optional className="w-full overflow-hidden rounded-lg border border-secondary-900/15 bg-white" /> : (<Link
                          href={b.mapUrl}
                          target="_blank"
                          className="inline-flex min-h-12 items-center justify-center gap-2 self-start rounded-md bg-accent-400 px-5 text-base font-bold text-secondary-900 transition-colors hover:bg-accent-300"
                        >
                          <Icon name="map-pin" size="sm" />
                          {w.label.directions}
                        </Link>)
                      )}
                    </div>
                  )}
                  {b.hours && (
                    <div className="rounded-lg border border-secondary-900/15 bg-surface p-5 sm:p-7 md:col-span-5 md:only:col-span-12">
                      <p className="inline-flex items-center gap-1.5 rounded-md bg-primary-50 px-2.5 py-1 text-xs font-bold text-primary-700">
                        <Icon name="clock" size="xs" />
                        {w.label.hours}
                      </p>
                      <p className="mt-4 whitespace-pre-line break-words text-base font-semibold leading-relaxed sm:text-lg">{b.hours}</p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
