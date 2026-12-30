# Architecture site

A static site that explains how Jeffi Stores fits together: the whole system, the infrastructure, six request
flows and one page per service. Plain HTML and CSS with no build step, framework or npm packages.

## View it locally

Diagrams are drawn by [Mermaid](https://mermaid.js.org/), loaded from jsDelivr at a pinned version. The pages
load it as an ES module, and Chrome does not run module scripts from `file://` URLs. So:

- **Opening a file directly** (double-click `index.html`) shows every page, but each diagram appears as its
  Mermaid source text.
- **Serving the folder** draws the diagrams:

  ```bash
  cd architecture && python3 -m http.server 8000
  ```

  Then open <http://localhost:8000/>. Any static file server works.

Without network access the diagrams stay as source text too. Everything else still works.

## How it is published

`.github/workflows/architecture-pages.yml` uploads only this folder with `actions/upload-pages-artifact` and
deploys it with `actions/deploy-pages`. It runs when a push to `main` touches `infra/architecture/**`, or by hand
(`workflow_dispatch`).

The workflow does nothing useful until a repository admin sets **Settings → Pages → Build and deployment →
Source** to **GitHub Actions**. Until then the deploy step fails and nothing is published.

## Layout

```
infra/architecture/
  index.html                  the whole system: context and container diagrams, links to every page
  assets/site.css             all styling, light and dark (follows prefers-color-scheme)
  assets/site.js              marks the current page in the nav and draws the diagrams
  platform/infrastructure.html  clouds, cluster, ingress, databases, secrets, observability, releases
  platform/request-flows.html   six flows as sequence diagrams
  services/<service>.html     one page per service
```

## Writing a page

- Copy the skeleton from any existing page. Every page has the same header, the same nav (all pages, same
  order) and the footer with its last-updated date. Links are relative: `../` from a subfolder.
- Classes in `site.css`: `.lede` for the intro line, `.callout` (with `.note` or `.warn`), `.grid` of `.card`s,
  `.tag` chips inside `.tags`, `.kv` on a `<dl>`, `.toc` for an "On this page" box, plain `<table>`.
- A diagram is `<figure class="diagram"><pre class="mermaid">…</pre><figcaption>…</figcaption></figure>`.
  Inside the `<pre>`, write `<` as `&lt;` and `&` as `&amp;`, line breaks in labels as `&lt;br/&gt;`, quote
  node labels that hold brackets, and keep `;` and `#` out of labels.
- To move to a newer Mermaid, change `MERMAID_URL` in `assets/site.js` and check every diagram still draws.

## What may go on these pages

The repository and the site are public. Write only what the code and docs show, and say where something is
planned rather than built. `infra/docs/SAAS_MULTITENANT_STATUS.md` is the authoritative multi-tenant status.

Never write secret values, keys, tokens, account or subscription IDs, ARNs, internal IPs, kubeconfig details,
customer data, phone numbers, real people's email addresses or revenue figures. Names of environment variables
and secrets are fine.
