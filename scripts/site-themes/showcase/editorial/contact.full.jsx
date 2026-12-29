// label: Every way to reach them as a ruled directory, the form on a white sheet under it
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto max-w-5xl px-5 sm:px-8">
                <div className="grid gap-5 md:grid-cols-12 md:items-end md:gap-10">
                  <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl md:col-span-7 text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 md:col-span-5 md:text-lg text-pretty">{w.contact_lead}</p>}
                </div>
                {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                  <dl className="mt-10 border-t-4 border-secondary-900 md:mt-14">
                    {(b.phoneUrl || b.whatsappUrl) && (
                      <div className="flex flex-col gap-1 border-b border-secondary-900 py-4 sm:flex-row sm:items-baseline sm:gap-8">
                        <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90 sm:w-40 sm:shrink-0">{w.label.phone}</dt>
                        <dd className="flex min-w-0 flex-wrap items-baseline gap-x-6">
                          {b.phoneUrl && (
                            <Link href={b.phoneUrl} className="inline-flex min-h-11 items-center break-words font-display text-2xl hover:underline">{b.phone}</Link>
                          )}
                          {b.whatsappUrl && (
                            <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline decoration-secondary-900/40 underline-offset-4 transition-colors hover:decoration-secondary-900">
                              <Icon name="message-circle" size="xs" />
                              {w.label.whatsapp}
                            </Link>
                          )}
                        </dd>
                      </div>
                    )}
                    {b.emailUrl && (
                      <div className="flex flex-col gap-1 border-b border-secondary-900 py-4 sm:flex-row sm:items-baseline sm:gap-8">
                        <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90 sm:w-40 sm:shrink-0">{w.label.email}</dt>
                        <dd className="min-w-0">
                          <Link href={b.emailUrl} className="inline-flex min-h-11 items-center break-all font-display text-xl hover:underline sm:text-2xl">{b.email}</Link>
                        </dd>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="flex flex-col gap-1 border-b border-secondary-900 py-4 sm:flex-row sm:items-baseline sm:gap-8">
                        <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90 sm:w-40 sm:shrink-0">{w.label.address}</dt>
                        <dd className="min-w-0">
                          <p className="break-words py-2 font-display text-xl leading-snug sm:text-2xl">{b.fullAddress}</p>
                          {b.mapUrl && (
                            b.hasMap ? <BusinessMap className="w-full border border-secondary-900/30 bg-white" /> : (<Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline decoration-secondary-900/40 underline-offset-4 transition-colors hover:decoration-secondary-900">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                            </Link>)
                          )}
                        </dd>
                      </div>
                    )}
                    {b.hours && (
                      <div className="flex flex-col gap-1 border-b border-secondary-900 py-4 sm:flex-row sm:items-baseline sm:gap-8">
                        <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90 sm:w-40 sm:shrink-0">{w.label.hours}</dt>
                        <dd className="min-w-0 whitespace-pre-line break-words py-2 text-lg leading-relaxed">{b.hours}</dd>
                      </div>
                    )}
                  </dl>
                )}
                <div className="mt-12 border border-t-4 border-border-default border-t-secondary-900 bg-surface p-6 sm:p-10 md:mt-16">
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
