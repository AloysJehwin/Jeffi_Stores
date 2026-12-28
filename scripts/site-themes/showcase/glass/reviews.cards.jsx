// label: Reviews as glass cards, two by two
// needs: reviews2
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="relative isolate overflow-hidden bg-gradient-to-b from-surface via-primary-50 to-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -end-24 top-10 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -start-24 bottom-10 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[26rem] md:w-[26rem]" />
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <Reveal effect="fade-up">
              <header className="mx-auto flex max-w-2xl flex-col items-center text-center">
                <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-primary-700 shadow-md shadow-primary-900/5 backdrop-blur-xl text-pretty">
                  <Icon name="heart" size="xs" className="text-accent-700" />
                  {w.label.reviews}
                </p>
                <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.reviews_title}</h2>
                <p className="mt-4 text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.reviews_lead}</p>
              </header>
            </Reveal>
            <Testimonials limit={6} className="mt-10 grid grid-cols-1 gap-4 md:mt-14 md:grid-cols-2 md:gap-6">
              {t => (
                <article className="flex h-full flex-col rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8 md:last:odd:col-span-2">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 text-white">
                    <Icon name="quote" size="sm" className="text-white" />
                  </span>
                  <blockquote className="mt-5 flex-1">
                    <p className="text-base leading-relaxed text-secondary-900 sm:text-lg text-pretty">{t.quote}</p>
                  </blockquote>
                  <footer className="mt-6 flex items-center gap-3 border-t border-primary-100 pt-5">
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 font-display text-sm font-semibold text-primary-700">{t.initial}</span>
                    <div className="min-w-0">
                      <cite className="block truncate text-sm font-semibold not-italic text-secondary-900">{t.name}</cite>
                      {(t.stars || t.source) && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-secondary-600 text-pretty">
                          {t.stars && <span className="text-accent-700" aria-label={`${w.label.rated} ${t.rating}/5`}>{t.stars}</span>}
                          {t.source && <span>{t.source}</span>}
                        </p>
                      )}
                    </div>
                  </footer>
                </article>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
