// label: A centred directory of the ways to reach them between thin rules, then the form
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface py-20 text-secondary-900 md:py-28">
          <Business>
            {b => (
              <div className="mx-auto max-w-4xl px-5 sm:px-8">
                <div className="text-center">
                  <h2 className="mx-auto max-w-3xl break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.contact_title}</h2>
                  <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
                  {w.contact_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.contact_lead}</p>}
                </div>
                {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                  <dl className="mt-12 grid grid-cols-1 border-t border-secondary-900 text-center md:mt-16 md:grid-cols-2">
                    {(b.phoneUrl || b.whatsappUrl) && (
                      <div className="min-w-0 border-b border-border-default py-8 md:px-8 md:even:border-s md:last:odd:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.phone}</dt>
                        <dd className="mt-3 flex flex-col items-center">
                          {b.phoneUrl && (
                            <Link href={b.phoneUrl} className="inline-flex min-h-11 max-w-full items-center break-words font-display text-xl transition-colors hover:text-primary-700 sm:text-2xl">{b.phone}</Link>
                          )}
                          {b.whatsappUrl && (
                            <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium uppercase tracking-[0.24em] underline decoration-secondary-900/40 underline-offset-8 transition-colors hover:decoration-secondary-900">
                              <Icon name="message-circle" size="xs" />
                              {w.label.whatsapp}
                            </Link>
                          )}
                        </dd>
                      </div>
                    )}
                    {b.emailUrl && (
                      <div className="min-w-0 border-b border-border-default py-8 md:px-8 md:even:border-s md:last:odd:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.email}</dt>
                        <dd className="mt-3">
                          <Link href={b.emailUrl} className="inline-flex min-h-11 max-w-full items-center break-all font-display text-lg transition-colors hover:text-primary-700 sm:text-xl">{b.email}</Link>
                        </dd>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="min-w-0 border-b border-border-default py-8 md:px-8 md:even:border-s md:last:odd:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.address}</dt>
                        <dd className="mx-auto mt-3 max-w-xs break-words font-display text-lg leading-snug sm:text-xl text-balance">{b.fullAddress}</dd>
                        {b.mapUrl && (
                          <dd className="mt-2">
                            {b.hasMap ? <BusinessMap className="w-full border border-secondary-900/30 bg-white" /> : (<Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium uppercase tracking-[0.24em] underline decoration-secondary-900/40 underline-offset-8 transition-colors hover:decoration-secondary-900">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                            </Link>)}
                          </dd>
                        )}
                      </div>
                    )}
                    {b.hours && (
                      <div className="min-w-0 border-b border-border-default py-8 md:px-8 md:even:border-s md:last:odd:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-[0.24em] text-primary-700">{w.label.hours}</dt>
                        <dd className="mt-3 whitespace-pre-line break-words text-base leading-relaxed sm:text-lg">{b.hours}</dd>
                      </div>
                    )}
                  </dl>
                )}
                <div className="mx-auto mt-14 max-w-3xl border border-border-default p-6 sm:p-10 md:mt-16">
                  <LeadForm className="grid grid-cols-1 gap-6 sm:grid-cols-2" fields={["name", "phone", "message"]} />
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
