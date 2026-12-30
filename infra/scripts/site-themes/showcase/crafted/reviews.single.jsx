// label: One kind word set large in italic, centred, the name under a short stitched line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="break-words font-display text-3xl font-medium leading-tight tracking-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
            <Testimonials limit={1} minRating={4} layout="list" className="mt-10 md:mt-12">
              {t => (
                <figure>
                  <p aria-hidden="true" className="flex justify-center text-primary-700">
                    <Icon name="quote" size="lg" />
                  </p>
                  <blockquote className="mt-6 break-words font-display text-2xl italic leading-snug sm:text-3xl md:text-4xl text-balance">{t.quote}</blockquote>
                  <figcaption className="mt-8 flex flex-col items-center gap-2">
                    <span aria-hidden="true" className="w-16 border-t-2 border-dashed border-primary-700/60" />
                    <cite className="mt-2 break-words text-base font-semibold not-italic">{t.name}</cite>
                    {(t.source || t.rating) && (
                      <span className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-secondary-900/90">
                        {t.source && <span>{t.source}</span>}
                        {t.rating && (
                          <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                            <Icon name="star" size="xs" className="text-accent-600" />
                            {t.rating}/5
                          </span>
                        )}
                      </span>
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
