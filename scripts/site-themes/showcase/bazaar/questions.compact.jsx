// label: Questions as compact outlined rows that fold open, two columns wide, the first open
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-surface px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.questions_title}</h2>
              {w.questions_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.questions_lead}</p>}
            </div>
            <Faqs className="mt-8 grid items-start gap-3 md:grid-cols-2">
              {(f, i) => (
                <details open={i === 0} className="group rounded-lg border border-secondary-900/15 bg-surface md:last:odd:col-span-2">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-display text-base font-bold leading-snug sm:text-lg [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words">{f.question}</span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-50 text-primary-700 transition group-open:rotate-45">
                      <Icon name="plus" size="sm" />
                    </span>
                  </summary>
                  <div className="max-w-prose whitespace-pre-line break-words px-4 pb-4 text-sm leading-relaxed text-secondary-900/90 sm:text-base text-pretty">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
