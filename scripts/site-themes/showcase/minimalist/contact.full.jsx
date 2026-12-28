// label: A dark band with every way to reach us, the form laid over it
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface-secondary pb-16 md:pb-28">
          <Business>
            {b => (
              <div>
                <div className="bg-secondary-900 pb-40 pt-16 text-white md:pb-56 md:pt-28">
                  <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                    <div className="lg:col-span-7">
                      <p className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.2em] text-secondary-300 text-pretty">
                        <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-400" />
                        {w.label.contact}
                      </p>
                      <h2 className="mt-6 font-display text-3xl tracking-tight text-white sm:text-4xl md:text-5xl text-balance">{w.contact_title}</h2>
                      <p className="mt-5 max-w-xl text-base leading-relaxed text-secondary-300 md:text-lg text-pretty">{w.contact_lead}</p>
                      <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                        {b.phoneUrl && (
                          <Link href={b.phoneUrl} className="inline-flex min-h-[52px] items-center justify-center gap-3 bg-white px-7 py-4 text-base font-medium text-secondary-900 transition-colors hover:bg-secondary-100 whitespace-nowrap">
                            <Icon name="phone" size="sm" className="text-secondary-900" />
                            {b.phone}
                          </Link>
                        )}
                        {b.whatsappUrl && (
                          <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-[52px] items-center justify-center gap-3 border border-secondary-500 px-7 py-4 text-base font-medium text-white transition-colors hover:border-white whitespace-nowrap">
                            <Icon name="message-circle" size="sm" className="text-white" />
                            {w.label.whatsapp}
                          </Link>
                        )}
                      </div>
                    </div>
                    {(b.hours || b.fullAddress || b.emailUrl) && (
                      <dl className="lg:col-span-5 lg:pt-14">
                        {b.hours && (
                          <div className="flex gap-4 border-t border-secondary-700 py-6">
                            <Icon name="clock" size="sm" className="mt-1 shrink-0 text-accent-400" />
                            <div className="min-w-0">
                              <dt className="text-xs uppercase tracking-[0.2em] text-secondary-400">{w.label.hours}</dt>
                              <dd className="mt-2 whitespace-pre-line break-words text-base leading-relaxed text-white">{b.hours}</dd>
                            </div>
                          </div>
                        )}
                        {b.fullAddress && (
                          <div className="flex gap-4 border-t border-secondary-700 py-6">
                            <Icon name="map-pin" size="sm" className="mt-1 shrink-0 text-accent-400" />
                            <div className="min-w-0">
                              <dt className="text-xs uppercase tracking-[0.2em] text-secondary-400">{w.label.address}</dt>
                              <dd className="mt-2 break-words text-base leading-relaxed text-white">{b.fullAddress}</dd>
                              <dd className="mt-3">
                                <Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-white underline decoration-secondary-500 underline-offset-4 hover:decoration-white">
                                  {w.label.directions}
                                  <Icon name="arrow-up-right" size="xs" className="text-white" />
                                </Link>
                              </dd>
                            </div>
                          </div>
                        )}
                        {b.emailUrl && (
                          <div className="flex gap-4 border-y border-secondary-700 py-6">
                            <Icon name="mail" size="sm" className="mt-1 shrink-0 text-accent-400" />
                            <div className="min-w-0">
                              <dt className="text-xs uppercase tracking-[0.2em] text-secondary-400">{w.label.email}</dt>
                              <dd className="mt-2 break-all text-base text-white">
                                <Link href={b.emailUrl} className="underline-offset-4 hover:underline">{b.email}</Link>
                              </dd>
                            </div>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>
                </div>
                <div className="mx-auto -mt-28 max-w-6xl px-5 sm:px-8 md:-mt-40">
                  <div className="rounded-md bg-white p-6 shadow-sm sm:p-10 md:p-14">
                    <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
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
