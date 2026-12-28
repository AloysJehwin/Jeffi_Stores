// label: Reviews in two ruled columns
// needs: reviews2
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface-secondary py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <Reveal effect="fade-up">
              <header className="flex flex-col gap-4 border-b border-border-default pb-8 md:flex-row md:items-end md:justify-between md:pb-10">
                <div className="max-w-xl">
                  <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                    <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-700" />
                    {w.label.reviews}
                  </p>
                  <h2 className="mt-4 font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.reviews_title}</h2>
                </div>
                <p className="max-w-sm text-base leading-relaxed text-foreground-secondary text-pretty">{w.reviews_lead}</p>
              </header>
            </Reveal>
            <Testimonials limit={6} className="grid grid-cols-1 md:grid-cols-2 md:gap-x-16">
              {t => (
                <article className="flex flex-col border-b border-border-default py-10 md:last:odd:col-span-2">
                  <Icon name="quote" size="md" strokeWidth={1.25} className="text-accent-700" />
                  <blockquote className="mt-5 flex-1">
                    <p className="text-base leading-relaxed text-foreground sm:text-lg text-pretty">{t.quote}</p>
                  </blockquote>
                  <footer className="mt-8 flex items-center gap-3">
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border-default font-display text-sm text-foreground">{t.initial}</span>
                    <div className="min-w-0">
                      <cite className="block break-words text-sm font-semibold not-italic text-foreground">{t.name}</cite>
                      {(t.stars || t.source) && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs uppercase tracking-[0.15em] text-foreground-muted">
                          {t.stars && <span className="tracking-normal text-accent-700" aria-label={`${w.label.rated} ${t.rating}/5`}>{t.stars}</span>}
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
