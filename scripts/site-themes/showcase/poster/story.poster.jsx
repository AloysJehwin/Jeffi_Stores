// label: The story on a bright band: the heading huge over a short loud bar and the words in one column, beside a big picture running to the edge; on a phone the picture under the words; without a picture one centred column
// needs: story
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="about" className="bg-primary-700 text-white">
          <BusinessPicture index={1}>
            {p => (
              <div className="flex flex-col lg:flex-row">
                <div className={p.image ? "px-5 py-16 sm:px-8 md:py-24 lg:w-1/2 lg:px-12 xl:px-16" : "mx-auto w-full max-w-4xl px-5 py-16 sm:px-8 md:py-24"}>
                  <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight sm:text-6xl/[0.9] xl:text-7xl/[0.88] text-balance">{w.story_title}</h2>
                  <div aria-hidden="true" className="mt-8 h-2 w-20 bg-accent-400" />
                  <p className="mt-8 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.story_text}</p>
                </div>
                {p.image && (
                  <div className="relative aspect-[4/3] sm:aspect-[16/9] lg:aspect-auto lg:min-h-[36rem] lg:w-1/2">
                    <div className="absolute inset-0">
                      <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 1024px) 50vw, 100vw" className="h-full w-full object-cover" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </BusinessPicture>
        </section>
      )}
    </Words>
  )
}
