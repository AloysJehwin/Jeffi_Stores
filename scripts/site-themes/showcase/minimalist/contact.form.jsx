// label: Ways to reach us above a plain form
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="border-t border-border-default bg-surface-secondary py-16 md:py-28">
          <Business>
            {b => (
              <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                <div className="lg:col-span-5">
                  <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                    {w.label.contact}
                  </p>
                  <h2 className="mt-5 font-display text-3xl tracking-tight text-foreground sm:text-4xl lg:text-5xl text-balance">{w.contact_title}</h2>
                  <p className="mt-5 text-base leading-relaxed text-foreground-secondary md:text-lg text-pretty">{w.contact_lead}</p>
                  <ul className="mt-10 divide-y divide-border-default border-y border-border-default">
                    {b.phoneUrl && (
                      <li>
                        <Link href={b.phoneUrl} className="flex min-h-14 items-center gap-4 py-3 text-base text-foreground hover:text-primary-700">
                          <Icon name="phone" size="sm" strokeWidth={1.5} className="shrink-0 text-accent-700" />
                          <span className="break-words">{b.phone}</span>
                        </Link>
                      </li>
                    )}
                    {b.whatsappUrl && (
                      <li>
                        <Link href={b.whatsappUrl} target="_blank" className="flex min-h-14 items-center gap-4 py-3 text-base text-foreground hover:text-primary-700">
                          <Icon name="message-circle" size="sm" strokeWidth={1.5} className="shrink-0 text-accent-700" />
                          <span>{w.label.whatsapp}</span>
                        </Link>
                      </li>
                    )}
                    {b.emailUrl && (
                      <li>
                        <Link href={b.emailUrl} className="flex min-h-14 items-center gap-4 py-3 text-base text-foreground hover:text-primary-700">
                          <Icon name="mail" size="sm" strokeWidth={1.5} className="shrink-0 text-accent-700" />
                          <span className="min-w-0 break-all">{b.email}</span>
                        </Link>
                      </li>
                    )}
                  </ul>
                </div>
                <div className="rounded-md bg-surface p-6 sm:p-10 lg:col-span-7">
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
