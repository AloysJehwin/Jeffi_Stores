// label: Three tilted pictures scattered beside the headline, a tidy overlapping row on a phone
// needs: photos3
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 px-5 pb-16 pt-8 sm:px-8 md:pb-24 md:pt-12">
              <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row-reverse lg:items-center lg:gap-14">
                <Reveal effect="fade-up" className="mx-auto w-full max-w-xl lg:w-[54%] lg:max-w-none lg:shrink-0">
                  <div className="flex items-start justify-center pt-2 lg:relative lg:block lg:aspect-[6/5] lg:pt-0">
                    <BusinessPicture index={0}>
                      {p => (
                        <div className="relative z-10 w-[38%] shrink-0 -rotate-3 rounded-3xl bg-white p-1.5 shadow-xl shadow-primary-900/15 ring-1 ring-primary-900/5 sm:p-2 lg:absolute lg:start-0 lg:top-[4%] lg:w-[50%]">
                          {p.image ? (
                            <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 1024px) 28vw, 40vw" priority className="rounded-[1.25rem]" />
                          ) : (
                            <div aria-hidden="true" className="flex aspect-[4/5] items-center justify-center rounded-[1.25rem] bg-accent-400 font-display text-5xl font-bold text-secondary-900 lg:text-8xl">{b.initial}</div>
                          )}
                        </div>
                      )}
                    </BusinessPicture>
                    <BusinessPicture index={1}>
                      {p => (
                        <div className="relative z-20 -ms-[6%] mt-8 w-[34%] shrink-0 rotate-3 rounded-3xl bg-white p-1.5 shadow-xl shadow-primary-900/15 ring-1 ring-primary-900/5 sm:p-2 lg:absolute lg:end-0 lg:top-[14%] lg:ms-0 lg:mt-0 lg:w-[42%]">
                          {p.image ? (
                            <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 1024px) 24vw, 36vw" className="rounded-[1.25rem]" />
                          ) : (
                            <div aria-hidden="true" className="flex aspect-[4/5] items-center justify-center rounded-[1.25rem] bg-primary-200 font-display text-5xl font-bold text-secondary-900 lg:text-7xl">{b.initial}</div>
                          )}
                        </div>
                      )}
                    </BusinessPicture>
                    <BusinessPicture index={2}>
                      {p => (
                        <div className="relative z-30 -ms-[6%] mt-2 w-[32%] shrink-0 -rotate-2 rounded-3xl bg-white p-1.5 shadow-xl shadow-primary-900/15 ring-1 ring-primary-900/5 sm:p-2 lg:absolute lg:bottom-0 lg:start-[26%] lg:ms-0 lg:mt-0 lg:w-[38%]">
                          {p.image ? (
                            <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 1024px) 22vw, 34vw" className="rounded-[1.25rem]" />
                          ) : (
                            <div aria-hidden="true" className="flex aspect-[4/5] items-center justify-center rounded-[1.25rem] bg-primary-100 font-display text-5xl font-bold text-secondary-900 lg:text-7xl">{b.initial}</div>
                          )}
                        </div>
                      )}
                    </BusinessPicture>
                  </div>
                </Reveal>
                <div className="min-w-0 lg:flex-1">
                  <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight text-secondary-900 text-balance break-words sm:text-6xl lg:text-5xl xl:text-6xl">{w.headline}</h1>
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
                  <div className="mt-8 flex items-center gap-3">
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 rotate-6 items-center justify-center rounded-full bg-accent-400 font-display text-lg font-bold text-secondary-900">{b.initial}</span>
                    <p className="min-w-0 text-sm text-secondary-900/80">
                      <span className="block font-display text-base font-bold text-secondary-900 break-words">{b.name}</span>
                      <span className="block break-words">{w.eyebrow}</span>
                    </p>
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
