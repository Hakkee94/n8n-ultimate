# Verification receipts

These files contain synthetic data only. No account data, provider keys, instance metadata or raw workflow logs are included.

- `native-e2e.json`: actual import, publish and execution against n8n 2.49.9's webhook runtime on Linux; the Hub's AI provider was in rules-only mode. Repeat with `N8N_BIN=/path/to/n8n node tests/e2e.mjs --native-guards --benchmark`. Latencies are an illustrative single-process batch, not a capacity claim.
- `support-lexical-evaluation.json`: frozen 24-case regression fixture; repeat with `node server/evaluate.mjs`. Hit@3 and exact source text on the fixture are not generalization metrics.
- `local-model-smoke.json`: separate local provider test on three synthetic inputs. `mode: ollama` in the Hub means a self-hosted OpenAI-compatible provider, in this case llama.cpp serving Qwen2.5. This did not use an Ollama daemon or n8n in the same run.
- JPEGs: browser captures from a running production Next.js build backed by actual n8n. `overview.jpg` shows run history; `support.jpg` shows a cited reply; `learning.jpg` shows the walkthrough; `mobile.jpg` is a 390 CSS px Chromium frame, not a physical iPhone test.
