// label: Every way to reach them on pastel rounded tiles, then the form in a white card
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto max-w-5xl">
                <div className="mx-auto max-w-2xl text-center">
                  <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                </div>
                {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                  <div className="mt-10 grid grid-cols-1 gap-4 md:mt-12 md:grid-cols-2">
                    {(b.phoneUrl || b.whatsappUrl) && (
                      <div className="flex gap-4 rounded-3xl bg-primary-50 p-5 sm:p-6 md:last:odd:col-span-2">
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                          <Icon name="phone" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary-700">{w.label.phone}</p>
                          {b.phoneUrl && <Link href={b.phoneUrl} className="inline-flex min-h-11 items-center break-words text-lg font-semibold hover:underline">{b.phone}</Link>}
                          {b.whatsappUrl && (
                            <Link href={b.whatsappUrl} target="_blank" className="flex min-h-11 items-center gap-1.5 text-base font-semibold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                              <Icon name="message-circle" size="xs" />
                              {w.label.whatsapp}
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                    {b.emailUrl && (
                      <div className="flex gap-4 rounded-3xl bg-primary-50 p-5 sm:p-6 md:last:odd:col-span-2">
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                          <Icon name="mail" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary-700">{w.label.email}</p>
                          <Link href={b.emailUrl} className="flex min-h-11 items-center break-all text-lg font-semibold hover:underline">{b.email}</Link>
                        </div>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="flex gap-4 rounded-3xl bg-primary-50 p-5 sm:p-6 md:last:odd:col-span-2">
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                          <Icon name="map-pin" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary-700">{w.label.address}</p>
                          <p className="mt-1 break-words text-base font-semibold leading-snug">{b.fullAddress}</p>
                          {b.mapUrl && (
                            b.hasMap ? <BusinessMap className="w-full overflow-hidden rounded-3xl bg-white shadow-md shadow-primary-900/10" /> : (<Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                              {w.label.directions}
                              <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                            </Link>)
                          )}
                        </div>
                      </div>
                    )}
                    {b.hours && (
                      <div className="flex gap-4 rounded-3xl bg-primary-50 p-5 sm:p-6 md:last:odd:col-span-2">
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                          <Icon name="clock" size="sm" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary-700">{w.label.hours}</p>
                          <p className="mt-1 whitespace-pre-line break-words text-base font-semibold leading-relaxed">{b.hours}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-6 rounded-[2rem] bg-white p-6 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 sm:p-10">
                  <LeadForm className="grid grid-cols-1 gap-5 sm:grid-cols-2" fields={["name", "phone", "message"]} />
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
