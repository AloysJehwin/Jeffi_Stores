// label: The ways to reach them as solid blocks, the phone on a bright one, WhatsApp on a loud one and the mail on a dark one, beside the form under a thick bright rule; on a phone the blocks first
// needs:
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <Business>
            {b => (
              <div className="mx-auto max-w-7xl">
                <header className="max-w-4xl">
                  <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-primary-700 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.contact_title}</h2>
                  {w.contact_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.contact_lead}</p>}
                </header>
                <div className="mt-10 flex flex-col gap-10 md:mt-14 lg:flex-row lg:items-start lg:gap-12">
                  {(b.phoneUrl || b.whatsappUrl || b.emailUrl) && (
                    <div className="flex flex-col gap-2 sm:gap-3 lg:w-5/12 lg:shrink-0">
                      {b.phoneUrl && (
                        <Link href={b.phoneUrl} className="flex flex-col gap-5 bg-primary-700 p-6 text-white transition-colors hover:bg-secondary-900 sm:p-8">
                          <span className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-white/90">
                            <Icon name="phone" size="xs" />
                            {w.label.phone}
                          </span>
                          <span className="break-words font-display text-3xl/[1] font-normal tracking-tight sm:text-4xl/[1]">{b.phone}</span>
                        </Link>
                      )}
                      {b.whatsappUrl && (
                        <Link href={b.whatsappUrl} target="_blank" className="flex min-h-16 items-center justify-between gap-4 bg-accent-400 px-6 py-4 text-secondary-900 transition-colors hover:bg-white sm:px-8">
                          <span className="flex min-w-0 items-center gap-3 break-words font-display text-2xl/[1] font-normal uppercase tracking-tight">
                            <Icon name="message-circle" size="sm" className="shrink-0" />
                            {w.label.whatsapp}
                          </span>
                          <Icon name="arrow-up-right" size="sm" className="shrink-0 rtl:-scale-x-100" />
                        </Link>
                      )}
                      {b.emailUrl && (
                        <Link href={b.emailUrl} className="group flex flex-col gap-5 bg-secondary-900 p-6 text-white sm:p-8">
                          <span className="flex items-center gap-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-accent-400">
                            <Icon name="mail" size="xs" />
                            {w.label.email}
                          </span>
                          <span className="break-all text-xl font-semibold decoration-2 underline-offset-4 group-hover:underline sm:text-2xl">{b.email}</span>
                        </Link>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 border-t-8 border-primary-700 pt-8">
                    <LeadForm className="grid grid-cols-1 gap-5 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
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
