// label: The story beside a tall picture with softly cut corners; without a picture, one centred column under a stitched line
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <BusinessPicture index={1}>
          {p => (
            <section id="about" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
              <div className={p.image ? "mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-12 md:gap-14" : "mx-auto max-w-3xl text-center"}>
                {p.image && (
                  <div className="md:col-span-5">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl rounded-se-[4rem] rounded-es-[4rem] md:aspect-[4/5] bg-primary-50 shadow-lg shadow-secondary-900/10">
                      <div className="absolute inset-0">
                        <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  </div>
                )}
                <div className={p.image ? "min-w-0 md:col-span-7" : "min-w-0"}>
                  <span aria-hidden="true" className={p.image ? "hidden" : "mx-auto mb-8 block w-24 border-t-2 border-dashed border-primary-700/50"} />
                  <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.story_title}</h2>
                  <p className={p.image ? "mt-6 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-secondary-900/90 text-pretty" : "mx-auto mt-6 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-secondary-900/90 text-pretty"}>{w.story_text}</p>
                </div>
              </div>
            </section>
          )}
        </BusinessPicture>
      )}
    </Words>
  )
}
