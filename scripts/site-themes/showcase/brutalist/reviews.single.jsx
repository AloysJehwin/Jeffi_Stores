// label: One review, shouted
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="border-b-4 border-secondary-900 bg-primary-500 py-14 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <p className="font-mono text-sm font-bold uppercase tracking-widest">{w.reviews_title}</p>
            <Testimonials limit={1} minRating={4} className="mt-6 flex flex-col">
              {t => (
                <figure>
                  <Icon name="quote" size="lg" strokeWidth={2.5} />
                  <blockquote className="mt-4">
                    <p className="font-display text-3xl font-bold uppercase leading-tight sm:text-4xl lg:text-5xl text-balance">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-8 flex flex-wrap items-center gap-4 border-t-4 border-secondary-900 pt-5">
                    <cite className="break-words font-display text-lg font-bold uppercase not-italic">{t.name}</cite>
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 border-2 border-secondary-900 bg-white px-3 py-1 font-mono text-sm" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" />{t.rating}/5</span>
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
