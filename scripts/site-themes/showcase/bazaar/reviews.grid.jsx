// label: Up to six compact outlined review cards that fill their rows, each signed with a solid initial square and the stars
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={6} className="mt-8 flex flex-wrap gap-3 md:gap-4">
              {t => (
                <figure className="flex min-w-0 grow basis-[18rem] flex-col rounded-lg border border-secondary-900/15 bg-surface p-4 sm:p-5">
                  <figcaption className="flex items-center gap-3">
                    {t.avatar ? (
                      <div className="w-10 shrink-0 overflow-hidden rounded-md">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="40px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-700 font-display text-base font-bold text-white">{t.initial}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <cite className="block break-words text-sm font-bold not-italic">{t.name}</cite>
                      {t.source && <span className="block text-xs text-secondary-900/90">{t.source}</span>}
                    </div>
                    {t.rating && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-600" />
                        {t.rating}/5
                      </span>
                    )}
                  </figcaption>
                  <blockquote className="mt-3 break-words text-base leading-relaxed text-pretty">{t.quote}</blockquote>
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
