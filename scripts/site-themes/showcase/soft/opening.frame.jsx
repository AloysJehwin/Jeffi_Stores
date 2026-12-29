// label: A wide picture with rounded corners across the page, a white rounded card holding the headline and the actions resting on its lower edge
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface px-4 pb-14 pt-6 text-secondary-900 sm:px-8 md:pb-20 md:pt-10">
              <BusinessPicture index={0}>
                {p => (
                  <div className="mx-auto max-w-6xl">
                    {p.image && (
                      <div className="relative aspect-[16/9] overflow-hidden rounded-[2rem] bg-primary-50 lg:aspect-[21/9]">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                    <div className={p.image ? "relative mx-3 -mt-10 rounded-3xl bg-white p-6 shadow-xl shadow-primary-900/10 sm:mx-8 sm:-mt-16 sm:p-10 md:mx-auto md:-mt-24 md:max-w-3xl md:text-center" : "mx-auto max-w-3xl rounded-[2rem] bg-primary-50 px-6 py-12 text-center sm:px-12 md:py-16"}>
                      <Reveal effect="fade-up">
                        <h1 className="break-words font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl text-balance">{w.headline}</h1>
                        <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 md:mx-auto text-pretty">{w.lead}</p>
                      </Reveal>
                      <div className={p.image ? "mt-8 flex flex-wrap gap-3 md:justify-center" : "mt-8 flex flex-wrap justify-center gap-3"}>
                        <Link
                          href={w.reach.href}
                          target={w.reach.target}
                          className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-6 text-base font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto"
                        >
                          <Icon name={w.reach.icon} size="sm" />
                          {w.cta}
                        </Link>
                        <Link
                          href="#services"
                          className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-primary-700 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 transition-shadow hover:shadow-lg sm:grow-0 sm:basis-auto"
                        >
                          {w.cta2}
                        </Link>
                      </div>
                      <p className={p.image ? "mt-7 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-secondary-900/90 md:justify-center" : "mt-7 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-base text-secondary-900/90"}>
                        <span>{w.eyebrow}</span>
                        {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-200" />}
                        {b.location && <span>{b.location}</span>}
                      </p>
                    </div>
                  </div>
                )}
              </BusinessPicture>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
