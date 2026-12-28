// label: Name on a soft backdrop with a card for hours and address
// needs:
// facts: hours, address
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="relative isolate overflow-hidden bg-gradient-to-b from-primary-100 to-surface">
              <BusinessPicture index={0}>
                {p => (
                  <div className="relative">
                    <div className="relative isolate flex min-h-[32rem] flex-col justify-end overflow-hidden rounded-b-[2rem] sm:min-h-[36rem] sm:rounded-b-[3rem] lg:min-h-[42rem]">
                      {p.image ? (
                        <div className="absolute inset-0 -z-10">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-secondary-900/80 via-secondary-900/30 to-secondary-900/10" />
                        </div>
                      ) : (
                        <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden bg-gradient-to-br from-primary-200 via-primary-100 to-accent-200">
                          <div className="absolute -start-20 -top-20 h-80 w-80 rounded-full bg-primary-400/50 blur-3xl sm:h-[28rem] sm:w-[28rem]" />
                          <div className="absolute -end-24 top-1/4 h-72 w-72 rounded-full bg-accent-300/60 blur-3xl sm:h-[26rem] sm:w-[26rem]" />
                          <div className="absolute end-6 top-24 h-28 w-28 rounded-full border border-white/70 bg-white/40 shadow-xl shadow-primary-900/10 backdrop-blur-xl sm:end-[8%] sm:top-[12%] sm:h-56 sm:w-56 lg:h-72 lg:w-72" />
                          <div className="absolute end-20 top-44 h-16 w-16 rounded-full border border-white/70 bg-gradient-to-br from-primary-300 to-accent-300 shadow-lg shadow-primary-900/20 sm:end-[22%] sm:top-[34%] sm:h-32 sm:w-32 lg:h-44 lg:w-44" />
                        </div>
                      )}
                      <div className="relative mx-auto w-full max-w-6xl px-5 pb-20 pt-24 sm:px-8 sm:pb-24 lg:pb-32">
                        <Reveal effect="fade-up">
                          <div className="max-w-3xl">
                            <p
                              className={
                                p.image
                                  ? "inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/15 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-white backdrop-blur-xl text-pretty"
                                  : "inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-primary-700 backdrop-blur-xl text-pretty"
                              }
                            >
                              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-500" />
                              {w.eyebrow}
                            </p>
                            <h1
                              className={
                                p.image
                                  ? "mt-5 break-words font-display text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-6xl lg:text-7xl text-balance"
                                  : "mt-5 break-words font-display text-4xl font-bold leading-[1.05] tracking-tight text-secondary-900 sm:text-6xl lg:text-7xl text-balance"
                              }
                            >
                              {b.name}
                            </h1>
                            <p className={p.image ? "mt-5 max-w-xl text-lg leading-relaxed text-white/90 md:text-xl text-pretty" : "mt-5 max-w-xl text-lg leading-relaxed text-secondary-700 md:text-xl text-pretty"}>
                              {w.lead}
                            </p>
                          </div>
                        </Reveal>
                      </div>
                    </div>
                    <div className="relative z-10 mx-auto -mt-12 max-w-6xl px-4 pb-14 sm:-mt-14 sm:px-8 sm:pb-20 lg:-mt-16">
                      <Reveal effect="fade-up" delay={0.1}>
                        <div className="rounded-[2rem] border border-white/70 bg-white/70 p-5 shadow-xl shadow-primary-900/15 backdrop-blur-xl sm:p-7 lg:flex lg:items-center lg:justify-between lg:gap-10">
                          <div className="flex flex-wrap gap-3 lg:shrink-0">
                            <Link
                              href={w.reach.href}
                              target={w.reach.target}
                              className="inline-flex min-h-12 grow basis-[9rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-6 text-base font-semibold text-white shadow-lg shadow-primary-900/20 transition hover:bg-primary-800 whitespace-nowrap"
                            >
                              <Icon name={w.reach.icon} size="sm" />
                              {w.cta}
                            </Link>
                            <Link
                              href="#services"
                              className="inline-flex min-h-12 grow basis-[9rem] items-center justify-center gap-2 rounded-full border border-primary-200 px-6 text-base font-semibold text-primary-700 transition hover:bg-white whitespace-nowrap"
                            >
                              {w.cta2}
                              <Icon name="arrow-right" size="sm" />
                            </Link>
                          </div>
                          {(b.hours || b.fullAddress) && (
                            <dl className="mt-6 flex flex-col gap-4 border-t border-primary-100 pt-5 sm:flex-row sm:gap-8 lg:mt-0 lg:min-w-0 lg:flex-1 lg:border-s lg:border-t-0 lg:ps-10 lg:pt-0">
                              {b.hours && (
                                <div className="flex min-w-0 items-start gap-3">
                                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-700">
                                    <Icon name="clock" size="sm" />
                                  </span>
                                  <div className="min-w-0">
                                    <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.hours}</dt>
                                    <dd className="mt-1 whitespace-pre-line break-words text-base font-medium text-secondary-900">{b.hours}</dd>
                                  </div>
                                </div>
                              )}
                              {b.fullAddress && (
                                <div className="flex min-w-0 items-start gap-3">
                                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-100 text-accent-700">
                                    <Icon name="map-pin" size="sm" />
                                  </span>
                                  <div className="min-w-0">
                                    <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-600">{w.label.address}</dt>
                                    <dd className="mt-1 break-words text-base font-medium text-secondary-900">{b.fullAddress}</dd>
                                    <dd>
                                      <Link href={b.mapUrl} target="_blank" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline">
                                        {w.label.directions}
                                        <Icon name="arrow-up-right" size="xs" />
                                      </Link>
                                    </dd>
                                  </div>
                                </div>
                              )}
                            </dl>
                          )}
                        </div>
                      </Reveal>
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
