// label: One review shouted huge in the display type on a loud block, the heading as a dark sticker above it and the name, the source and the rating under a thick rule
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-accent-400 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <h2 className="inline-block break-words bg-secondary-900 px-4 py-3 font-display text-2xl/[1] font-normal uppercase tracking-wide text-accent-400 sm:text-3xl/[1]">{w.reviews_title}</h2>
            <Testimonials limit={1} minRating={4} layout="list" className="mt-8 md:mt-12">
              {t => (
                <figure className="flex flex-col">
                  <Icon name="quote" size="xl" className="text-secondary-900" />
                  <blockquote className="mt-4">
                    <p className="break-words font-display text-4xl/[0.98] font-normal tracking-tight sm:text-5xl/[0.95] lg:text-6xl/[0.92] text-balance">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-4 border-t-8 border-secondary-900 pt-6">
                    {t.avatar ? (
                      <div className="w-14 shrink-0">
                        <Image src={t.avatar} alt="" aspect="1:1" fit="cover" sizes="56px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center bg-secondary-900 font-display text-3xl/[1] font-normal uppercase text-accent-400">{t.initial}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <cite className="block break-words font-display text-2xl/[1.05] font-normal not-italic uppercase tracking-tight sm:text-3xl/[1]">{t.name}</cite>
                      {t.source && <span className="mt-1 block text-base text-secondary-900/90">{t.source}</span>}
                    </span>
                    {t.rating && (
                      <span className="inline-flex items-center gap-1.5 text-lg font-semibold" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-secondary-900" />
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
