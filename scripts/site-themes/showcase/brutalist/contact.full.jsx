// label: Every way to reach us in heavy cells, then the form
// needs:
// facts: phone, email, address, hours
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="contact" className="border-b-4 border-secondary-900 bg-surface py-12 text-secondary-900 md:py-20">
          <Business>
            {b => (
              <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <header className="max-w-3xl">
                  <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest">{w.label.contact}</p>
                  <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.contact_title}</h2>
                  <p className="mt-5 border-s-4 border-secondary-900 ps-4 text-base md:text-lg text-pretty">{w.contact_lead}</p>
                </header>
                <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
                  <div className="flex flex-col border-4 border-secondary-900 lg:col-span-5">
                    {b.phoneUrl && (
                      <Link href={b.phoneUrl} className="flex min-h-16 items-center gap-3 border-b-4 border-secondary-900 bg-primary-500 px-5 font-display text-xl font-bold uppercase last:border-b-0">
                        <Icon name="phone" size="md" className="shrink-0" />
                        <span className="min-w-0 break-words">{b.phone}</span>
                      </Link>
                    )}
                    {b.whatsappUrl && (
                      <Link href={b.whatsappUrl} target="_blank" className="flex min-h-16 items-center gap-3 border-b-4 border-secondary-900 bg-white px-5 font-display text-xl font-bold uppercase last:border-b-0">
                        <Icon name="message-circle" size="md" className="shrink-0" />
                        {w.label.whatsapp}
                      </Link>
                    )}
                    {b.emailUrl && (
                      <Link href={b.emailUrl} className="flex min-h-16 items-center gap-3 border-b-4 border-secondary-900 bg-white px-5 font-mono text-base font-bold last:border-b-0">
                        <Icon name="mail" size="md" className="shrink-0" />
                        <span className="min-w-0 break-all">{b.email}</span>
                      </Link>
                    )}
                    {b.fullAddress && (
                      <div className="border-b-4 border-secondary-900 bg-white p-5 last:border-b-0">
                        <p className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                          <Icon name="map-pin" size="sm" />
                          {w.label.address}
                        </p>
                        <p className="mt-2 break-words text-lg font-medium">{b.fullAddress}</p>
                        <Link href={b.mapUrl} target="_blank" className="mt-3 inline-flex min-h-11 items-center gap-2 font-mono text-sm font-bold uppercase tracking-wider underline decoration-2 underline-offset-4">
                          {w.label.directions}
                          <Icon name="arrow-up-right" size="sm" />
                        </Link>
                      </div>
                    )}
                    {b.hours && (
                      <div className="bg-accent-500 p-5">
                        <p className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
                          <Icon name="clock" size="sm" />
                          {w.label.hours}
                        </p>
                        <p className="mt-2 whitespace-pre-line break-words text-lg font-bold uppercase">{b.hours}</p>
                      </div>
                    )}
                  </div>
                  <div className="relative self-start lg:col-span-7">
                    <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
                    <div className="relative border-4 border-secondary-900 bg-white p-6 sm:p-10">
                      <LeadForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" fields={["name", "phone", "email", "message"]} />
                    </div>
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
