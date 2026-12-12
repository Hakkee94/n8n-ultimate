import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credential, flows, jwtCredential, localOrigin } from './generate.mjs';
import { deriveSecrets, importPlan, readFlows } from './import-publish.mjs';
import { callbackKey, webhookToken } from '../server/contract.mjs';

const exports = readFlows(); // Also verifies each committed JSON against its deterministic generator.
const fresh = () => randomBytes(32).toString('hex');

test('exports are distinct, inactive, deterministic native graphs with no runtime environment lookups', () => {
  assert.deepEqual(Object.keys(flows).sort(), ['documents', 'email', 'monitor', 'research', 'sales', 'support']);
  const urls = exports.map(flow => flow.nodes[0].parameters.path);
  assert.deepEqual(urls, Object.keys(flows).map(slug => 'ultimate-' + slug));
  const ids = exports.flatMap(flow => [flow.id, ...flow.nodes.map(node => node.id)]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(exports.every(flow => flow.active === false));
  assert.doesNotMatch(JSON.stringify(exports), /\$env|process\.env|HUB_WEBHOOK_SECRET|Bearer |privateKey|accessToken/);
});

for (const flow of exports) {
  test(flow.name + ': every path terminates in one webhook response; all success paths authenticate and process once', () => {
    const byName = new Map(flow.nodes.map(n => [n.name, n]));
    const visited = new Set();
    function visit(name, path) {
      assert.ok(!path.includes(name), 'Unexpected workflow loop');
      const node = byName.get(name);
      assert.ok(node, 'All graph targets must exist');
      visited.add(name);
      const outputs = flow.connections[name]?.main ?? [];
      if (node.type === 'n8n-nodes-base.respondToWebhook') {
        assert.equal(outputs.length, 0);
        const status = node.parameters.options.responseCode;
        assert.ok([200, 400, 502].includes(status));
        assert.equal(path.filter(n => n === 'Process task').length, status === 400 ? 0 : 1);
        assert.equal(path.includes('Needs approval?'), status === 200);
        if (status === 200) assert.ok(path.includes('Validate result'));
        else assert.deepEqual(Object.keys(JSON.parse(node.parameters.responseBody)), ['error']);
        return;
      }
      const expected = { webhook: 1, set: 1, if: 2, httpRequest: 2 }[node.type.slice('n8n-nodes-base.'.length)];
      assert.equal(outputs.length, expected, 'Unexpected node type or branch count: ' + name);
      for (const edge of outputs) {
        assert.equal(edge.length, 1, 'No fan-out on a single branch');
        visit(edge[0].node, [...path, name]);
      }
    }
    visit('Receive request', []);
    assert.equal(visited.size, flow.nodes.length);
    const hook = byName.get('Receive request');
    assert.equal(hook.parameters.httpMethod, 'POST');
    assert.equal(hook.parameters.authentication, 'jwtAuth');
    assert.deepEqual(hook.credentials.jwtAuth, jwtCredential);
    const callback = byName.get('Process task');
    assert.deepEqual(callback.credentials.httpHeaderAuth, credential);
    assert.equal(callback.parameters.url, localOrigin + '/internal/process');
    assert.equal(callback.parameters.options.redirect.redirect.followRedirects, false);
    assert.equal(callback.parameters.options.timeout, 35000);
    assert.equal(callback.retryOnFail, false);
    assert.equal(callback.onError, 'continueErrorOutput');
    for (const set of flow.nodes.filter(n => n.type === 'n8n-nodes-base.set')) {
      assert.equal(set.parameters.includeOtherFields, false);
      assert.deepEqual(set.parameters.assignments.assignments.map(a => a.name), ['runId', 'workflowId', 'input', 'context']);
    }
    assert.equal(flow.settings.saveDataErrorExecution, 'none');
    assert.equal(flow.settings.saveDataSuccessExecution, 'none');
    assert.equal(flow.settings.saveManualExecutions, false);
    assert.equal(flow.settings.saveExecutionProgress, false);
  });
}

test('allowlisted callback origins only; secrets never follow arbitrary URLs', () => {
  const url = 'http://hub:4310';
  const compose = readFlows(url + '/');
  for (const flow of compose) assert.equal(flow.nodes.find(n => n.name === 'Process task').parameters.url,
    url + '/internal/process');
  for (const invalid of ['https://example.com:4310', 'http://hub:4310/other', 'http://hub:4310?next=1',
    'http://hub:1111', 'http://user@hub:4310', 'http://127.0.0.1:99999', 'http://127.0.0.1:4310#fragment']) {
    assert.throws(() => readFlows(invalid));
  }
});

test('native credential derivation is compatible with Hub, independent, and JWT signature covers the claims', () => {
  const secret = fresh();
  const { signing, callback } = deriveSecrets(secret);
  assert.equal(callback, callbackKey(secret));
  assert.equal(new Set([secret, signing, callback]).size, 3);
  const [header, payload, signature] = webhookToken(secret, 'run', 'support', 100).split('.');
  assert.equal(createHmac('sha256', signing).update(header + '.' + payload).digest('base64url'), signature);
  assert.deepEqual(JSON.parse(Buffer.from(payload, 'base64url')), { runId: 'run', workflowId: 'support', iat: 100, exp: 160 });
});

test('CLI rejects foreign databases even with --force; retries partial imports and preserves existing editor changes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ultimate-receipt-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { N8N_USER_FOLDER: dir, HUB_WEBHOOK_SECRET: fresh() };
  const initial = importPlan(env);
  assert.equal(initial.skip, false);
  assert.ok(!JSON.stringify(initial).includes(env.HUB_WEBHOOK_SECRET));
  assert.throws(() => importPlan({ ...env, HUB_WEBHOOK_SECRET: 'short' }));
  assert.throws(() => importPlan({ ...env, N8N_USER_FOLDER: '.' }));
  assert.throws(() => importPlan({ ...env, DB_TYPE: 'postgresdb' }));
  assert.throws(() => importPlan({ ...env, DB_SQLITE_DATABASE: 'other.sqlite' }));
  mkdirSync(initial.directory);
  writeFileSync(join(initial.directory, 'database.sqlite'), '');
  assert.throws(() => importPlan(env, true), /existing n8n database/);
  writeFileSync(initial.marker, 'n8n-ultimate\n');
  assert.equal(importPlan(env).skip, false);
  writeFileSync(initial.marker, initial.receipt);
  assert.equal(importPlan(env).skip, true);
  assert.equal(importPlan(env, true).skip, false);
  assert.throws(() => importPlan({ ...env, HUB_WEBHOOK_SECRET: fresh() }), /--force/);
  assert.throws(() => importPlan({ ...env, HUB_INTERNAL_URL: 'http://hub:4310' }), /--force/);
});
