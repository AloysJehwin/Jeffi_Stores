// label: Compact solid rows for each way to reach them, call first, beside the form
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-12 lg:gap-10">
                <div className="lg:col-span-5">
                  <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <ul className="mt-6 flex flex-col gap-2">
                      {b.phoneUrl && (
                        <li>
                          <Link href={b.phoneUrl} className="flex min-h-14 items-center gap-3 rounded-md bg-primary-700 px-4 py-2 text-white transition-colors hover:bg-primary-800">
                            <Icon name="phone" size="sm" />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-white/90">{w.label.phone}</span>
                              <span className="block break-words text-lg font-bold">{b.phone}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                      {b.whatsappUrl && (
                        <li>
                          <Link href={b.whatsappUrl} target="_blank" className="flex min-h-14 items-center gap-3 rounded-md bg-accent-400 px-4 py-2 text-secondary-900 transition-colors hover:bg-accent-300">
                            <Icon name="message-circle" size="sm" />
                            <span className="min-w-0 break-words text-lg font-bold">{w.label.whatsapp}</span>
                          </Link>
                        </li>
                      )}
                      {b.emailUrl && (
                        <li>
                          <Link href={b.emailUrl} className="flex min-h-14 items-center gap-3 rounded-md border border-secondary-900/15 bg-surface px-4 py-2 transition-colors hover:bg-primary-50">
                            <Icon name="mail" size="sm" className="text-primary-700" />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-secondary-900/90">{w.label.email}</span>
                              <span className="block break-all text-lg font-bold">{b.email}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                  {b.hasMap && <BusinessMap className="mt-8 w-full overflow-hidden rounded-lg border border-secondary-900/15 bg-white" />}
                </div>
                <div className="rounded-lg border border-secondary-900/15 bg-surface p-5 sm:p-8 lg:col-span-7 lg:self-start">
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
