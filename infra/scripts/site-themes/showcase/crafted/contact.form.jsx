// label: The ways to reach them as soft rounded rows beside the form on a paper card
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-12 lg:gap-16">
                <div className="lg:col-span-5">
                  <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <ul className="mt-8 flex flex-col gap-3">
                      {b.phoneUrl && (
                        <li>
                          <Link href={b.phoneUrl} className="group flex min-h-16 items-center gap-4 rounded-2xl bg-surface px-4 py-3 shadow-sm shadow-secondary-900/5 transition-colors hover:bg-primary-50">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
                              <Icon name="phone" size="sm" />
                            </span>
                            <span className="min-w-0">
                              <span className="block font-display text-sm italic text-secondary-900/90">{w.label.phone}</span>
                              <span className="block break-words text-lg font-semibold">{b.phone}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                      {b.whatsappUrl && (
                        <li>
                          <Link href={b.whatsappUrl} target="_blank" className="group flex min-h-16 items-center gap-4 rounded-2xl bg-surface px-4 py-3 shadow-sm shadow-secondary-900/5 transition-colors hover:bg-primary-50">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
                              <Icon name="message-circle" size="sm" />
                            </span>
                            <span className="min-w-0 break-words text-lg font-semibold">{w.label.whatsapp}</span>
                          </Link>
                        </li>
                      )}
                      {b.emailUrl && (
                        <li>
                          <Link href={b.emailUrl} className="group flex min-h-16 items-center gap-4 rounded-2xl bg-surface px-4 py-3 shadow-sm shadow-secondary-900/5 transition-colors hover:bg-primary-50">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
                              <Icon name="mail" size="sm" />
                            </span>
                            <span className="min-w-0">
                              <span className="block font-display text-sm italic text-secondary-900/90">{w.label.email}</span>
                              <span className="block break-all text-lg font-semibold">{b.email}</span>
                            </span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                  {b.hasMap && <BusinessMap className="mt-8 w-full overflow-hidden rounded-2xl border border-primary-700/20 bg-white" />}
                </div>
                <div className="rounded-3xl rounded-ss-[3rem] bg-surface p-6 shadow-md shadow-secondary-900/5 sm:p-10 lg:col-span-7 lg:self-start">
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
