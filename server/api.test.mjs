import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createHmac, randomBytes } from 'node:crypto';
import { createHub } from './index.mjs';
import { callbackKey, configuration, normalizeRequest, routeFor, webhookToken } from './contract.mjs';
import { Store } from './store.mjs';
import { automations } from './catalog.mjs';

const secret = randomBytes(32).toString('hex');
const config = configuration({ HUB_ENGINE: 'demo', DB_PATH: ':memory:' });
const n8n = configuration({ HUB_ENGINE: 'n8n', DB_PATH: ':memory:', HUB_WEBHOOK_SECRET: secret });
const payload = (workflowId, key) => ({
  workflowId, input: automations.find(a => a.id === workflowId).example,
  ...(key ? { idempotencyKey: key } : {}),
});

async function app(t, settings = config) {
  const { server, store } = createHub(settings);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async (path, status = 200) => {
    const response = await fetch(base + path);
    assert.equal(response.status, status);
    return response.json();
  };
  const post = async (path, data, status = 200, headers = {}) => {
    const response = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data) });
    const output = await response.json();
    assert.equal(response.status, status, JSON.stringify(output));
    return output;
  };
  return { base, store, get, post };
}

test('configuration: real engine is default and needs a strong local secret', () => {
  assert.throws(() => configuration({}), /HUB_WEBHOOK_SECRET/);
  assert.throws(() => configuration({ HUB_WEBHOOK_SECRET: 'too-short' }));
  assert.throws(() => configuration({ HUB_ENGINE: 'other' }));
  assert.throws(() => configuration({ HUB_ENGINE: 'demo', AI_MODE: 'ollama', OLLAMA_BASE_URL: 'https://other.invalid' }));
  assert.throws(() => configuration({ HUB_ENGINE: 'demo', OPENAI_BASE_URL: 'http://remote.invalid' }));
  assert.equal(configuration({ HUB_WEBHOOK_SECRET: secret }).engine, 'n8n');
  assert.equal(config.host, '127.0.0.1');
});

test('API: rejects malformed data, unsupported files and override fields before creating a run', async t => {
  const { get, post } = await app(t);
  for (const [body, code] of [
    ['{}not-json', 400], [null, 400], [payload('support','bad key !'), 400],
    [{ workflowId: 'other', input: { text: 'abc' } }, 400],
    [{ ...payload('support'), url: 'https://example.org' }, 400],
    [{ ...payload('support'), input: { text: '' } }, 400],
    [{ ...payload('support'), input: { text: 'a'.repeat(32001) } }, 400],
    [{ ...payload('support'), input: { text: 'a'.repeat(300000) } }, 413],
    [{ ...payload('support'), input: { text: 'Hi', email: 'not-an-email' } }, 400],
    [{ ...payload('support'), input: { text: 'Hi', extra: 1 } }, 400],
    [{ ...payload('documents'), input: { text: 'Hi', fileName: 'binary.pdf' } }, 415],
    [{ ...payload('documents'), input: { text: 'Hi', mimeType: 'application/octet-stream' } }, 415],
  ]) assert.equal(typeof (await post('/api/runs', body, code)).error, 'string');
  await post('/api/runs', payload('sales'), 415, { 'content-type': 'text/plain' });
  await post('/api/runs', payload('sales'), 403, { origin: 'https://example.org' });
  await get('/api/runs?limit=99999', 400);
  await get('/api/runs?status=other', 400);
  await get('/api/runs?offset=-1', 400);
  assert.equal((await get('/api/stats')).total, 0);
});

test('API: independent durable effects for lead, attachment and local manager notice', async t => {
  const { post, get } = await app(t);
  const first = await post('/api/runs', payload('sales', 'lead:42'));
  assert.equal(first.run.status, 'succeeded');
  const replay = await post('/api/runs', payload('sales', 'lead:42'));
  assert.equal(first.run.id, replay.run.id);
  await post('/api/runs', payload('email', 'lead:42'), 409);
  await post('/api/runs', { ...payload('sales', 'lead:42'), input: { text: 'changed' } }, 409);
  const { leads } = await get('/api/crm');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].runId, first.run.id);
  assert.equal(leads[0].email, 'anna@example.org');
  const { messages } = await get('/api/outbox');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].status, 'local_only');
  assert.equal(messages[0].kind, 'manager_notification');
  const doc = await post('/api/runs', payload('documents'));
  const { documents } = await get('/api/documents');
  assert.equal(documents[0].runId, doc.run.id);
  assert.equal(documents[0].text, doc.run.input.text);
  assert.equal(documents[0].valid, true);
  assert.deepEqual((await get('/api/runs/' + first.run.id + '/events')).events.map(e => e.type),
    ['started', 'processed', 'lead_created', 'queued_locally', 'succeeded']);
  assert.equal((await get('/api/runs?limit=1&offset=1')).runs[0].id, first.run.id);
  assert.equal((await get('/api/stats')).successRate, 100);
});

