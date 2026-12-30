// label: Where to find us, in a heavy block
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b =>
            (b.fullAddress || b.hours) && (
              <section id="visit" className="border-b-4 border-secondary-900 bg-surface py-12 text-secondary-900 md:py-20">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                  <h2 className="font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.visit_title}</h2>
                  <p className="mt-4 max-w-2xl text-base md:text-lg text-pretty">{w.visit_lead}</p>
                  <dl className="mt-10 grid grid-cols-1 border-4 border-secondary-900 md:grid-flow-col md:auto-cols-fr">
                    {b.fullAddress && (
                      <div className="border-b-4 border-secondary-900 bg-white p-6 last:border-b-0 md:border-b-0 md:border-e-4 md:last:border-e-0">
                        <dt className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                          <Icon name="map-pin" size="sm" />
                          {w.label.address}
                        </dt>
                        <dd className="mt-3 break-words font-display text-xl font-bold uppercase leading-tight">{b.fullAddress}</dd>
                        <dd className="mt-4">
                          {b.hasMap ? <BusinessMap optional className="w-full border-2 border-secondary-900 bg-white" /> : (<Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 border-2 border-secondary-900 bg-primary-500 px-4 font-mono text-sm font-bold uppercase tracking-wider">
                            {w.label.directions}
                            <Icon name="arrow-up-right" size="sm" />
                          </Link>)}
                        </dd>
                      </div>
                    )}
                    {b.hours && (
                      <div className="bg-accent-500 p-6">
                        <dt className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                          <Icon name="clock" size="sm" />
                          {w.label.hours}
                        </dt>
                        <dd className="mt-3 whitespace-pre-line break-words font-display text-xl font-bold uppercase leading-tight">{b.hours}</dd>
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
