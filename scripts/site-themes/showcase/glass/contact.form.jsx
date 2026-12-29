// label: Ways to reach us beside the form
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="relative isolate overflow-hidden bg-gradient-to-br from-primary-100 via-surface to-accent-100 py-16 md:py-28">
          <div aria-hidden="true" className="absolute -start-24 -top-24 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -bottom-24 -end-24 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl gap-5 px-5 sm:px-8 lg:grid-cols-[5fr_7fr] lg:gap-8">
                <div className="h-full rounded-[2rem] bg-gradient-to-br from-primary-800 via-primary-900 to-secondary-900 p-7 text-white shadow-xl shadow-primary-900/20 sm:p-10">
                  <h2 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">{w.contact_title}</h2>
                  <p className="mt-4 text-base leading-relaxed text-white/90 text-pretty">{w.contact_lead}</p>
                  <ul className="mt-8 flex flex-col gap-3">
                    {b.phoneUrl && (
                      <li>
                        <Link href={b.phoneUrl} className="flex min-h-12 items-center gap-3 rounded-2xl bg-white px-5 py-3 text-base font-semibold text-secondary-900 transition hover:bg-primary-50">
                          <Icon name="phone" size="sm" className="shrink-0 text-primary-700" />
                          <span className="min-w-0 break-words">{b.phone}</span>
                        </Link>
                      </li>
                    )}
                    {b.whatsappUrl && (
                      <li>
                        <Link href={b.whatsappUrl} target="_blank" className="flex min-h-12 items-center gap-3 rounded-2xl border border-white/40 bg-white/10 px-5 py-3 text-base font-semibold text-white backdrop-blur-xl transition hover:bg-white/20">
                          <Icon name="message-circle" size="sm" className="shrink-0 text-white" />
                          <span>{w.label.whatsapp}</span>
                        </Link>
                      </li>
                    )}
                    {b.emailUrl && (
                      <li>
                        <Link href={b.emailUrl} className="flex min-h-12 items-center gap-3 rounded-2xl border border-white/40 bg-white/10 px-5 py-3 text-base font-semibold text-white backdrop-blur-xl transition hover:bg-white/20">
                          <Icon name="mail" size="sm" className="shrink-0 text-white" />
                          <span className="min-w-0 break-all">{b.email}</span>
                        </Link>
                      </li>
                    )}
                  </ul>
                  {b.hasMap && <BusinessMap className="mt-8 w-full overflow-hidden rounded-2xl border border-white/70 bg-white/80" />}
                </div>
                <div className="rounded-[2rem] border border-white/70 bg-white/70 p-6 shadow-xl shadow-primary-900/15 backdrop-blur-xl sm:p-10">
                  <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
