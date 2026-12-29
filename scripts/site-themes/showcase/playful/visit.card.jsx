// label: A bright rounded card with a pin sticker, the address and the directions
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-primary-50 px-5 py-20 sm:px-8 md:py-28">
              <div className="relative mx-auto max-w-5xl">
                <span aria-hidden="true" className="absolute -top-7 end-6 z-10 flex h-16 w-16 rotate-12 items-center justify-center rounded-full bg-primary-700 text-white shadow-lg shadow-primary-900/20 md:-top-9 md:end-12 md:h-20 md:w-20">
                  <Icon name="map-pin" size="lg" />
                </span>
                <div className="rounded-[2.5rem] bg-accent-400 px-6 pb-8 pt-12 shadow-xl shadow-primary-900/10 sm:px-10 sm:pb-10 md:flex md:items-end md:justify-between md:gap-12 md:rounded-[3rem] md:p-14">
                  <div className="min-w-0 md:flex-1">
                    <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.visit_title}</h2>
                    <p className="mt-4 max-w-prose text-lg text-secondary-900/90 text-pretty">{w.visit_lead}</p>
                    {b.mapUrl && (
                      b.hasMap ? <BusinessMap optional className="mt-8 w-full overflow-hidden rounded-3xl bg-white shadow-lg shadow-primary-900/10" /> : (<Link href={b.mapUrl} target="_blank" className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-full bg-primary-700 px-6 text-base font-bold text-white shadow-lg shadow-primary-900/20 transition hover:-translate-y-0.5 hover:bg-primary-800">
                        <Icon name="arrow-up-right" size="sm" />
                        <span>{w.label.directions}</span>
                      </Link>)
                    )}
                  </div>
                  <dl className="mt-8 flex flex-col gap-3 md:mt-0 md:w-[46%] md:shrink-0">
                    {b.fullAddress && (
                      <div className="rounded-3xl bg-white p-5 sm:p-6">
                        <dt className="flex items-center gap-2 text-sm font-bold text-secondary-900">
                          <Icon name="map-pin" size="xs" className="text-primary-700" />
                          {w.label.address}
                        </dt>
                        <dd className="mt-2 text-lg font-semibold leading-snug text-secondary-900 break-words">{b.fullAddress}</dd>
                      </div>
                    )}
                    {b.hours && (
                      <div className="rounded-3xl bg-white p-5 sm:p-6">
                        <dt className="flex items-center gap-2 text-sm font-bold text-secondary-900">
                          <Icon name="clock" size="xs" className="text-primary-700" />
                          {w.label.hours}
                        </dt>
                        <dd className="mt-2 text-lg font-semibold leading-snug text-secondary-900 break-words">{b.hours}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
