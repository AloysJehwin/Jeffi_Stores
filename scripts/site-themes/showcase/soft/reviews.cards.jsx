// label: Kind words on white rounded cards, each signed at the top with the person's picture or initial in a pastel circle and the stars, two to a row on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-5xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials limit={6} className="mt-10 grid grid-cols-1 gap-5 md:mt-14 md:grid-cols-2 md:gap-6">
              {t => (
                <figure className="flex flex-col rounded-3xl bg-white p-6 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 sm:p-8 md:last:odd:col-span-2">
                  <figcaption className="flex items-center gap-4">
                    {t.avatar ? (
                      <div className="w-12 shrink-0 overflow-hidden rounded-full">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="48px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display text-lg font-semibold text-primary-700">{t.initial}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <cite className="block break-words font-semibold not-italic">{t.name}</cite>
                      {t.source && <span className="block break-words text-sm text-secondary-900/90">{t.source}</span>}
                    </div>
                    {t.rating && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary-50 px-3 py-1 text-sm font-semibold text-primary-700" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-600" />
                        {t.rating}/5
                      </span>
                    )}
                  </figcaption>
                  <blockquote className="mt-5 max-w-prose break-words text-lg leading-relaxed text-pretty">{t.quote}</blockquote>
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
