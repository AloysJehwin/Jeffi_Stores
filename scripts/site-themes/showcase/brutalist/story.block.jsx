// label: The story in a heavy block
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="about" className="border-b-4 border-secondary-900 bg-surface py-12 text-secondary-900 md:py-20">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest">{w.label.about}</p>
              <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.story_title}</h2>
              <BusinessPicture index={1}>
                {p =>
                  p.image && (
                    <div className="relative mt-8">
                      <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                      <div className="relative border-4 border-secondary-900">
                        <Image src={p.image} alt={p.alt} aspect="4:3" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" />
                      </div>
                    </div>
                  )
                }
              </BusinessPicture>
            </div>
            <div className="relative self-start lg:col-span-7">
              <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
              <div className="relative border-4 border-secondary-900 bg-primary-50 p-6 sm:p-10">
                <p className="whitespace-pre-line text-lg leading-relaxed sm:text-xl text-pretty">{w.story_text}</p>
                <Link href={w.reach.href} target={w.reach.target} className="mt-8 inline-flex min-h-12 items-center gap-3 border-2 border-secondary-900 bg-primary-500 px-6 font-display text-base font-bold uppercase">
                  <Icon name={w.reach.icon} size="sm" />
                  {w.cta}
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
