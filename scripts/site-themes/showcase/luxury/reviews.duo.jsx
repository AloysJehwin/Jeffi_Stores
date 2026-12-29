// label: Up to four reviews in two columns under thin rules on a light page, an odd last one centred across both
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface py-20 text-secondary-900 md:py-28">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.reviews_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
              {w.reviews_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={4} className="mt-12 grid grid-cols-1 gap-x-12 gap-y-14 md:mt-16 md:grid-cols-2 lg:gap-x-16">
              {t => (
                <figure className="flex h-full flex-col items-start border-t border-secondary-900 pt-8 md:last:odd:col-span-2 md:last:odd:mx-auto md:last:odd:max-w-2xl md:last:odd:items-center md:last:odd:text-center">
                  <blockquote className="flex-1">
                    <p className="break-words font-display text-xl font-normal leading-relaxed sm:text-2xl text-pretty">“{t.quote}”</p>
                  </blockquote>
                  <figcaption className="mt-6 max-w-full break-words text-xs font-medium uppercase tracking-[0.24em]">
                    <cite className="not-italic">{t.name}</cite>
                    {t.source && <span className="text-secondary-900/90"> · {t.source}</span>}
                  </figcaption>
                  {t.rating && (
                    <span className="mt-3 inline-flex items-center gap-1 text-sm" aria-label={`${w.label.rated} ${t.rating}/5`}>
                      <Icon name="star" size="xs" className="text-accent-600" />
                      {t.rating}/5
                    </span>
                  )}
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
