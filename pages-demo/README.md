# GitHub Pages demo

These files replay a small synthetic fixture set from all six Hub workflows. No live n8n, model, webhook, HTTP API, server state or mail delivery. An approval changes in-memory UI state only. The monitor uses an explicitly synthetic failing webhook. The browser does not call external resources; source and documentation links only navigate when clicked.

With Node.js 24, regenerate fixtures and preview the page:

```sh
node scripts/build-pages-demo.mjs
python3 -m http.server 4000
```

Open `http://localhost:4000/pages-demo/`. On Pages, deploy only `index.html`, `demo.css`, `demo.js`, `fixtures.js`, and `icon.svg`, plus an empty `.nojekyll`; all assets are relative. Deploy the Hub itself with [the local setup](../QUICK_START.md), not GitHub Pages.
