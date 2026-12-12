import { createServer } from 'node:http';
import { automations } from './catalog.mjs';
import { Store } from './store.mjs';
import { Engine } from './engine.mjs';
import { callbackKey, configuration, HttpError, onlyKeys, localHosts, normalizeRequest, readJson, validSecret } from './contract.mjs';

function checkBrowser(req) {
  const { origin, 'sec-fetch-site': site } = req.headers;
  if (!origin && !site) return; // Local CLI, health check, or authenticated callback.
  let allowed = !origin && site !== 'cross-site';
  if (origin && site !== 'cross-site') {
    try { allowed = localHosts.includes(new URL(origin).hostname); } catch { allowed = false; }
  }
  if (!allowed) throw new HttpError(403, 'Доступ разрешён только из локального интерфейса.');
}

async function body(req, optional = false) {
  if (optional && !req.headers['transfer-encoding'] && !Number(req.headers['content-length'])) return {};
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    throw new HttpError(415, 'Ожидается Content-Type: application/json.');
  }
  if (Number(req.headers['content-length']) > 256 * 1024) throw new HttpError(413, 'Превышен размер тела запроса.');
  return readJson(req);
}

export function createHub(config = configuration()) {
  const store = new Store(config.dbPath);
  const engine = new Engine(config, store);

  async function route(req) {
    checkBrowser(req);
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    const match = /^\/api\/runs\/([a-f0-9-]{36})(?:\/(events|decision|retry))?$/.exec(pathname);
    if (req.method === 'GET') {
      if (pathname === '/api/health') {
        return { ok: true, engine: config.engine, aiMode: config.aiMode, aiReady: config.aiReady,
          researchLive: config.researchLive, storage: 'sqlite' };
      }
      if (pathname === '/api/automations') return { automations };
      if (pathname === '/api/knowledge') return { documents: store.knowledge() };
      if (pathname === '/api/stats') return store.stats();
      if (pathname === '/api/crm') return { leads: store.leads() };
      if (pathname === '/api/documents') return { documents: store.documents() };
      if (pathname === '/api/outbox') return { messages: store.outbox() };
      if (pathname === '/api/runs') {
        const limit = Number(searchParams.get('limit') ?? 100);
        if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new HttpError(400, 'Допустимый лимит: 1–500.');
        const offset = Number(searchParams.get('offset') ?? 0);
        const status = searchParams.get('status');
        if (!Number.isSafeInteger(offset) || offset < 0) throw new HttpError(400, 'Некорректное смещение.');
        if (status !== null && !['running', 'succeeded', 'failed', 'pending_approval', 'approved', 'rejected'].includes(status)) {
          throw new HttpError(400, 'Неизвестный статус.');
        }
        return { runs: store.list(limit, offset, status) };
      }
      if (match && !match[2]) return { run: store.run(match[1]) };
      if (match?.[2] === 'events') return { events: store.events(match[1]) };
    }
    if (req.method === 'POST') {
      if (pathname === '/internal/process') {
        if (config.engine !== 'n8n' || !validSecret(callbackKey(config.secret), req.headers['x-hub-secret'])) {
          throw new HttpError(401, 'Требуется авторизация.');
        }
        return engine.callback(await body(req));
      }
      if (pathname === '/api/runs') return { run: await engine.start(normalizeRequest(await body(req))) };
      if (match?.[2] === 'decision') {
        const data = await body(req);
        onlyKeys(data, ['decision']);
        return { run: store.decide(match[1], data.decision) };
      }
      if (match?.[2] === 'retry') {
        onlyKeys(await body(req, true), []);
        return { run: await engine.start({}, match[1]) };
      }
    }
    throw new HttpError(404, 'Маршрут не найден.');
  }

  const server = createServer({ headersTimeout: 10_000, requestTimeout: 20_000 }, async (req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    try {
      res.end(JSON.stringify(await route(req)));
    } catch (error) {
      res.statusCode = error instanceof HttpError ? error.status : 500;
      res.end(JSON.stringify({ error: error instanceof HttpError ? error.message : 'Внутренняя ошибка сервиса.' }));
    }
  });
  server.once('close', () => store.close());
  return { server, store, engine };
}

if (import.meta.main) {
  const config = configuration();
  const { server } = createHub(config);
  server.listen(config.port, config.host, () => {
    console.log('Hub listening on ' + config.host + ':' + config.port + ' | engine=' + config.engine + ' | ai=' + config.aiMode);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
}
