// label: Questions on a loud band as a stack of folding rows in tall capitals between thick dark rules, each with a dark square that turns its plus into a cross, the first one open
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-accent-400 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-5xl">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.questions_title}</h2>
              {w.questions_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.questions_lead}</p>}
            </header>
            <Faqs className="mt-10 border-t-8 border-secondary-900 md:mt-14">
              {(f, i) => (
                <details open={i === 0} className="group border-b-4 border-secondary-900">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-5 py-5 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words font-display text-2xl/[1.05] font-normal uppercase tracking-tight sm:text-3xl/[1]">{f.question}</span>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-secondary-900 text-accent-400">
                      <Icon name="plus" size="sm" className="transition-transform group-open:rotate-45 motion-reduce:transition-none" />
                    </span>
                  </summary>
                  <div className="max-w-prose whitespace-pre-line break-words pb-7 text-lg leading-relaxed text-secondary-900/90 text-pretty">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
