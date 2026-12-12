# n8n Ultimate · AI Business Automation Hub

[Русская версия](README.ru.md) · [Setup](QUICK_START.md) · [Architecture](ARCHITECTURE.md) · [Test evidence](TESTING.md) · [Open interactive demo](https://hakkee94.github.io/n8n-ultimate/)

**GitHub Pages** replays synthetic examples from all six deterministic handlers. It does not run n8n, a model, webhooks, a server, or email delivery. [Run the real local stack](QUICK_START.md) or [rebuild the static demo](pages-demo/).

A local operations console for a small business. A support ticket, a sales lead and a draft email have different outcomes, but share one question: **what happened to this particular request?** Follow it from a webhook to a recorded result, inspect the evidence and decide whether an action is safe.

**Try the difference:** ask Support how long you have to return an item, then ask when the money comes back. The sample policies say *14 calendar days* and *5–10 business days* respectively. A correct answer must cite the right policy. Now submit an urgent double-charge report: a person must review it.

![Operations console with synthetic run history](docs/evidence/overview.jpg)

**Verified on Linux:** six n8n workflows with deterministic rules (no LLM). A separate local model check accepted one of three outputs. Docker and Windows have not been run. [Reproducible checks and caveats](TESTING.md).

## Run locally

Use Node.js 24 and Docker Compose v2 in a **fresh, dedicated checkout**. The first run downloads images and dependencies. No AI account required.

```sh
node scripts/bootstrap.mjs
```

Open [the console](http://127.0.0.1:3000) after the services start. For later starts, use `docker compose up -d`; `docker compose stop` preserves data. To use the local npm runtime **instead** of Docker:

```sh
node scripts/local.mjs install
node scripts/local.mjs start
```

Both paths provision their own n8n instance. Do not point the importer at an existing workspace. The supplied workflows are the source of truth: reimporting can replace edits made in that instance. See [setup, ports and troubleshooting](QUICK_START.md) and [what was actually tested](TESTING.md) before relying on a given installation path.

## What runs

| Workflow | Inspect the outcome | Deliberate limit |
|---|---|---|
| [Customer Support](workflows/exports/support.json) | Intent, priority, matched policy and escalation | Small lexical knowledge base, not vector search |
| [Sales Assistant](workflows/exports/sales.json) | Extracted lead, score, local CRM entry and manager notification | No external CRM or messaging |
| [Document Processing](workflows/exports/documents.json) | Text input, classification, checked fields and saved result | UTF-8 text, no OCR or binary PDF parser |
| [Research Agent](workflows/exports/research.json) | Evidence, links and separately labelled hypotheses | Curated sources; optional restricted registry metadata, not arbitrary browsing |
| [Email Assistant](workflows/exports/email.json) | Tasks, draft, human decision, local outbox | No access to a mailbox; approval is **not** delivery |
| [Workflow Monitor](workflows/exports/monitor.json) | Run history, failures and recovery guidance | On demand, not an always-on alerting service |

### Two switches, two independent claims

- `HUB_ENGINE=n8n` (default): real Webhook → validation and routing → authenticated HTTP callback → explicit response. n8n failure is recorded, never silently replaced by the in-process `demo` engine.
- `AI_MODE=demo` (default): deterministic rules and fixtures, **not** a live model. Optional Ollama or explicitly enabled OpenAI-compatible inference is bounded and validated. Check the individual run for fallback. The model cannot approve, pick network destinations or send messages.

Next.js/React/TypeScript serves the operator console. The Node.js service owns input checks, domain rules, model calls and SQLite transactions. n8n owns the orchestration; the human decision is a later API request. A duplicate idempotency key with the same payload reuses the run; using it for different input is a conflict. An operator retry is a new, linked attempt, not a rewrite of history.

**Local-only server stack.** Use synthetic inputs. There is no multi-user authentication, external mail delivery, production billing guardrail or public server deployment. The runtime pin is n8n **2.49.9**, not a claim about the latest upstream version. See [version evidence](docs/RESEARCH.md) and [security boundaries](SECURITY.md).

## Explore the implementation

- [Project map](PROJECT_MAP.md) · [Design decisions](DECISIONS.md) · [API walkthrough](docs/API.md)
- [Russian Learning Center](LEARNING_GUIDE.md) · [30 interview questions](INTERVIEW_GUIDE.md)
- [Live local demo walkthrough](docs/DEMO.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

Independent portfolio project, not an official n8n product.

### Continuous integration template
The optional [GitHub Actions CI configuration](docs/examples/github-actions-ci.yml) is provided as a reference. It is not enabled in this published snapshot. Run the tests locally using the instructions above.
