// label: The headline in a big rounded speech bubble among playful dots, said by the business below it
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="relative bg-primary-50 px-5 pb-16 pt-8 sm:px-8 md:pb-24 md:pt-16">
              <span aria-hidden="true" className="absolute start-[5%] top-3 h-4 w-4 rounded-full bg-accent-400 md:top-6 md:h-6 md:w-6" />
              <span aria-hidden="true" className="absolute end-[7%] top-4 h-10 w-10 rounded-full bg-primary-200 md:top-8 md:h-20 md:w-20" />
              <span aria-hidden="true" className="absolute bottom-8 end-[12%] h-6 w-6 rounded-full bg-primary-700 md:bottom-14 md:h-9 md:w-9" />
              <span aria-hidden="true" className="absolute bottom-40 start-[3%] hidden h-14 w-14 rounded-full bg-accent-400 md:block" />
              <span aria-hidden="true" className="absolute end-[3%] top-1/2 hidden h-5 w-5 rounded-full bg-accent-400 lg:block" />
              <span aria-hidden="true" className="absolute start-[9%] top-[38%] hidden h-3 w-3 rounded-full bg-primary-700 lg:block" />
              <div className="relative mx-auto max-w-4xl">
                <div className="relative rounded-[2.5rem] bg-white px-6 pb-10 pt-10 text-center shadow-xl shadow-primary-900/10 sm:px-12 md:rounded-[3.5rem] md:px-16 md:pb-14 md:pt-16">
                  <h1 className="mx-auto max-w-3xl font-display text-5xl font-bold leading-[1.05] tracking-tight text-secondary-900 text-balance break-words sm:text-6xl lg:text-7xl">{w.headline}</h1>
                  <p className="mx-auto mt-5 max-w-prose text-lg text-secondary-900/80 text-pretty md:text-xl">{w.lead}</p>
                  <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full bg-primary-700 px-7 text-base font-bold text-white shadow-lg shadow-primary-900/20 transition hover:-translate-y-0.5 hover:bg-primary-800 sm:grow-0">
                      <Icon name={w.reach.icon} size="sm" />
                      <span>{w.cta}</span>
                    </Link>
                    <Link href="#services" className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full bg-accent-400 px-7 text-base font-bold text-secondary-900 transition hover:-translate-y-0.5 sm:grow-0">
                      {w.cta2}
                    </Link>
                  </div>
                  <span aria-hidden="true" className="absolute -bottom-3 start-12 h-8 w-8 rotate-45 rounded-md bg-white md:-bottom-4 md:start-16 md:h-10 md:w-10" />
                </div>
                <Reveal effect="fade-up" className="mt-8 flex items-center gap-3 ps-8 md:mt-10 md:ps-12">
                  {b.logo ? (
                    <span className="flex h-14 w-14 shrink-0 -rotate-6 items-center justify-center overflow-hidden rounded-full bg-white p-2 shadow-md shadow-primary-900/10">
                      <Image src={b.logo} alt="" fit="contain" sizes="56px" priority className="h-full w-full" />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="flex h-14 w-14 shrink-0 -rotate-6 items-center justify-center rounded-full bg-accent-400 font-display text-2xl font-bold text-secondary-900 shadow-md shadow-primary-900/10">{b.initial}</span>
                  )}
                  <p className="min-w-0 text-sm text-secondary-900/80">
                    <span className="block font-display text-lg font-bold text-secondary-900 break-words">{b.name}</span>
                    <span className="block break-words">{w.eyebrow}</span>
                  </p>
                </Reveal>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
