/**
 * Used by tests/e2e.mjs after publishing and BEFORE starting the real Hub.
 * Exercise native nodes through real HTTP, with a deliberately fallible local
 * callback. No model, personal data or production credentials are needed.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deriveSecrets } from './import-publish.mjs';
import { webhookToken } from '../server/contract.mjs';

const samples = {
  support: {
    priority: 'normal', draft: 'Здравствуйте! Срок возврата 14 дней.', escalated: false,
    sources: [{ id: 'returns', excerpt: 'Срок возврата 14 дней.' }],
  },
  sales: { lead: { score: 80, signals: { contact: 35, company: 20, budget: 25, timeline: 0 } }, draft: 'Спасибо!' },
  documents: { documentType: 'invoice', fields: { amount: 300, currency: 'RUB' }, valid: true, issues: [] },
  research: {
    facts: [{ sourceId: 'ref', text: 'Точный факт' }], assumptions: [],
    sources: [{ id: 'ref', excerpt: 'Точный факт' }],
  },
  email: { tasks: ['Назначьте встречу'], draft: 'Какое время удобно?', category: 'other' },
  monitor: { stats: { total: 4 }, incidents: [{ recommendation: 'Проверьте журнал' }] },
};
const text = 'Назначьте встречу. Проверка "кавычек" и \\ слеша.\n{{ $env.TEST }} =1+1';
const metadata = { title: 'Проверка', email: 'demo@example.com', fileName: 'demo.txt', mimeType: 'text/plain' };

// A hidden history entry may still exist in SQLite. Check soft-deleted rows,
// not the filtered Executions UI. This checks only this isolated test instance.
function checkStorage(userFolder, secrets) {
  const db = new DatabaseSync(join(userFolder, '.n8n', 'database.sqlite'), { readOnly: true, timeout: 5000 });
  try {
    assert.ok(db.prepare('SELECT count(*) n FROM execution_data').get().n > 0,
      'Expected execution data for this pinned n8n version; check database selection.');
    for (const table of ['execution_data', 'credentials_entity']) {
      const read = db.prepare(`SELECT count(*) n FROM ${table} WHERE instr(data, ?) > 0`);
      for (const value of secrets) {
        assert.equal(read.get(value).n, 0, 'Long-lived key in ' + table);
      }
    }
  } finally { db.close(); }
}

export async function verifyWebhooks({ n8n, hub, secret, userFolder }) {
  // Synthetic listener is strictly local, never a proxy and never a real credential target.
  for (const origin of [n8n, hub]) assert.match(origin, /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/);
  assert.notEqual(n8n, hub);
  const keys = deriveSecrets(secret);
  const sensitive = [secret, keys.signing, keys.callback];
  let received, reply, calls = 0, passed = 0;
  const callback = createServer(async (req, res) => {
    calls++;
    if (req.method !== 'POST' || req.url !== '/internal/process' || req.headers['x-hub-secret'] !== keys.callback
      || req.headers.authorization) {
      res.writeHead(403).end(); return;
    }
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) body += chunk;
      received = JSON.parse(body);
      res.writeHead(reply.status, { 'Content-Type': 'application/json', ...reply.headers });
      res.end(reply.payload);
    } catch { res.writeHead(400).end(); }
  });
  callback.listen(Number(new URL(hub).port), '127.0.0.1');
  await once(callback, 'listening');

  const test = async (workflowId, status, options = {}) => {
    const runId = randomUUID();
    const input = { text, ...metadata, ...options.input };
    const route = options.route || (workflowId === 'support' ? 'standard' : workflowId);
    const needsApproval = options.approval ?? (workflowId === 'email' || route === 'priority');
    const result = {
      output: { summary: 'Сценарий', ai: { mode: 'demo' }, ...samples[workflowId], ...options.output },
      needsApproval, steps: [{ name: 'stub', status: 'succeeded' }],
    };
    reply = { status: 200, payload: JSON.stringify(result), ...options.reply };
    received = undefined;
    const before = calls;
    const token = webhookToken(secret, options.signedRun ?? runId, options.signedFlow ?? workflowId, options.iat);
    const response = await fetch(n8n + '/webhook/ultimate-' + (options.path ?? workflowId), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', ...(options.auth ?? { authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ runId, workflowId, input, context: { route: 'spoofed' }, ...options.request }),
    });
    const body = await response.text();
    const label = `native webhook #${passed + 1} (${workflowId}), expected ${status}, got ${response.status}`;
    if (status === 'deny') assert.ok([403, 401].includes(response.status), label);
    else assert.equal(response.status, status, label);
    assert.ok([...sensitive, token, 'private-error'].every(v => !body.includes(v)), 'Must not reflect credentials/errors');
    if (status === 'deny' || status === 400) {
      assert.equal(calls, before, 'Rejected input must not reach the service');
    } else {
      assert.equal(calls, before + 1, 'Only one POST allowed per execution');
      assert.deepEqual(received, { runId, workflowId, input, context: { route } }, label);
      if (status === 200) {
        assert.equal(response.headers.get('x-hub-stage'), needsApproval ? 'pending_approval' : 'succeeded');
        assert.deepEqual(JSON.parse(body), result, 'Preserve the exact result; discard callback transport headers');
      } else {
        assert.equal(response.headers.get('x-hub-stage'), 'failed');
        assert.deepEqual(Object.keys(JSON.parse(body)), ['error']);
      }
    }
    passed++;
  };

  try {
    await test('support', 'deny', { auth: {} });
    await test('support', 'deny', { auth: { authorization: 'Bearer not-a-token' } });
    await test('support', 'deny', { auth: { authorization: 'Bearer ' + webhookToken(randomUUID(), randomUUID(), 'support') } });
    await test('support', 'deny', { iat: Math.floor(Date.now() / 1000) - 120 });
    await test('support', 400, { signedRun: randomUUID() });
    await test('support', 400, { signedFlow: 'sales' });
    await test('support', 400, { path: 'sales' });
    await test('support', 400, { request: { runId: 'not-a-uuid' } });
    await test('support', 400, { input: { text: '  ' } });
    await test('support', 400, { input: { url: 'untrusted' } });
    await test('support', 400, { input: { title: 'x'.repeat(241) } });
    await test('support', 400, { input: { text: 'x'.repeat(32001) } });
    for (const slug of Object.keys(samples)) await test(slug, 200);
    const urgent = { route: 'priority', input: { text: 'СРОЧНО! Деньги списали дважды.' } };
    await test('support', 200, urgent);
    await test('support', 502, { ...urgent, approval: false });
    await test('support', 502, { output: { escalated: true } });
    await test('support', 502, { output: { draft: 'Нет совпадения.' } });
    await test('sales', 502, { output: { lead: { ...samples.sales.lead, score: 70 } } });
    await test('documents', 502, { output: { fields: { amount: -1, currency: 'RUB' } } });
    await test('documents', 200, { output: { valid: false, issues: ['Сверьте сумму'] } });
    await test('research', 502, { output: { sources: [{ id: 'ref', excerpt: 'Другой факт' }] } });
    await test('email', 502, { approval: false });
    await test('email', 502, { output: { tasks: ['Лишняя задача'] } });
    await test('monitor', 502, { output: { stats: { total: -1 } } });
    await test('support', 502, { reply: { status: 500, payload: '{"message":"private-error"}' } });
    await test('support', 502, { reply: { payload: '{"output":null,"needsApproval":false}' } });
    await test('support', 502, { reply: { payload: '[{"bad":1}]' } });
    await test('support', 502, { reply: { payload: 'not json' } });
    await test('support', 502, { reply: { status: 307, headers: { Location: hub + '/never-follow' } } });
    if (userFolder) checkStorage(userFolder, sensitive);
    return passed;
  } finally {
    await new Promise(resolve => callback.close(resolve));
  }
}
