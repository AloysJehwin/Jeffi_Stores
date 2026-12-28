// label: A big rounded picture with what the business is on a tilted sticker over its corner, the headline beside it
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 px-5 pb-16 pt-8 sm:px-8 md:pb-24 md:pt-14">
              <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2 md:gap-14 lg:gap-20">
                <div className="min-w-0">
                  <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight text-secondary-900 text-balance break-words sm:text-6xl md:text-5xl lg:text-6xl">{w.headline}</h1>
                  <p className="mt-5 max-w-prose text-lg text-secondary-900/80 text-pretty md:text-xl">{w.lead}</p>
                  <div className="mt-8 flex flex-wrap gap-3">
                    <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full bg-primary-700 px-7 text-base font-bold text-white shadow-lg shadow-primary-900/20 transition hover:-translate-y-0.5 hover:bg-primary-800 sm:grow-0">
                      <Icon name={w.reach.icon} size="sm" />
                      <span>{w.cta}</span>
                    </Link>
                    <Link href="#services" className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-bold text-secondary-900 shadow-md shadow-primary-900/10 transition hover:-translate-y-0.5 sm:grow-0">
                      {w.cta2}
                    </Link>
                  </div>
                </div>
                <BusinessPicture index={0}>
                  {p => (
                    <Reveal effect="zoom" className="relative mx-auto w-full max-w-md pt-5 md:max-w-none">
                      <span aria-hidden="true" className="absolute inset-x-3 bottom-0 top-9 rotate-3 rounded-[2.5rem] bg-primary-200 md:rounded-[3rem]" />
                      {p.image ? (
                        <div className="relative overflow-hidden rounded-[2.5rem] shadow-xl shadow-primary-900/15 md:rounded-[3rem]">
                          <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 768px) 45vw, 100vw" priority />
                        </div>
                      ) : (
                        <div className="relative flex aspect-[4/5] items-center justify-center rounded-[2.5rem] bg-white shadow-xl shadow-primary-900/15 md:rounded-[3rem]">
                          {b.logo ? (
                            <Image src={b.logo} alt={b.name} fit="contain" sizes="240px" priority className="h-auto w-1/2" />
                          ) : (
                            <span aria-hidden="true" className="font-display text-8xl font-bold text-primary-700">{b.initial}</span>
                          )}
                        </div>
                      )}
                      <span className="absolute start-4 top-0 z-10 max-w-[85%] -rotate-6 rounded-full bg-accent-400 px-5 py-2.5 font-display text-base font-bold text-secondary-900 shadow-lg shadow-primary-900/15 sm:start-6 sm:text-lg">
                        {w.eyebrow}
                      </span>
                    </Reveal>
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
