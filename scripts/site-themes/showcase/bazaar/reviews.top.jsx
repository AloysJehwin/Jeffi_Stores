// label: The best review large on a bright block, up to two more beside it in outlined cards; one alone fills the row
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={3} minRating={4} className="mt-8 grid gap-3 md:gap-4 md:has-[>:nth-child(2)]:grid-cols-2">
              {t => (
                <figure className="group flex flex-col rounded-lg border border-secondary-900/15 bg-surface p-5 first:border-transparent first:bg-accent-400 first:p-6 sm:first:p-8 md:[&:nth-last-child(3)]:row-span-2">
                  <blockquote className="flex-1 break-words text-base leading-relaxed group-first:font-display group-first:text-2xl group-first:font-bold group-first:leading-snug sm:group-first:text-3xl text-pretty">{t.quote}</blockquote>
                  <figcaption className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <cite className="break-words text-sm font-bold not-italic">{t.name}</cite>
                    {t.source && <span className="text-xs text-secondary-900/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm font-bold text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-600 group-first:text-secondary-900" />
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
