// label: Channels as heavy buttons beside the form
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="border-b-4 border-secondary-900 bg-primary-50 py-12 text-secondary-900 md:py-20">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
                <div className="lg:col-span-5">
                  <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest">{w.label.contact}</p>
                  <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.contact_title}</h2>
                  <p className="mt-5 border-s-4 border-secondary-900 ps-4 text-base md:text-lg text-pretty">{w.contact_lead}</p>
                  <ul className="mt-8 flex flex-col gap-4">
                    {b.phoneUrl && (
                      <li>
                        <Link href={b.phoneUrl} className="flex min-h-14 items-center gap-3 border-2 border-secondary-900 bg-primary-500 px-5 font-display text-lg font-bold uppercase">
                          <Icon name="phone" size="md" className="shrink-0" />
                          <span className="min-w-0 break-words">{b.phone}</span>
                        </Link>
                      </li>
                    )}
                    {b.whatsappUrl && (
                      <li>
                        <Link href={b.whatsappUrl} target="_blank" className="flex min-h-14 items-center gap-3 border-2 border-secondary-900 bg-white px-5 font-display text-lg font-bold uppercase">
                          <Icon name="message-circle" size="md" className="shrink-0" />
                          {w.label.whatsapp}
                        </Link>
                      </li>
                    )}
                    {b.emailUrl && (
                      <li>
                        <Link href={b.emailUrl} className="flex min-h-14 items-center gap-3 border-2 border-secondary-900 bg-white px-5 font-mono text-base font-bold">
                          <Icon name="mail" size="md" className="shrink-0" />
                          <span className="min-w-0 break-all">{b.email}</span>
                        </Link>
                      </li>
                    )}
                  </ul>
                </div>
                <div className="relative self-start lg:col-span-7">
                  <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
                  <div className="relative border-4 border-secondary-900 bg-white p-6 sm:p-10">
                    <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                  </div>
                </div>
              </div>
            )}
          </Business>
        </section>
      )}
    </Words>
  )
}
