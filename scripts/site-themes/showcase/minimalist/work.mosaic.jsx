// label: Work in a hairline mosaic
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-surface py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="flex flex-col gap-4 border-b border-border-default pb-8 md:flex-row md:items-end md:justify-between md:pb-10">
              <div className="max-w-xl">
                <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                  {w.label.gallery}
                </p>
                <h2 className="mt-4 font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.work_title}</h2>
              </div>
              <p className="max-w-sm text-base leading-relaxed text-foreground-secondary text-pretty">{w.work_lead}</p>
            </header>
            <Reveal effect="fade">
              <Work limit={7} layout="mosaic" className="mt-10 md:mt-14">
                {x => (
                  <figure className="group relative block h-full overflow-hidden bg-surface-secondary">
                    <div className="absolute inset-0 transition-transform duration-700 group-hover:scale-[1.03]">
                      <Image src={x.image} alt={x.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 50vw" className="h-full w-full object-cover" />
                    </div>
                    {(x.title || x.link) && (
                      <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-secondary-900/80 px-3 py-3 text-white md:px-5 md:py-4">
                        <span className="min-w-0 truncate text-sm font-medium">{x.title}</span>
                        {x.link && (
                          <Link href={x.link} target="_blank" className="inline-flex h-11 w-11 shrink-0 items-center justify-center border border-white/40 text-white transition-colors hover:bg-white hover:text-secondary-900">
                            <Icon name="arrow-up-right" size="sm" />
                            <span className="sr-only">{w.label.viewProject}</span>
                          </Link>
                        )}
                      </figcaption>
                    )}
                  </figure>
                )}
              </Work>
            </Reveal>
          </div>
        </section>
      )}
    </Words>
  )
}
