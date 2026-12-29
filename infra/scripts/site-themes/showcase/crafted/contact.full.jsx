// label: Every way to reach them on soft paper tiles, then the form on its own card
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-primary-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto max-w-5xl">
                <div className="max-w-2xl">
                  <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                </div>
                {(b.phoneUrl || b.whatsappUrl || b.emailUrl || b.fullAddress || b.hours) && (
                  <div className="mt-10 grid grid-cols-1 gap-4 md:mt-12 md:grid-cols-2">
                    {(b.phoneUrl || b.whatsappUrl) && (
                      <div className="rounded-2xl bg-surface p-5 shadow-sm shadow-secondary-900/5 sm:p-6 md:last:odd:col-span-2">
                        <p className="flex items-center gap-2 font-display text-base italic text-primary-700">
                          <Icon name="phone" size="xs" />
                          {w.label.phone}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-5">
                          {b.phoneUrl && <Link href={b.phoneUrl} className="inline-flex min-h-11 items-center break-words text-xl font-semibold hover:underline">{b.phone}</Link>}
                          {b.whatsappUrl && (
                            <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                              <Icon name="message-circle" size="xs" />
                              {w.label.whatsapp}
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                    {b.emailUrl && (
                      <div className="rounded-2xl bg-surface p-5 shadow-sm shadow-secondary-900/5 sm:p-6 md:last:odd:col-span-2">
                        <p className="flex items-center gap-2 font-display text-base italic text-primary-700">
                          <Icon name="mail" size="xs" />
                          {w.label.email}
                        </p>
                        <Link href={b.emailUrl} className="mt-2 inline-flex min-h-11 items-center break-all text-xl font-semibold hover:underline">{b.email}</Link>
                      </div>
                    )}
                    {b.fullAddress && (
                      <div className="rounded-2xl bg-surface p-5 shadow-sm shadow-secondary-900/5 sm:p-6 md:last:odd:col-span-2">
                        <p className="flex items-center gap-2 font-display text-base italic text-primary-700">
                          <Icon name="map-pin" size="xs" />
                          {w.label.address}
                        </p>
                        <p className="mt-2 break-words text-lg leading-snug">{b.fullAddress}</p>
                        {b.mapUrl && (
                          b.hasMap ? <BusinessMap className="mt-1 w-full overflow-hidden rounded-2xl border border-primary-700/20 bg-white" /> : (<Link href={b.mapUrl} target="_blank" className="mt-1 inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary-700 underline decoration-primary-700/40 underline-offset-4 hover:decoration-primary-700">
                            {w.label.directions}
                            <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                          </Link>)
                        )}
                      </div>
                    )}
                    {b.hours && (
                      <div className="rounded-2xl bg-surface p-5 shadow-sm shadow-secondary-900/5 sm:p-6 md:last:odd:col-span-2">
                        <p className="flex items-center gap-2 font-display text-base italic text-primary-700">
                          <Icon name="clock" size="xs" />
                          {w.label.hours}
                        </p>
                        <p className="mt-2 whitespace-pre-line break-words text-lg leading-relaxed">{b.hours}</p>
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-8 rounded-3xl rounded-ss-[3rem] bg-surface p-6 shadow-md shadow-secondary-900/5 sm:p-10 md:mt-10">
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
