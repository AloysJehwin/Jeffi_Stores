// label: One review set large in the light serif and centred on a dark band, the author in small capitals under a short rule
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-secondary-900 py-20 text-white sm:py-28 lg:py-32">
          <div className="mx-auto max-w-4xl px-5 text-center sm:px-8">
            <h2 className="mx-auto max-w-2xl break-words font-display text-base font-normal uppercase leading-snug tracking-[0.24em] text-primary-300 sm:text-lg text-balance">{w.reviews_title}</h2>
            <Testimonials limit={1} minRating={4} layout="list" className="mt-10 sm:mt-14">
              {t => (
                <figure>
                  <blockquote>
                    <p className="break-words font-display text-2xl font-light leading-snug sm:text-3xl lg:text-4xl text-balance">“{t.quote}”</p>
                  </blockquote>
                  <figcaption className="mt-10 flex flex-col items-center gap-3">
                    <span aria-hidden="true" className="mb-2 block h-px w-12 bg-primary-300" />
                    <cite className="max-w-full break-words text-xs font-medium uppercase not-italic tracking-[0.24em] text-white">{t.name}</cite>
                    {t.source && <span className="text-sm text-white/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-white" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-300" />
                        {t.rating}/5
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
