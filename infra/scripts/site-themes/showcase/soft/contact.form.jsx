// label: Soft rounded rows with white icon circles, call first, beside the form
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-12 lg:gap-12">
                <div className="lg:col-span-5">
                  <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <ul className="mt-8 flex flex-col gap-3">
                      {b.phoneUrl && (
                        <li>
                          <Link href={b.phoneUrl} className="flex min-h-16 items-center gap-4 rounded-3xl bg-primary-50 px-4 py-3 transition-shadow hover:shadow-md hover:shadow-primary-900/5">
                            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                              <Icon name="phone" size="sm" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-primary-700">{w.label.phone}</span>
                              <span className="block break-words text-lg font-semibold">{b.phone}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                      {b.whatsappUrl && (
                        <li>
                          <Link href={b.whatsappUrl} target="_blank" className="flex min-h-16 items-center gap-4 rounded-3xl bg-primary-50 px-4 py-3 transition-shadow hover:shadow-md hover:shadow-primary-900/5">
                            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                              <Icon name="message-circle" size="sm" />
                            </span>
                            <span className="min-w-0 break-words text-lg font-semibold">{w.label.whatsapp}</span>
                          </Link>
                        </li>
                      )}
                      {b.emailUrl && (
                        <li>
                          <Link href={b.emailUrl} className="flex min-h-16 items-center gap-4 rounded-3xl bg-primary-50 px-4 py-3 transition-shadow hover:shadow-md hover:shadow-primary-900/5">
                            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700">
                              <Icon name="mail" size="sm" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-primary-700">{w.label.email}</span>
                              <span className="block break-all text-lg font-semibold">{b.email}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                  {b.hasMap && <BusinessMap className="mt-8 w-full overflow-hidden rounded-3xl bg-white shadow-md shadow-primary-900/10" />}
                </div>
                <div className="rounded-[2rem] bg-white p-6 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 sm:p-8 lg:col-span-7 lg:self-start">
                  <LeadForm className="grid grid-cols-1 gap-5" fields={["name", "phone", "email", "message"]} />
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
