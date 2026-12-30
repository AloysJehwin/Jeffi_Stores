// label: One review, set large
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="border-y border-border-default bg-surface py-20 md:py-32">
          <div className="mx-auto max-w-4xl px-5 sm:px-8">
            <p className="flex items-center justify-center gap-3 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
              <span aria-hidden="true" className="h-px w-8 bg-border-default" />
              {w.reviews_title}
              <span aria-hidden="true" className="h-px w-8 bg-border-default" />
            </p>
            <Testimonials limit={1} minRating={4} className="mt-10 flex flex-col">
              {t => (
                <figure className="flex flex-col items-center text-center">
                  <blockquote>
                    <p className="font-display text-2xl leading-snug tracking-tight text-foreground sm:text-3xl lg:text-4xl text-balance">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-10 flex flex-col items-center gap-2">
                    <span aria-hidden="true" className="h-px w-12 bg-accent-700" />
                    <cite className="mt-3 break-words text-sm font-semibold uppercase not-italic tracking-[0.18em] text-foreground">{t.name}</cite>
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-foreground" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" className="text-accent-600" />{t.rating}/5</span>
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
