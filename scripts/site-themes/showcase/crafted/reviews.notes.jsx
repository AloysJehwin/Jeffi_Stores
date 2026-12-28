// label: Reviews as handwritten notes pinned to a board, the words in italic, falling into columns of their own heights
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={6} layout="list" className="mt-12 columns-1 gap-6 md:mt-16 md:has-[>:nth-child(2)]:columns-2 lg:has-[>:nth-child(3)]:columns-3">
              {t => (
                <figure className="relative mb-8 break-inside-avoid rounded-xl rounded-ee-[2rem] bg-surface px-6 pb-6 pt-9 shadow-md shadow-secondary-900/10">
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 mx-auto h-4 w-4 -translate-y-1/2 rounded-full bg-primary-700 ring-4 ring-primary-50" />
                  <blockquote className="break-words font-display text-lg italic leading-relaxed text-pretty">{t.quote}</blockquote>
                  <figcaption className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-primary-700/30 pt-4">
                    <cite className="break-words text-base font-semibold not-italic">{t.name}</cite>
                    {t.source && <span className="text-sm text-secondary-900/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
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
