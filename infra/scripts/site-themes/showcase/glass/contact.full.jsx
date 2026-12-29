// label: Ways to reach us, hours and address beside the form
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="relative isolate overflow-hidden bg-gradient-to-br from-accent-100 via-surface to-primary-100 py-16 md:py-28">
          <div aria-hidden="true" className="absolute -end-24 -top-24 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-5 sm:px-8">
                <header className="mx-auto max-w-2xl text-center">
                  <h2 className="font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.contact_title}</h2>
                  <p className="mt-4 text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.contact_lead}</p>
                </header>
                <div className="mt-10 grid gap-5 md:mt-14 lg:grid-cols-[7fr_5fr] lg:gap-8">
                  <div className="rounded-[2rem] border border-white/70 bg-white/70 p-6 shadow-xl shadow-primary-900/15 backdrop-blur-xl sm:p-10">
                    <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                  </div>
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-3">
                      {b.phoneUrl && (
                        <Link href={b.phoneUrl} className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-6 text-base font-semibold text-white shadow-lg shadow-primary-900/20 transition hover:bg-primary-800">
                          <Icon name="phone" size="sm" />
                          <span className="min-w-0 break-words">{b.phone}</span>
                        </Link>
                      )}
                      {b.whatsappUrl && (
                        <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full border border-white/80 bg-white/70 px-6 text-base font-semibold text-secondary-900 backdrop-blur-xl transition hover:bg-white">
                          <Icon name="message-circle" size="sm" className="text-accent-700" />
                          {w.label.whatsapp}
                        </Link>
                      )}
                    </div>
                    {(b.emailUrl || b.fullAddress || b.hours) && (
                      <dl className="flex flex-1 flex-col gap-5 rounded-[2rem] border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                        {b.emailUrl && (
                          <div className="flex items-start gap-3">
                            <Icon name="mail" size="sm" className="mt-1 shrink-0 text-primary-700" />
                            <div className="min-w-0">
                              <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.email}</dt>
                              <dd className="mt-1 break-all text-base font-medium text-secondary-900">
                                <Link href={b.emailUrl} className="inline-flex min-h-11 max-w-full items-center underline decoration-primary-200 underline-offset-4 hover:decoration-primary-700">{b.email}</Link>
                              </dd>
                            </div>
                          </div>
                        )}
                        {b.fullAddress && (
                          <div className="flex items-start gap-3">
                            <Icon name="map-pin" size="sm" className="mt-1 shrink-0 text-primary-700" />
                            <div className="min-w-0">
                              <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.address}</dt>
                              <dd className="mt-1 break-words text-base font-medium text-secondary-900">{b.fullAddress}</dd>
                              <dd>
                                {b.hasMap ? <BusinessMap className="w-full overflow-hidden rounded-2xl border border-white/70 bg-white/80" /> : (<Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline">
                                  {w.label.directions}
                                  <Icon name="arrow-up-right" size="xs" />
                                </Link>)}
                              </dd>
                            </div>
                          </div>
                        )}
                        {b.hours && (
                          <div className="flex items-start gap-3">
                            <Icon name="clock" size="sm" className="mt-1 shrink-0 text-primary-700" />
                            <div className="min-w-0">
                              <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.hours}</dt>
                              <dd className="mt-1 whitespace-pre-line break-words text-base font-medium text-secondary-900">{b.hours}</dd>
                            </div>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
