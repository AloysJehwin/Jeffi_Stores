// label: A shop window on a strong colour band: the headline and the actions beside one large picture and two smaller ones stacked
// needs: photos3
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-700 text-white">
              <div className="mx-auto grid max-w-6xl gap-8 px-4 pb-12 pt-10 sm:px-6 md:grid-cols-12 md:items-center md:gap-10 md:pb-16 md:pt-14">
                <div className="md:col-span-5 md:only:col-span-12 md:only:max-w-4xl">
                  <Reveal effect="fade-up">
                    <h1 className="break-words font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl text-balance">{w.headline}</h1>
                    <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.lead}</p>
                  </Reveal>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-md bg-accent-400 px-5 text-base font-bold text-secondary-900 transition-colors hover:bg-accent-300"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-md border-2 border-white/80 px-5 text-base font-bold text-white transition-colors hover:bg-white hover:text-primary-700"
                    >
                      {w.cta2}
                    </Link>
                  </div>
                  <p className="mt-6 flex flex-wrap gap-2">
                    <span className="rounded-md bg-secondary-900 px-2.5 py-1 text-sm font-bold text-white">{w.eyebrow}</span>
                    {b.location && <span className="rounded-md bg-secondary-900 px-2.5 py-1 text-sm font-bold text-white">{b.location}</span>}
                  </p>
                </div>
                <BusinessPicture index={0}>
                  {p => p.image && (
                    <div className="flex aspect-[4/3] gap-2 sm:gap-3 md:col-span-7">
                      <div className="relative min-w-0 flex-[2] overflow-hidden rounded-md bg-primary-800">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 40vw, 66vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2 empty:hidden sm:gap-3">
                        <BusinessPicture index={1}>
                          {q => q.image && (
                            <div className="relative min-h-0 flex-1 overflow-hidden rounded-md bg-primary-800">
                              <div className="absolute inset-0">
                                <Image src={q.image} alt={q.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 20vw, 33vw" priority className="h-full w-full object-cover" />
                              </div>
                            </div>
                          )}
                        </BusinessPicture>
                        <BusinessPicture index={2}>
                          {q => q.image && (
                            <div className="relative min-h-0 flex-1 overflow-hidden rounded-md bg-primary-800">
                              <div className="absolute inset-0">
                                <Image src={q.image} alt={q.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 20vw, 33vw" className="h-full w-full object-cover" />
                              </div>
                            </div>
                          )}
                        </BusinessPicture>
                      </div>
                    </div>
                  )}
                </BusinessPicture>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
