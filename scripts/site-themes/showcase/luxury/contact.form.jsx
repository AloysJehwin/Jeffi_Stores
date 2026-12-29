// label: A quiet ruled list of the ways to reach them beside the form in a thin frame
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section id="contact" className="bg-surface py-20 text-secondary-900 md:py-28">
              <div className="mx-auto grid max-w-6xl gap-14 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                <div className="min-w-0 lg:col-span-5">
                  <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.contact_title}</h2>
                  <span aria-hidden="true" className="mt-6 block h-px w-12 bg-primary-700" />
                  {w.contact_lead && <p className="mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.contact_lead}</p>}
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <ul className="mt-10 border-t border-border-default">
                      {b.phoneUrl && (
                        <li className="border-b border-border-default">
                          <Link href={b.phoneUrl} className="flex min-h-14 items-center justify-between gap-4 py-3 transition-colors hover:text-primary-700">
                            <span className="shrink-0 text-xs font-medium uppercase tracking-[0.24em] text-secondary-900/90">{w.label.phone}</span>
                            <span className="min-w-0 break-words text-end font-display text-lg sm:text-xl">{b.phone}</span>
                          </Link>
                        </li>
                      )}
                      {b.whatsappUrl && (
                        <li className="border-b border-border-default">
                          <Link href={b.whatsappUrl} target="_blank" className="flex min-h-14 items-center justify-between gap-4 py-3 transition-colors hover:text-primary-700">
                            <span className="shrink-0 text-xs font-medium uppercase tracking-[0.24em] text-secondary-900/90">{w.label.whatsapp}</span>
                            <Icon name="message-circle" size="sm" />
                          </Link>
                        </li>
                      )}
                      {b.emailUrl && (
                        <li className="border-b border-border-default">
                          <Link href={b.emailUrl} className="flex min-h-14 items-center justify-between gap-4 py-3 transition-colors hover:text-primary-700">
                            <span className="shrink-0 text-xs font-medium uppercase tracking-[0.24em] text-secondary-900/90">{w.label.email}</span>
                            <span className="min-w-0 break-all text-end font-display text-lg sm:text-xl">{b.email}</span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                  {b.hasMap && <BusinessMap className="mt-8 w-full border border-secondary-900/30 bg-white" />}
                </div>
                <div className="min-w-0 border border-border-default p-6 sm:p-10 lg:col-span-7">
                  <LeadForm className="grid grid-cols-1 gap-6 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
