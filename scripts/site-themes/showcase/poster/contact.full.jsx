// label: Every way to reach them on solid tiles in turning colours, the phone, the mail, the address with directions and the hours, two to a row and always closed, beside the form on wide screens and over it on a phone
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto max-w-7xl">
                <header className="max-w-4xl">
                  <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-primary-700 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                </header>
                <div className="mt-10 flex flex-col gap-10 md:mt-14 lg:flex-row lg:items-start lg:gap-12">
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                    <div className="flex flex-wrap gap-2 sm:gap-3 lg:w-7/12 lg:shrink-0">
                      {(b.phoneUrl || b.whatsappUrl) && (
                        <div className="flex min-w-0 grow basis-full flex-col justify-between gap-6 bg-primary-700 p-6 text-white sm:basis-[45%] sm:p-7 [&:nth-child(3n+2)]:bg-accent-400 [&:nth-child(3n+2)]:text-secondary-900 [&:nth-child(3n)]:bg-secondary-900">
                          <p className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide opacity-90">
                            <Icon name="phone" size="xs" />
                            {w.label.phone}
                          </p>
                          <div className="flex flex-col items-start gap-1">
                            {b.phoneUrl && <Link href={b.phoneUrl} className="inline-flex min-h-11 items-center break-words font-display text-3xl/[1] font-normal tracking-tight decoration-2 underline-offset-4 hover:underline">{b.phone}</Link>}
                            {b.whatsappUrl && (
                              <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 font-semibold underline decoration-2 underline-offset-4">
                                <Icon name="message-circle" size="xs" />
                                {w.label.whatsapp}
                              </Link>
                            )}
                          </div>
                        </div>
                      )}
                      {b.emailUrl && (
                        <div className="flex min-w-0 grow basis-full flex-col justify-between gap-6 bg-primary-700 p-6 text-white sm:basis-[45%] sm:p-7 [&:nth-child(3n+2)]:bg-accent-400 [&:nth-child(3n+2)]:text-secondary-900 [&:nth-child(3n)]:bg-secondary-900">
                          <p className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide opacity-90">
                            <Icon name="mail" size="xs" />
                            {w.label.email}
                          </p>
                          <Link href={b.emailUrl} className="inline-flex min-h-11 items-center break-all text-xl font-semibold decoration-2 underline-offset-4 hover:underline">{b.email}</Link>
                        </div>
                      )}
                      {b.fullAddress && (
                        <div className="flex min-w-0 grow basis-full flex-col justify-between gap-6 bg-primary-700 p-6 text-white sm:basis-[45%] sm:p-7 [&:nth-child(3n+2)]:bg-accent-400 [&:nth-child(3n+2)]:text-secondary-900 [&:nth-child(3n)]:bg-secondary-900">
                          <p className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide opacity-90">
                            <Icon name="map-pin" size="xs" />
                            {w.label.address}
                          </p>
                          <div>
                            <p className="break-words font-display text-2xl/[1.1] font-normal uppercase tracking-tight">{b.fullAddress}</p>
                            {b.mapUrl && (
                              <Link href={b.mapUrl} target="_blank" className="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold underline decoration-2 underline-offset-4">
                                {w.label.directions}
                                <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                              </Link>
                            )}
                          </div>
                        </div>
                      )}
                      {b.hours && (
                        <div className="flex min-w-0 grow basis-full flex-col justify-between gap-6 bg-primary-700 p-6 text-white sm:basis-[45%] sm:p-7 [&:nth-child(3n+2)]:bg-accent-400 [&:nth-child(3n+2)]:text-secondary-900 [&:nth-child(3n)]:bg-secondary-900">
                          <p className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide opacity-90">
                            <Icon name="clock" size="xs" />
                            {w.label.hours}
                          </p>
                          <p className="whitespace-pre-line break-words text-lg font-semibold leading-relaxed">{b.hours}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 border-t-8 border-primary-700 pt-8">
                    <LeadForm className="grid grid-cols-1 gap-5 sm:grid-cols-2" fields={["name", "phone", "message"]} />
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
