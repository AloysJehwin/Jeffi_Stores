// label: One review as a large pull quote on a dark band, the heading set quietly beside it
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-secondary-900 py-16 text-white md:py-28">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-4">
              <h2 className="break-words font-display text-2xl font-normal leading-snug tracking-tight sm:text-3xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mt-4 max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={1} minRating={4} layout="list" className="lg:col-span-8">
              {t => (
                <figure className="border-t border-white/40 pt-8 lg:border-s lg:border-t-0 lg:ps-12 lg:pt-0">
                  <blockquote>
                    <p className="break-words font-display text-3xl font-normal leading-snug tracking-tight sm:text-4xl lg:text-5xl text-balance">“{t.quote}”</p>
                  </blockquote>
                  <figcaption className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span aria-hidden="true" className="h-px w-10 bg-white/60" />
                    <cite className="break-words text-base font-semibold not-italic text-white">{t.name}</cite>
                    {t.source && <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-white" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" className="text-accent-400" />{t.rating}/5</span>
                    )}
                  </figcaption>
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
