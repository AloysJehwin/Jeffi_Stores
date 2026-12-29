// label: One soft card over a dark band with the address, the hours and directions
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-secondary-900 px-5 py-16 sm:px-8 md:py-24">
              <div className="mx-auto max-w-5xl rounded-3xl rounded-ss-[3.5rem] bg-surface p-6 text-secondary-900 sm:p-10 md:grid md:grid-cols-2 md:gap-12 md:p-14">
                <div>
                  <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.visit_title}</h2>
                  {w.visit_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.visit_lead}</p>}
                  {b.mapUrl && (
                    b.hasMap ? <BusinessMap optional className="mt-8 w-full overflow-hidden rounded-2xl border border-primary-700/20 bg-white" /> : (<Link
                      href={b.mapUrl}
                      target="_blank"
                      className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary-700 px-6 text-base font-semibold text-white transition-colors hover:bg-primary-800"
                    >
                      <Icon name="map-pin" size="sm" />
                      {w.label.directions}
                    </Link>)
                  )}
                </div>
                <dl className="mt-10 space-y-6 border-t border-dashed border-primary-700/30 pt-8 md:mt-0 md:border-s md:border-t-0 md:ps-12 md:pt-0">
                  {b.fullAddress && (
                    <div>
                      <dt className="flex items-center gap-2 font-display text-base italic text-primary-700">
                        <Icon name="map-pin" size="xs" />
                        {w.label.address}
                      </dt>
                      <dd className="mt-2 break-words font-display text-2xl leading-snug">{b.fullAddress}</dd>
                    </div>
                  )}
                  {b.hours && (
                    <div>
                      <dt className="flex items-center gap-2 font-display text-base italic text-primary-700">
                        <Icon name="clock" size="xs" />
                        {w.label.hours}
                      </dt>
                      <dd className="mt-2 whitespace-pre-line break-words text-lg leading-relaxed">{b.hours}</dd>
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
