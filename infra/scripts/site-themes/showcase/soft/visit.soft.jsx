// label: One pastel rounded card with the address, a rounded directions button, hours
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
              <div className="mx-auto max-w-5xl">
                <div className="mx-auto max-w-2xl text-center">
                  <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.visit_title}</h2>
                  {w.visit_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.visit_lead}</p>}
                </div>
                <div className="mt-10 grid gap-8 rounded-[2rem] bg-primary-50 px-6 py-8 sm:px-10 sm:py-10 md:mt-12 md:grid-cols-2 md:gap-12 md:px-12 md:py-12">
                  {b.fullAddress && (
                    <div className="flex min-w-0 flex-col items-start gap-4 md:only:col-span-2 md:only:items-center md:only:text-center">
                      <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-primary-700">
                        <Icon name="map-pin" size="sm" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-primary-700">{w.label.address}</h3>
                        <p className="mt-1 break-words text-xl font-semibold leading-snug">{b.fullAddress}</p>
                      </div>
                      {b.mapUrl && (
                        b.hasMap ? <BusinessMap optional className="w-full overflow-hidden rounded-3xl bg-white shadow-md shadow-primary-900/10" /> : (<Link
                          href={b.mapUrl}
                          target="_blank"
                          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary-700 px-6 text-base font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800"
                        >
                          <Icon name="map-pin" size="sm" />
                          {w.label.directions}
                        </Link>)
                      )}
                    </div>
                  )}
                  {b.hours && (
                    <div className="flex min-w-0 flex-col items-start gap-4 md:only:col-span-2 md:only:items-center md:only:text-center">
                      <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-primary-700">
                        <Icon name="clock" size="sm" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-primary-700">{w.label.hours}</h3>
                        <p className="mt-1 whitespace-pre-line break-words text-lg leading-relaxed">{b.hours}</p>
                      </div>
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
