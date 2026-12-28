// label: Where to find us, in ruled lines
// needs: map
// facts: address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b =>
            (b.fullAddress || b.hours) && (
              <section id="visit" className="border-t border-border-default bg-surface py-16 md:py-24">
                <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 md:grid-cols-12 md:gap-16">
                  <div className="md:col-span-5">
                    <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                      {w.label.address}
                    </p>
                    <h2 className="mt-5 font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.visit_title}</h2>
                    <p className="mt-4 text-base leading-relaxed text-foreground-secondary text-pretty">{w.visit_lead}</p>
                  </div>
                  <dl className="divide-y divide-border-default border-y border-border-default md:col-span-7">
                    {b.fullAddress && (
                      <div className="grid gap-2 py-6 sm:grid-cols-[10rem_1fr] sm:gap-6">
                        <dt className="text-xs uppercase tracking-[0.18em] text-foreground-muted">{w.label.address}</dt>
                        <dd className="min-w-0">
                          <p className="break-words text-lg text-foreground">{b.fullAddress}</p>
                          <Link href={b.mapUrl} target="_blank" className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-foreground underline decoration-border-default underline-offset-8 hover:decoration-accent-700">
                            <Icon name="map-pin" size="sm" className="text-accent-700" />
                            {w.label.directions}
                          </Link>
                        </dd>
                      </div>
                    )}
                    {b.hours && (
                      <div className="grid gap-2 py-6 sm:grid-cols-[10rem_1fr] sm:gap-6">
                        <dt className="text-xs uppercase tracking-[0.18em] text-foreground-muted">{w.label.hours}</dt>
                        <dd className="whitespace-pre-line break-words text-lg text-foreground">{b.hours}</dd>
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
