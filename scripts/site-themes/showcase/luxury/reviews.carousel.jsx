// label: Reviews in a swipeable row of thin-framed cards on a light page, each quote in the serif with the author in small capitals beneath
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface py-20 text-secondary-900 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.reviews_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
              {w.reviews_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials layout="carousel" className="mt-12 md:mt-16">
              {t => (
                <figure className="flex h-full flex-col border border-border-default px-6 py-10 text-center sm:px-8">
                  <blockquote className="flex-1">
                    <p className="break-words font-display text-lg font-normal leading-relaxed sm:text-xl text-pretty">“{t.quote}”</p>
                  </blockquote>
                  <figcaption className="mt-8 flex flex-col items-center gap-2">
                    <span aria-hidden="true" className="mb-2 block h-px w-8 bg-primary-700" />
                    <cite className="max-w-full break-words text-xs font-medium uppercase not-italic tracking-[0.24em]">{t.name}</cite>
                    {t.source && <span className="text-sm text-secondary-900/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-600" />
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
