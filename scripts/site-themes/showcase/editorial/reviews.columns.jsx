// label: Reviews in two ruled columns like a newspaper page, the last one across when the count is odd
// needs: reviews2
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="grid gap-4 border-b-4 border-secondary-900 pb-6 md:grid-cols-12 md:items-end md:gap-10 md:pb-8">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl md:col-span-7 text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 md:col-span-5 md:text-lg text-pretty">{w.reviews_lead}</p>}
            </header>
            <Testimonials limit={6} className="grid grid-cols-1 md:grid-cols-2">
              {t => (
                <figure className="flex flex-col border-b border-secondary-900 py-8 md:py-10 md:odd:border-e md:odd:pe-10 md:even:ps-10 md:last:odd:col-span-2 md:last:odd:border-e-0 md:last:odd:pe-0">
                  <blockquote className="flex-1">
                    <p className="max-w-prose break-words font-display text-xl leading-relaxed sm:text-2xl text-pretty">“{t.quote}”</p>
                  </blockquote>
                  <figcaption className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <cite className="break-words text-sm font-semibold uppercase not-italic tracking-[0.14em]">{t.name}</cite>
                    {t.source && <span className="text-sm text-secondary-900/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" className="text-accent-600" />{t.rating}/5</span>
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
