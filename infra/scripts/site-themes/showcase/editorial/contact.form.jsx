// label: The ways to reach them as ruled lines beside an underlined form on a white sheet
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                <div className="lg:col-span-5">
                  <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-5 max-w-prose text-base leading-relaxed text-secondary-900/90 md:text-lg text-pretty">{w.contact_lead}</p>}
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <ul className="mt-10 border-t border-secondary-900">
                      {b.phoneUrl && (
                        <li className="border-b border-secondary-900">
                          <Link href={b.phoneUrl} className="group flex min-h-16 items-center gap-4 py-3">
                            <Icon name="phone" size="sm" className="shrink-0" />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90">{w.label.phone}</span>
                              <span className="mt-1 block break-words font-display text-2xl group-hover:underline">{b.phone}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                      {b.whatsappUrl && (
                        <li className="border-b border-secondary-900">
                          <Link href={b.whatsappUrl} target="_blank" className="group flex min-h-16 items-center gap-4 py-3">
                            <Icon name="message-circle" size="sm" className="shrink-0" />
                            <span className="min-w-0 break-words font-display text-2xl group-hover:underline">{w.label.whatsapp}</span>
                          </Link>
                        </li>
                      )}
                      {b.emailUrl && (
                        <li className="border-b border-secondary-900">
                          <Link href={b.emailUrl} className="group flex min-h-16 items-center gap-4 py-3">
                            <Icon name="mail" size="sm" className="shrink-0" />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90">{w.label.email}</span>
                              <span className="mt-1 block break-all font-display text-xl group-hover:underline sm:text-2xl">{b.email}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                  {b.hasMap && <BusinessMap className="mt-8 w-full border border-secondary-900/30 bg-white" />}
                </div>
                <div className="border border-t-4 border-border-default border-t-secondary-900 bg-surface p-6 sm:p-10 lg:col-span-7 lg:self-start">
                  <LeadForm className="grid grid-cols-1 gap-6" fields={["name", "phone", "email", "message"]} />
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