test('API: competing human decisions create exactly one local action; rejection creates none', async t => {
  const { post, get } = await app(t);
  const { run } = await post('/api/runs', payload('email'));
  assert.equal(run.status, 'pending_approval');
  assert.equal((await get('/api/outbox')).messages.length, 0);
  assert.equal((await get('/api/runs?status=pending_approval')).runs.length, 1);
  const path = '/api/runs/' + run.id + '/decision';
  await post(path, { decision: 'send' }, 400);
  await post(path, { decision: 'approve', recipient: 'unused@example.org' }, 400);
  const approvals = await Promise.all(Array.from({ length: 5 }, () => post(path, { decision: 'approve' })));
  assert.ok(approvals.every(a => a.run.status === 'approved' && a.run.steps.at(-1).status === 'approved'));
  await post(path, { decision: 'reject' }, 409);
  await post('/api/runs/' + run.id + '/retry', {}, 409);
  assert.equal((await get('/api/runs?status=pending_approval')).runs.length, 0);
  const other = await post('/api/runs', { workflowId: 'support', input: { text: 'Срочное обращение' } });
  const result = await post('/api/runs/' + other.run.id + '/decision', { decision: 'reject' });
  assert.equal(result.run.status, 'rejected');
  assert.equal((await get('/api/outbox')).messages.length, 1);
  const stats = await get('/api/stats');
  assert.equal(stats.approved, 1);
  assert.equal(stats.rejected, 1);
  assert.equal(stats.successRate, 100);
});

test('SQLite: crash recovery marks interrupted jobs failed and keeps completed jobs idempotent', () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'ultimate-store-'));
  const file = join(dir.path, 'hub.sqlite');
  try {
    let store = new Store(file);
    const interrupted = store.reserve(payload('sales', 'interrupted'), 'demo').run;
    const complete = store.reserve(payload('email','committed'), 'demo').run;
    store.complete(complete.id, { output: { ai: { mode: 'demo' }, draft: 'Example' }, steps: [], needsApproval: true });
    store.decide(complete.id, 'approve');
    store.close();
    store = new Store(file);
    const recovered = store.reserve(payload('sales', 'interrupted'), 'demo');
    assert.equal(recovered.created, false);
    assert.equal(recovered.run.id, interrupted.id);
    assert.equal(recovered.run.status, 'failed');
    assert.equal(recovered.run.canRetry, true);
    assert.equal(store.run(complete.id).status, 'approved');
    assert.equal(store.outbox().length, 1);
    assert.equal(store.leads().length, 0);
    store.close();
  } finally { dir.remove(); }
});

test('SQLite: failed domain write rolls back execution, event and earlier effects together', () => {
  const store = new Store(':memory:');
  try {
    const { run } = store.reserve(payload('sales','atomic'), 'demo');
    assert.throws(() => store.complete(run.id, {
      output: { ai: { mode: 'demo' }, lead: { score: 50 }, notification: null },
      steps: [], needsApproval: false,
    }));
    assert.equal(store.run(run.id).status, 'running');
    assert.equal(store.leads().length, 0);
    assert.equal(store.outbox().length, 0);
    assert.deepEqual(store.events(run.id).map(e => e.type), ['started']);
  } finally { store.close(); }
});

test('mock n8n: callback is scoped, authenticated, memoized and cannot be replayed after completion', async t => {
  let dispatches = 0, modelCalls = 0;
  let observed;
  const settings = { ...n8n, aiReady: true, model: 'offline', aiMode: 'ollama', aiBase: 'http://127.0.0.1:11434/v1' };
  const header = { 'x-hub-secret': callbackKey(secret) };
  settings.fetch = async (url, opts) => {
    if (url.endsWith('chat/completions')) {
      modelCalls++;
      return Response.json({ choices: [{ message: { content: '{"sourceId":"returns","priority":"normal"}' } }] });
    }
    dispatches++;
    assert.equal(url, n8n.n8nBase + '/webhook/ultimate-support');
    assert.equal(opts.headers['x-hub-secret'], undefined);
    const message = JSON.parse(opts.body);
    const token = opts.headers.authorization.split(' ')[1];
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
    assert.equal(token, webhookToken(secret, message.runId, message.workflowId, claims.iat));
    assert.equal(opts.headers.authorization, 'Bearer ' + token);
    observed = { ...message, context: { route: routeFor(message.workflowId, message.input) } };
    await api.post('/internal/process', observed, 401);
    await api.post('/internal/process', observed, 401, { 'x-hub-secret': secret });
    await api.post('/internal/process', { ...observed, input: { text: 'changed' } }, 409, header);
    await api.post('/internal/process', { ...observed, context: { route: 'wrong' } }, 409, header);
    const [a, b] = await Promise.all([
      api.post('/internal/process', observed, 200, header), api.post('/internal/process', observed, 200, header),
    ]);
    assert.deepEqual(a, b);
    return Response.json(a);
  };
  const api = await app(t, settings);
  const jobs = await Promise.all(Array.from({ length: 8 }, () => api.post('/api/runs', payload('support','race'))));
  assert.equal(new Set(jobs.map(j => j.run.id)).size, 1);
  const { run } = await api.get('/api/runs/' + jobs[0].run.id);
  assert.equal(run.status, 'succeeded', run.error);
  assert.equal(run.output.ai.mode, 'ollama');
  assert.equal(run.engine, 'n8n');
  assert.equal(dispatches, 1);
  assert.equal(modelCalls, 1);
  await api.post('/internal/process', observed, 409, header);
  assert.equal(JSON.stringify(await api.get('/api/health')).includes(secret), false);
  assert.equal(JSON.stringify(await api.get('/api/runs')).includes(secret), false);
});

