// label: Every way to reach them in rounded tiles on a tinted panel, with the form
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section id="contact" className="bg-white px-3 py-16 sm:px-6 md:py-24">
              <div className="mx-auto max-w-6xl rounded-[2.5rem] bg-primary-50 px-5 py-12 sm:px-10 md:rounded-[3rem] md:py-16 lg:px-14">
                <div className="max-w-2xl">
                  <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.contact_title}</h2>
                  <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.contact_lead}</p>
                </div>
                <div className="mt-10 flex flex-col gap-8 md:mt-12 lg:flex-row lg:items-start lg:gap-10">
                  <div className="flex min-w-0 flex-wrap gap-3 lg:w-1/2 lg:shrink-0">
                    {b.phoneUrl && (
                      <Link href={b.phoneUrl} className="flex min-w-0 grow basis-[13rem] items-center gap-4 rounded-3xl bg-white p-4 shadow-md shadow-primary-900/5 transition hover:-rotate-1 sm:p-5">
                        <span className="flex h-12 w-12 shrink-0 -rotate-6 items-center justify-center rounded-2xl bg-primary-700 text-white">
                          <Icon name="phone" size="sm" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-secondary-900/80">{w.label.call}</span>
                          <span className="block text-lg font-bold text-secondary-900 break-words">{b.phone}</span>
                        </span>
                      </Link>
                    )}
                    {b.whatsappUrl && (
                      <Link href={b.whatsappUrl} target="_blank" className="flex min-w-0 grow basis-[13rem] items-center gap-4 rounded-3xl bg-white p-4 shadow-md shadow-primary-900/5 transition hover:rotate-1 sm:p-5">
                        <span className="flex h-12 w-12 shrink-0 rotate-6 items-center justify-center rounded-2xl bg-accent-400 text-secondary-900">
                          <Icon name="message-circle" size="sm" />
                        </span>
                        <span className="min-w-0 text-lg font-bold text-secondary-900 break-words">{w.label.whatsapp}</span>
                      </Link>
                    )}
                    {b.emailUrl && (
                      <Link href={b.emailUrl} className="flex min-w-0 grow basis-full items-center gap-4 rounded-3xl bg-white p-4 shadow-md shadow-primary-900/5 transition hover:-rotate-1 sm:p-5">
                        <span className="flex h-12 w-12 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-primary-700 text-white">
                          <Icon name="mail" size="sm" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-secondary-900/80">{w.label.email}</span>
                          <span className="block text-lg font-bold text-secondary-900 break-all">{b.email}</span>
                        </span>
                      </Link>
                    )}
                    {b.fullAddress && (
                      <div className="flex min-w-0 grow basis-full items-start gap-4 rounded-3xl bg-white p-4 shadow-md shadow-primary-900/5 sm:p-5">
                        <span className="flex h-12 w-12 shrink-0 rotate-3 items-center justify-center rounded-2xl bg-accent-400 text-secondary-900">
                          <Icon name="map-pin" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-secondary-900/80">{w.label.address}</span>
                          <span className="block text-lg font-bold leading-snug text-secondary-900 break-words">{b.fullAddress}</span>
                          {b.mapUrl && (
                            b.hasMap ? <BusinessMap className="mt-1 w-full overflow-hidden rounded-3xl bg-white shadow-lg shadow-primary-900/10" /> : (<Link href={b.mapUrl} target="_blank" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary-700 underline decoration-2 underline-offset-4">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" />
                            </Link>)
                          )}
                        </div>
                      </div>
                    )}
                    {b.hours && (
                      <div className="flex min-w-0 grow basis-[13rem] items-start gap-4 rounded-3xl bg-white p-4 shadow-md shadow-primary-900/5 sm:p-5">
                        <span className="flex h-12 w-12 shrink-0 -rotate-6 items-center justify-center rounded-2xl bg-primary-700 text-white">
                          <Icon name="clock" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-secondary-900/80">{w.label.hours}</span>
                          <span className="block whitespace-pre-line text-lg font-bold leading-snug text-secondary-900 break-words">{b.hours}</span>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 rounded-[2rem] bg-white p-6 shadow-lg shadow-primary-900/10 sm:p-8 lg:flex-1">
                    <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                  </div>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
