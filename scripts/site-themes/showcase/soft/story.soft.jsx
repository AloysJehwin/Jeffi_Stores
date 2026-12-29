// label: The story in a pastel rounded card that leans over a picture with soft corners; without a picture the card stands alone in the centre
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <BusinessPicture index={1}>
          {p => (
            <section id="about" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
              <div className={p.image ? "mx-auto grid max-w-6xl items-center gap-6 md:grid-cols-2 md:gap-0" : "mx-auto max-w-3xl"}>
                {p.image && (
                  <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] bg-primary-50 md:aspect-[4/5]">
                    <div className="absolute inset-0">
                      <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 50vw, 100vw" className="h-full w-full object-cover" />
                    </div>
                  </div>
                )}
                <div className={p.image ? "relative min-w-0 rounded-[2rem] bg-primary-50 px-6 py-10 sm:px-10 md:-ms-16 md:px-12 md:py-14" : "min-w-0 rounded-[2rem] bg-primary-50 px-6 py-10 text-center sm:px-12 md:py-14"}>
                  <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.story_title}</h2>
                  <p className={p.image ? "mt-5 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-secondary-900/90 text-pretty" : "mx-auto mt-5 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-secondary-900/90 text-pretty"}>{w.story_text}</p>
                </div>
              </div>
            </section>
          )}
        </BusinessPicture>
      )}
    </Words>
  )
}
