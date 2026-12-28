// label: A tinted band with a scalloped edge, the headline beside the logo or initial on a big tilted tile
// needs:
export default function Section() {
  const DOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-white">
              <div className="bg-primary-50 px-5 pb-14 pt-8 sm:px-8 md:pb-20 md:pt-14">
                <div className="mx-auto flex max-w-6xl flex-col gap-10 md:flex-row md:items-center md:gap-14 lg:gap-20">
                  <Reveal effect="zoom" className="shrink-0 ps-2 pt-2 md:p-4">
                    <div className="relative h-32 w-32 sm:h-40 sm:w-40 md:h-64 md:w-64 lg:h-80 lg:w-80">
                      <span aria-hidden="true" className="absolute inset-0 rotate-6 rounded-[2rem] bg-primary-200 md:rounded-[3.5rem]" />
                      {b.logo ? (
                        <div className="absolute inset-0 flex -rotate-3 items-center justify-center overflow-hidden rounded-[2rem] bg-white p-5 shadow-xl shadow-primary-900/15 md:rounded-[3.5rem] md:p-12">
                          <Image src={b.logo} alt={b.name} fit="contain" sizes="(min-width: 1024px) 320px, (min-width: 768px) 256px, 160px" priority className="h-full w-full" />
                        </div>
                      ) : (
                        <div aria-hidden="true" className="absolute inset-0 flex -rotate-3 items-center justify-center rounded-[2rem] bg-accent-400 font-display text-7xl font-bold text-secondary-900 shadow-xl shadow-primary-900/15 md:rounded-[3.5rem] md:text-8xl">
                          {b.initial}
                        </div>
                      )}
                      <span aria-hidden="true" className="absolute -bottom-3 -end-3 h-10 w-10 rounded-full bg-primary-700 md:-bottom-5 md:-end-5 md:h-16 md:w-16" />
                    </div>
                  </Reveal>
                  <div className="min-w-0 flex-1">
                    <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight text-secondary-900 text-balance break-words sm:text-6xl md:text-5xl lg:text-6xl xl:text-7xl">{w.headline}</h1>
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
                    <div className="mt-8 flex flex-wrap items-center gap-2 text-sm font-bold text-secondary-900">
                      <span className="inline-flex min-h-9 items-center rounded-full bg-white px-4 shadow-sm shadow-primary-900/10">{w.eyebrow}</span>
                      {b.location && (
                        <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white px-4 shadow-sm shadow-primary-900/10">
                          <Icon name="map-pin" size="xs" className="text-primary-700" />
                          {b.location}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              <div aria-hidden="true" className="-mt-6 flex justify-center overflow-hidden sm:-mt-8">
                {DOTS.map(d => (
                  <span key={d} className="h-12 w-12 shrink-0 rounded-full bg-primary-50 sm:h-16 sm:w-16" />
                ))}
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
