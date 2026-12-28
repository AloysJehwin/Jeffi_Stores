// label: Work as a glass mosaic
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="relative isolate overflow-hidden bg-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -start-24 top-1/3 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -end-24 bottom-0 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[26rem] md:w-[26rem]" />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <Reveal effect="fade-up">
              <header className="max-w-2xl">
                <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-primary-700 shadow-md shadow-primary-900/5 backdrop-blur-xl text-pretty">
                  <Icon name="camera" size="xs" className="text-accent-700" />
                  {w.label.gallery}
                </p>
                <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.work_title}</h2>
                <p className="mt-4 text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.work_lead}</p>
              </header>
            </Reveal>
            <Work limit={7} layout="mosaic" className="mt-10 md:mt-14">
              {x => (
                <figure className="group relative block h-full overflow-hidden rounded-3xl border border-white/70 shadow-lg shadow-primary-900/10">
                  <div className="absolute inset-0 transition duration-700 ease-out group-hover:scale-105">
                    <Image src={x.image} alt={x.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 50vw" className="h-full w-full object-cover" />
                  </div>
                  {(x.title || x.link) && (
                    <figcaption className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-2xl border border-white/60 bg-white/75 px-3 py-2 backdrop-blur-xl sm:inset-x-3 sm:bottom-3 sm:px-4">
                      <span className="min-w-0 truncate text-sm font-semibold text-secondary-900 sm:text-base">{x.title}</span>
                      {x.link && (
                        <Link href={x.link} target="_blank" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white transition hover:bg-primary-800">
                          <Icon name="arrow-up-right" size="sm" className="text-white" />
                          <span className="sr-only">{w.label.viewProject}</span>
                        </Link>
                      )}
                    </figcaption>
                  )}
                </figure>
              )}
            </Work>
          </div>
        </section>
      )}
    </Words>
  )
}
