// label: Questions in one soft panel, each folding open under a stitched line, the heading held beside them on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-4">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.questions_title}</h2>
              {w.questions_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.questions_lead}</p>}
            </div>
            <Faqs className="rounded-3xl rounded-ss-[3rem] bg-accent-50 px-5 sm:px-8 lg:col-span-8">
              {(f, i) => (
                <details open={i === 0} className="group border-b border-dashed border-primary-700/30 last:border-b-0">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 font-display text-lg font-semibold sm:text-xl [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words">{f.question}</span>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-primary-700/40 text-primary-700 transition group-open:rotate-45">
                      <Icon name="plus" size="sm" />
                    </span>
                  </summary>
                  <div className="max-w-prose whitespace-pre-line break-words pb-6 text-base leading-relaxed text-secondary-900/90 text-pretty">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
