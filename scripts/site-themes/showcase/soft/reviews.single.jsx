// label: One kind word set large in a white rounded card centred on a pastel band, the person's picture or initial in a soft circle resting on its top edge
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-4xl text-center">
            <h2 className="break-words font-display text-2xl font-semibold leading-tight sm:text-3xl text-balance">{w.reviews_title}</h2>
            <Testimonials limit={1} minRating={4} layout="list" className="mt-16 md:mt-20">
              {t => (
                <figure className="flex flex-col items-center rounded-[2rem] bg-white px-6 pb-10 shadow-md shadow-primary-900/5 sm:px-12 sm:pb-12">
                  {t.avatar ? (
                    <div className="-mt-10 w-20 shrink-0 overflow-hidden rounded-full ring-8 ring-primary-50">
                      <Image src={t.avatar} alt="" aspect="1:1" sizes="80px" />
                    </div>
                  ) : (
                    <span aria-hidden="true" className="-mt-10 flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-primary-100 font-display text-3xl font-semibold text-secondary-900 ring-8 ring-primary-50">{t.initial}</span>
                  )}
                  <blockquote className="mt-6 max-w-2xl break-words font-display text-2xl font-medium leading-snug sm:text-3xl text-balance">{t.quote}</blockquote>
                  <figcaption className="mt-6 flex flex-col items-center gap-1">
                    <cite className="break-words text-base font-semibold not-italic">{t.name}</cite>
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
