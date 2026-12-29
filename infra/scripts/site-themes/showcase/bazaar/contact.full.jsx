// label: Every way to reach them on compact outlined tiles, then the form below
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-primary-50 px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl">
                <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
                  <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                </div>
                {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                  <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {(b.phoneUrl || b.whatsappUrl) && (
                      <div className="rounded-lg border border-secondary-900/15 bg-surface p-4 sm:p-5 md:last:odd:col-span-2">
                        <p className="inline-flex items-center gap-1.5 rounded-md bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">
                          <Icon name="phone" size="xs" />
                          {w.label.phone}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-5">
                          {b.phoneUrl && <Link href={b.phoneUrl} className="inline-flex min-h-11 items-center break-words text-xl font-bold hover:underline">{b.phone}</Link>}
                          {b.whatsappUrl && (
                            <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-11 items-center gap-1.5 text-base font-bold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                              <Icon name="message-circle" size="xs" />
                              {w.label.whatsapp}
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                    {b.emailUrl && (
                      <div className="rounded-lg border border-secondary-900/15 bg-surface p-4 sm:p-5 md:last:odd:col-span-2">
                        <p className="inline-flex items-center gap-1.5 rounded-md bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">
                          <Icon name="mail" size="xs" />
                          {w.label.email}
                        </p>
                        <Link href={b.emailUrl} className="mt-2 flex min-h-11 items-center break-all text-xl font-bold hover:underline">{b.email}</Link>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="rounded-lg border border-secondary-900/15 bg-surface p-4 sm:p-5 md:last:odd:col-span-2">
                        <p className="inline-flex items-center gap-1.5 rounded-md bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">
                          <Icon name="map-pin" size="xs" />
                          {w.label.address}
                        </p>
                        <p className="mt-2 break-words text-base font-semibold leading-snug">{b.fullAddress}</p>
                        {b.mapUrl && (
                          b.hasMap ? <BusinessMap className="mt-1 w-full overflow-hidden rounded-lg border border-secondary-900/15 bg-white" /> : (<Link href={b.mapUrl} target="_blank" className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                            {w.label.directions}
                            <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                          </Link>)
                        )}
                      </div>
                    )}
                    {b.hours && (
                      <div className="rounded-lg border border-secondary-900/15 bg-surface p-4 sm:p-5 md:last:odd:col-span-2">
                        <p className="inline-flex items-center gap-1.5 rounded-md bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">
                          <Icon name="clock" size="xs" />
                          {w.label.hours}
                        </p>
                        <p className="mt-2 whitespace-pre-line break-words text-base font-semibold leading-relaxed">{b.hours}</p>
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-4 rounded-lg border border-secondary-900/15 bg-surface p-5 sm:p-8">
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