test('mock n8n: outage → one child retry; forged success and mismatched stage cannot commit CRM writes', async t => {
  let outage = true, tamper = false, calls = 0;
  const api = await app(t, { ...n8n, fetch: async (_url, opts) => {
    calls++;
    if (outage) throw Error('unavailable ' + secret);
    const body = await api.post('/internal/process', JSON.parse(opts.body), 200, { 'x-hub-secret': callbackKey(secret) });
    if (tamper === 'score') body.output.lead.score = 1234;
    return Response.json(body, { headers: { 'x-hub-stage': tamper === 'stage' ? 'pending_approval' : 'succeeded' } });
  } });
  const { run: failed } = await api.post('/api/runs', payload('sales', 'outage'));
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error.includes(secret), false);
  assert.equal(failed.canRetry, true);
  assert.equal((await api.get('/api/crm')).leads.length, 0);
  assert.equal((await api.post('/api/runs', payload('sales', 'outage'))).run.id, failed.id);
  outage = false;
  const retry = '/api/runs/' + failed.id + '/retry';
  const attempts = await Promise.all([api.post(retry, {}), api.post(retry, {})]);
  assert.equal(attempts[0].run.id, attempts[1].run.id);
  assert.equal(calls, 2);
  const result = await api.get('/api/runs/' + attempts[0].run.id);
  assert.equal(result.run.status, 'succeeded');
  assert.equal(result.run.parentId, failed.id);
  assert.equal((await api.get('/api/runs/' + failed.id)).run.canRetry, false);
  for (tamper of ['score', 'stage']) {
    const altered = await api.post('/api/runs', payload('sales'));
    assert.equal(altered.run.status, 'failed');
  }
  assert.equal((await api.get('/api/crm')).leads.length, 1);
  assert.equal((await api.get('/api/outbox')).messages.length, 1);
});

test('mock n8n: unverified reply fails closed, retry chain is capped, monitor sees real incidents', async t => {
  const api = await app(t, { ...n8n, fetch: async (_url, opts) => {
    const msg = JSON.parse(opts.body);
    if (msg.workflowId !== 'monitor') return Response.json({ output: {}, needsApproval: false });
    return Response.json(await api.post('/internal/process', msg, 200, { 'x-hub-secret': callbackKey(secret) }));
  } });
  let { run } = await api.post('/api/runs', payload('sales'));
  assert.equal(run.status, 'failed');
  for (let i = 0; i < 2; i++) run = (await api.post('/api/runs/' + run.id + '/retry', {})).run;
  assert.equal(run.canRetry, false);
  await api.post('/api/runs/' + run.id + '/retry', {}, 409);
  const monitor = await api.post('/api/runs', payload('monitor'));
  assert.equal(monitor.run.output.stats.failed, 3);
  assert.equal(monitor.run.output.incidents.length, 3);
  assert.ok(monitor.run.output.incidents.every(i => i.recommendation.length));
  assert.equal((await api.get('/api/crm')).leads.length, 0);
});

test('public input contract: normalization does not mutate caller-owned data', () => {
  const body = { workflowId: 'sales', input: { text: ' hi ', title: '   ', email: ' test@example.org ' } };
  const normalized = normalizeRequest(body);
  assert.deepEqual(normalized.input, { text: 'hi', email: 'test@example.org' });
  assert.equal(body.input.text, ' hi ');
});

test('webhook JWT: short lifetime, run binding and cryptographic separation of callback credential', () => {
  const seconds = 1234567;
  const token = webhookToken(secret, 'example-run', 'support', seconds);
  const [header, payload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'HS256', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(payload, 'base64url')),
    { runId: 'example-run', workflowId: 'support', iat: seconds, exp: seconds + 60 });
  const signer = createHmac('sha256', secret).update('ultimate-webhook/jwt/v1').digest('hex');
  assert.equal(signature, createHmac('sha256', signer).update(header + '.' + payload).digest('base64url'));
  assert.notEqual(callbackKey(secret), signer);
  assert.notEqual(callbackKey(secret), secret);
  assert.notEqual(token, webhookToken(secret, 'other-run', 'support', seconds));
});
