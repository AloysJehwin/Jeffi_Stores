// label: Ways to reach them as chunky tilted pills beside the form on a bright card
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section id="contact" className="bg-white px-5 py-20 sm:px-8 md:py-28">
              <div className="mx-auto flex max-w-6xl flex-col gap-14 lg:flex-row lg:items-start lg:gap-16">
                <div className="min-w-0 lg:w-5/12 lg:shrink-0">
                  <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.contact_title}</h2>
                  <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.contact_lead}</p>
                  <div className="mt-8 flex flex-col items-start gap-3">
                    {b.phoneUrl && (
                      <Link href={b.phoneUrl} className="inline-flex min-h-14 max-w-full -rotate-1 items-center gap-3 rounded-full bg-primary-50 py-2 pe-6 ps-2 text-lg font-bold text-secondary-900 shadow-md shadow-primary-900/5 transition hover:rotate-0 hover:bg-primary-100">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
                          <Icon name="phone" size="sm" />
                        </span>
                        <span className="min-w-0 break-words">{b.phone}</span>
                      </Link>
                    )}
                    {b.whatsappUrl && (
                      <Link href={b.whatsappUrl} target="_blank" className="inline-flex min-h-14 max-w-full rotate-1 items-center gap-3 rounded-full bg-accent-100 py-2 pe-6 ps-2 text-lg font-bold text-secondary-900 shadow-md shadow-primary-900/5 transition hover:rotate-0 hover:bg-accent-200">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-400 text-secondary-900">
                          <Icon name="message-circle" size="sm" />
                        </span>
                        <span className="min-w-0 break-words">{w.label.whatsapp}</span>
                      </Link>
                    )}
                    {b.emailUrl && (
                      <Link href={b.emailUrl} className="inline-flex min-h-14 max-w-full -rotate-1 items-center gap-3 rounded-full bg-primary-50 py-2 pe-6 ps-2 text-lg font-bold text-secondary-900 shadow-md shadow-primary-900/5 transition hover:rotate-0 hover:bg-primary-100">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
                          <Icon name="mail" size="sm" />
                        </span>
                        <span className="min-w-0 break-all">{b.email}</span>
                      </Link>
                    )}
                  </div>
                  {b.hasMap && <BusinessMap className="mt-8 w-full overflow-hidden rounded-3xl bg-white shadow-lg shadow-primary-900/10" />}
                </div>
                <div className="relative min-w-0 lg:flex-1">
                  <span aria-hidden="true" className="absolute inset-0 rotate-2 rounded-[2rem] bg-accent-400" />
                  <div className="relative rounded-[2rem] bg-white p-6 shadow-xl shadow-primary-900/10 ring-1 ring-primary-900/5 sm:p-8">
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
