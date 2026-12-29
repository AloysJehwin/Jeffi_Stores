// label: Where to find them on a bright band: the heading and a loud directions button on one side, the address on a dark tile and the hours on a loud one on the other; on a phone the tiles under the button
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (b.fullAddress || b.hours) && (
            <section id="visit" className="bg-primary-700 px-5 py-16 text-white sm:px-8 md:py-24">
              <div className="mx-auto flex max-w-7xl flex-col gap-10 lg:flex-row lg:items-start lg:justify-between lg:gap-16">
                <div className="min-w-0 max-w-3xl">
                  <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.visit_title}</h2>
                  {w.visit_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.visit_lead}</p>}
                  {b.mapUrl && (
                    <Link
                      href={b.mapUrl}
                      target="_blank"
                      className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 bg-accent-400 px-6 py-2 text-center font-display text-xl/[1] font-normal uppercase text-secondary-900 transition-colors hover:bg-white"
                    >
                      <Icon name="map-pin" size="sm" />
                      {w.label.directions}
                    </Link>
                  )}
                </div>
                <dl className="flex flex-col gap-2 sm:gap-3 lg:w-[28rem] lg:shrink-0">
                  {b.fullAddress && (
                    <div className="bg-secondary-900 p-6 sm:p-8">
                      <dt className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-accent-400">
                        <Icon name="map-pin" size="xs" />
                        {w.label.address}
                      </dt>
                      <dd className="mt-4 break-words font-display text-2xl/[1.1] font-normal uppercase tracking-tight sm:text-3xl/[1.05]">{b.fullAddress}</dd>
                    </div>
                  )}
                  {b.hours && (
                    <div className="bg-accent-400 p-6 text-secondary-900 sm:p-8">
                      <dt className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide">
                        <Icon name="clock" size="xs" />
                        {w.label.hours}
                      </dt>
                      <dd className="mt-4 whitespace-pre-line break-words text-lg font-semibold leading-relaxed">{b.hours}</dd>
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
