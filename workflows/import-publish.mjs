/** Import into a dedicated, stopped n8n instance. See README before reimport. */
import { spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import {
  closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  renameSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { build, credential, flows, jwtCredential, localOrigin } from './generate.mjs';

// Two independent credentials. Never send the root value itself over HTTP.
export function deriveSecrets(root) {
  const key = usage => createHmac('sha256', root).update(`ultimate-webhook/${usage}/v1`).digest('hex');
  return { signing: key('jwt'), callback: key('callback') };
}

export function readFlows(origin = localOrigin) {
  // Restrict outbound credentials to the two deployment topologies. Do not
  // accept userinfo, arbitrary DNS, paths, query strings, expressions or HTTPS redirects.
  if (!/^http:\/\/(127\.0\.0\.1|localhost|hub):[1-9]\d{0,4}\/?$/.test(origin)) {
    throw new Error('Expected HUB_INTERNAL_URL=http://127.0.0.1:<port> or http://hub:4310.');
  }
  const base = new URL(origin);
  if (base.hostname === 'hub' && base.port !== '4310') throw new Error('Unexpected Compose port.');
  return Object.keys(flows).map(slug => {
    const file = new URL(`./exports/${slug}.json`, import.meta.url);
    const graph = JSON.parse(readFileSync(file, 'utf8'));
    if (!isDeepStrictEqual(graph, build(slug))) {
      throw new Error(`${slug}.json differs from generator. Review the diff before importing.`);
    }
    const task = graph.nodes.find(n => n.name === 'Process task');
    task.parameters.url = base.origin + '/internal/process';
    return graph;
  });
}

export function checkConfig(env) {
  if (!env.N8N_USER_FOLDER || !isAbsolute(env.N8N_USER_FOLDER)) {
    throw new Error('Set an absolute N8N_USER_FOLDER specific to this project.');
  }
  if ((env.DB_TYPE && env.DB_TYPE !== 'sqlite') ||
      (env.DB_SQLITE_DATABASE && env.DB_SQLITE_DATABASE !== 'database.sqlite') ||
      env.DB_TYPE_FILE || env.DB_SQLITE_DATABASE_FILE || env.N8N_CONFIG_FILES) {
    throw new Error('Use an isolated n8n instance with its default SQLite database.');
  }
  if (!/^[\x21-\x7e]{32,256}$/.test(env.HUB_WEBHOOK_SECRET || '')) {
    throw new Error('Set a random HUB_WEBHOOK_SECRET (32-256 visible ASCII characters).');
  }
  const directory = join(env.N8N_USER_FOLDER, '.n8n');
  const marker = join(directory, '.ultimate-managed-v1');
  const installed = existsSync(join(directory, 'database.sqlite'));
  const receipt = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : '';
  if (installed && !/^n8n-ultimate(?::[a-f0-9]{64})?$/.test(receipt)) {
    throw new Error('Refusing to overwrite an existing n8n database. Use a fresh project volume.');
  }
  return { directory, marker, installed, receipt };
}

export function importPlan(env, force = false) {
  const config = checkConfig(env);
  const graphs = readFlows(env.HUB_INTERNAL_URL);
  const digest = createHash('sha256').update(JSON.stringify(graphs))
    .update('\0').update(env.HUB_WEBHOOK_SECRET).digest('hex');
  const receipt = 'n8n-ultimate:' + digest;
  const complete = config.installed && config.receipt.startsWith('n8n-ultimate:');
  if (complete && config.receipt !== receipt && !force) {
    throw new Error('Exports, URL or secret changed. Back up editor edits, stop n8n and reimport with --force.');
  }
  return { ...config, graphs, receipt, skip: complete && !force };
}

// On Linux (including the official Docker image) remove the file name before
// writing the secret. n8n receives the private descriptor, not a CLI argument
// containing the value. On other platforms close and remove our temporary file.
function importSecret(folder, secret, run) {
  const name = join(folder, 'header.json');
  const fd = openSync(name, 'wx+', 0o600);
  try {
    const useFd = process.platform === 'linux' && existsSync('/proc/self/fd');
    if (useFd) unlinkSync(name);
    const { callback, signing } = deriveSecrets(secret);
    writeFileSync(fd, JSON.stringify([
      { ...credential, type: 'httpHeaderAuth', data: { name: 'x-hub-secret', value: callback } },
      { ...jwtCredential, type: 'jwtAuth', data: { keyType: 'passphrase', algorithm: 'HS256', secret: signing } },
    ]));
    run(['import:credentials', '--input=' + (useFd ? '/proc/self/fd/3' : name)],
      /Successfully imported 2 credentials\./, useFd ? fd : undefined);
  } finally {
    closeSync(fd);
    if (existsSync(name)) unlinkSync(name);
  }
}

function install() {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--force')) throw new Error('Usage: node workflows/import-publish.mjs [--force]');
  const { directory, marker, receipt, graphs, skip } = importPlan(process.env, flags.includes('--force'));
  if (skip) {
    console.log('Unchanged import receipt. Preserving editor changes; use --force to restore bundled workflows.');
    return;
  }
  const { HUB_WEBHOOK_SECRET: secret, N8N_BIN: bin = 'n8n', ...env } = process.env;
  const run = (args, success, fd) => {
    const stdio = ['ignore', 'pipe', 'pipe'];
    if (fd !== undefined) stdio.push(fd);
    const asJS = env.N8N_BIN_IS_JS === 'true';
    const p = spawnSync(asJS ? process.execPath : bin, asJS ? [bin, ...args] : args, {
      env: { ...env, N8N_LOG_LEVEL: 'info', N8N_LOG_OUTPUT: 'console' },
      stdio, encoding: 'utf8', timeout: 180_000,
    });
    if (p.error) throw p.error;
    const { signing, callback } = deriveSecrets(secret);
    const output = (p.stdout + p.stderr).replaceAll(secret, '[redacted]')
      .replaceAll(signing, '[redacted]').replaceAll(callback, '[redacted]');
    // Some CLI failures or policy skips can still exit with code 0.
    if (p.status !== 0 || !success.test(output)) {
      throw new Error(`${args[0]} not confirmed (exit ${p.status}).\n${output.slice(-2200)}`);
    }
  };
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Invalidate a previous receipt before a deliberate reinstall. A partial CLI
  // failure must not make the next start silently accept a half-updated set.
  const pending = marker + '.' + process.pid;
  writeFileSync(pending, 'n8n-ultimate\n', { flag: 'wx', mode: 0o600 });
  renameSync(pending, marker);
  const temp = mkdtempSync(join(tmpdir(), 'ultimate-import-'));
  try {
    importSecret(temp, secret, run);
    const file = join(temp, 'flows.json');
    writeFileSync(file, JSON.stringify(graphs), { mode: 0o600 });
    run(['import:workflow', '--input=' + file], new RegExp(`Successfully imported ${graphs.length} workflows[.]`));
    for (const graph of graphs) {
      run(['publish:workflow', '--id=' + graph.id], /Restart n8n to apply this change|A running n8n applies this change/);
      console.log(`Published ${graph.id} /webhook/${graph.nodes[0].parameters.path}`);
    }
    writeFileSync(pending, receipt + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(pending, marker);
    console.log(`Ready: ${graphs.length} workflows. Start or restart n8n.`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main ?? (process.argv[1] === fileURLToPath(import.meta.url))) {
  try { install(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
