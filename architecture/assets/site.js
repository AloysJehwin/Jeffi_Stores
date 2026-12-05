// Marks the current page in the nav and draws every pre.mermaid with Mermaid (pinned, from jsDelivr), in a theme
// that follows the colour scheme. Without the network the diagram source stays on the page as text.

const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs'

const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
let mermaidLib = null

function markCurrentPage() {
  const strip = p => p.replace(/index\.html$/, '')
  const here = strip(new URL(window.location.href).pathname)
  for (const a of document.querySelectorAll('.site-nav a[href]')) {
    if (strip(new URL(a.getAttribute('href'), window.location.href).pathname) === here) a.setAttribute('aria-current', 'page')
  }
}

async function drawDiagrams() {
  const blocks = [...document.querySelectorAll('pre.mermaid')]
  if (!blocks.length) return
  // Keep each diagram's source so a colour-scheme change can draw it again.
  for (const b of blocks) {
    if (b.dataset.source === undefined) b.dataset.source = b.innerHTML
    else {
      b.innerHTML = b.dataset.source
      b.removeAttribute('data-processed')
    }
  }
  try {
    mermaidLib ??= (await import(MERMAID_URL)).default
    mermaidLib.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: darkScheme.matches ? 'dark' : 'default',
      fontFamily: getComputedStyle(document.body).fontFamily,
      flowchart: { curve: 'basis', padding: 12 },
      sequence: { mirrorActors: false, showSequenceNumbers: false },
    })
    await mermaidLib.run({ nodes: blocks, suppressErrors: true })
  } catch (err) {
    console.warn('Diagrams could not be drawn; their source is shown instead.', err)
  }
}

markCurrentPage()
drawDiagrams()
darkScheme.addEventListener('change', drawDiagrams)
