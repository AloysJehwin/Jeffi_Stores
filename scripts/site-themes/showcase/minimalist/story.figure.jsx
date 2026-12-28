// label: The story beside a framed second photo
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section id="about" className="bg-surface py-16 md:py-28">
              <div className="mx-auto max-w-6xl px-5 sm:px-8">
                <div className="grid grid-cols-1 gap-12 md:grid-cols-12 md:gap-16 lg:gap-24">
                  <div className="md:col-span-5">
                    <Reveal effect="fade">
                      <div className="relative overflow-hidden rounded-md bg-surface-secondary">
                        <div className="flex aspect-[4/5] w-full items-center justify-center">
                          {b.logo ? (
                            <div className="w-1/3">
                              <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="(min-width: 768px) 15vw, 33vw" />
                            </div>
                          ) : (
                            <span aria-hidden="true" className="font-display text-8xl tracking-tight text-foreground-muted md:text-9xl">{b.initial}</span>
                          )}
                        </div>
                        <BusinessPicture index={1}>
                          {p =>
                            p.image && (
                              <div className="absolute inset-0">
                                <Image src={p.image} alt={p.alt} aspect="4:5" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" />
                              </div>
                            )
                          }
                        </BusinessPicture>
                      </div>
                    </Reveal>
                  </div>
                  <div className="flex flex-col justify-center md:col-span-7">
                    <Reveal effect="fade-up" delay={0.1}>
                      <p className="text-xs font-medium uppercase tracking-[0.2em] text-accent-700 text-pretty">{w.label.about}</p>
                      <h2 className="mt-5 font-display text-3xl tracking-tight text-foreground sm:text-4xl lg:text-5xl text-balance">{w.story_title}</h2>
                      <div aria-hidden="true" className="mt-8 h-px w-12 bg-accent-700" />
                      <p className="mt-8 whitespace-pre-line text-base leading-relaxed text-foreground-secondary md:text-lg text-pretty">{w.story_text}</p>
                      <Link href={w.reach.href} target={w.reach.target} className="mt-10 inline-flex min-h-11 items-center gap-2 self-start bg-primary-700 px-6 text-sm font-medium text-white transition-colors hover:bg-primary-800 whitespace-nowrap">
                        {w.cta}
                        <Icon name="arrow-right" size="sm" />
                      </Link>
                    </Reveal>
                  </div>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
