// label: One review, large, on glass
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="relative isolate overflow-hidden bg-gradient-to-br from-primary-100 via-surface to-accent-100 py-16 md:py-24">
          <div aria-hidden="true" className="absolute -start-20 top-0 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl" />
          <div className="mx-auto max-w-4xl px-5 sm:px-8">
            <h2 className="text-center font-display text-2xl font-bold tracking-tight text-secondary-900 sm:text-3xl text-balance">{w.reviews_title}</h2>
            <Testimonials limit={1} className="mt-8 flex flex-col">
              {t => (
                <figure className="rounded-[2rem] border border-white/70 bg-white/70 p-7 text-center shadow-xl shadow-primary-900/15 backdrop-blur-xl sm:p-12">
                  <Icon name="quote" size="lg" className="mx-auto text-accent-700" />
                  <blockquote className="mt-6">
                    <p className="font-display text-2xl font-semibold leading-snug tracking-tight text-secondary-900 sm:text-3xl text-balance">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-8 flex flex-col items-center gap-1">
                    <cite className="text-base font-semibold not-italic text-secondary-900">{t.name}</cite>
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-secondary-800" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" className="text-accent-600" />{t.rating}/5</span>
                    )}
                    {t.source && <span className="text-sm text-secondary-600">{t.source}</span>}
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
