// label: A wide picture across the page, then the headline centred below it on a light page under a short rule, closed by a hairline
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface text-secondary-900">
              <BusinessPicture index={0}>
                {p => (
                  <div className="w-full">
                    {p.image && <Image src={p.image} alt={p.alt} aspect="4:3" sizes="100vw" priority className="max-h-[44rem] w-full sm:aspect-[16/9] lg:aspect-[21/9]" />}
                    <div className="mx-auto max-w-6xl px-5 sm:px-8">
                      <div className={p.image ? "border-b border-border-default pb-16 pt-12 text-center sm:pb-20 sm:pt-16 lg:pb-24 lg:pt-20" : "border-b border-border-default pb-20 pt-20 text-center sm:pb-24 sm:pt-28 lg:pb-28 lg:pt-36"}>
                        <Reveal effect="fade-up">
                          <h1 className="mx-auto max-w-4xl break-words font-display text-3xl font-light uppercase leading-[1.15] tracking-[0.12em] sm:text-5xl lg:text-6xl text-balance">{w.headline}</h1>
                          <span aria-hidden="true" className="mx-auto mt-8 block h-px w-12 bg-primary-700" />
                          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium uppercase tracking-[0.24em] text-primary-700">
                            <span>{w.eyebrow}</span>
                            {b.location && <span aria-hidden="true">·</span>}
                            {b.location && <span>{b.location}</span>}
                          </p>
                          <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.lead}</p>
                          <div className="mx-auto mt-10 flex max-w-sm flex-col items-stretch gap-3 sm:max-w-none sm:flex-row sm:justify-center sm:gap-4">
                            <Link
                              href={w.reach.href}
                              target={w.reach.target}
                              className="inline-flex min-h-12 items-center justify-center gap-3 bg-primary-700 px-8 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-white transition-colors hover:bg-primary-800"
                            >
                              <Icon name={w.reach.icon} size="sm" />
                              {w.cta}
                            </Link>
                            <Link
                              href="#services"
                              className="inline-flex min-h-12 items-center justify-center gap-3 border border-secondary-900 px-8 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-secondary-900 transition-colors hover:bg-secondary-900 hover:text-white"
                            >
                              {w.cta2}
                              <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                            </Link>
                          </div>
                        </Reveal>
                      </div>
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
