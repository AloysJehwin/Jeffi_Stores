// label: The headline centred over three rounded pictures in a row like goods laid out on a market table, the middle one raised
// needs: photos3
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 px-5 pb-14 pt-10 text-secondary-900 sm:px-8 md:pb-20 md:pt-16">
              <div className="mx-auto max-w-6xl">
                <div className="mx-auto max-w-3xl text-center">
                  <h1 className="break-words font-display text-5xl font-medium leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mt-4 font-display text-lg italic text-secondary-900/90">
                    <span>{w.eyebrow}</span>
                    {b.location && <span> · {b.location}</span>}
                  </p>
                  <p className="mx-auto mt-6 max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                  <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg bg-primary-700 px-6 text-base font-semibold text-white transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg border-2 border-primary-700 bg-surface px-6 text-base font-semibold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white sm:grow-0 sm:basis-auto"
                    >
                      {w.cta2}
                    </Link>
                  </div>
                </div>
                <Reveal effect="fade-up" className="mt-12 flex items-end gap-3 pt-4 sm:gap-5 md:mt-16 md:gap-8 md:pt-8">
                  <BusinessPicture index={0}>
                    {p => p.image && (
                      <div className="relative aspect-[4/5] min-w-0 flex-1 overflow-hidden rounded-2xl rounded-ss-[2.5rem] bg-primary-100 shadow-lg shadow-secondary-900/10">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 30vw, 33vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                  <BusinessPicture index={1}>
                    {p => p.image && (
                      <div className="relative aspect-[4/5] min-w-0 flex-[1.25] -translate-y-4 overflow-hidden rounded-2xl bg-primary-100 shadow-xl shadow-secondary-900/15 md:-translate-y-8">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 36vw, 40vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                  <BusinessPicture index={2}>
                    {p => p.image && (
                      <div className="relative aspect-[4/5] min-w-0 flex-1 overflow-hidden rounded-2xl rounded-ee-[2.5rem] bg-primary-100 shadow-lg shadow-secondary-900/10">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 30vw, 33vw" className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                </Reveal>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
